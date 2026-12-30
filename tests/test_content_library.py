import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from fastapi import HTTPException
from starlette.requests import Request

from backend import content_library as library, exam_lesson, operations, session_store, study


class ContentTests(unittest.TestCase):
    def setUp(self):
        directory=self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(session_store,'DB_PATH',Path(directory)/'catalog.sqlite3'))
        session_store.initialize()
        self.db=self.enterContext(session_store.connect())
        study.initialize(self.db)
        self.aid='linear-algebra--form'
        self.original=library.version(self.db,self.aid,1)

    def update(self,action,lock,**kwargs):
        return library.edit(self.db,library.Edit(action=action,id=self.aid,lock=lock,**kwargs))

    def test_version_isolation_and_rollback(self):
        db=self.db
        goal=study.Goal(mode='lesson',graph_id='linear-algebra',point_id='form')
        sid=study.prepare(db,'student',goal,[])['session_id']
        edited={**self.original,'title':'新版讲义'}
        self.update('save',1,lesson=edited)
        self.assertRaises(HTTPException,self.update,'save',1,lesson=edited)
        self.update('submit',2)
        self.assertRaises(HTTPException,self.update,'save',3,lesson=edited)
        self.assertEqual(library.resolve(db,self.aid,1,None)['title'],self.original['title'])
        self.update('return',3,note='内部意见')
        self.update('submit',4)
        self.update('publish',5)
        self.assertRaises(HTTPException,library.resolve,db,self.aid,1,None)
        new=library.resolve(db,self.aid,2,None)
        self.assertEqual(new['title'],'新版讲义')
        self.assertNotIn('内部意见',str(list(library.live_rows(db))))
        snapshot=json.loads(db.execute('SELECT state FROM sessions WHERE id=?',(sid,)).fetchone()[0])
        self.assertEqual(snapshot['study_brief']['resource']['version'],1)
        self.update('restore',6,version=1)
        self.assertEqual(library.version(db,self.aid,3),self.original)
        self.assertEqual(library.resolve(db,self.aid,2,None),new)
        self.update('withdraw',7,note='暂停使用')
        self.assertRaises(HTTPException,study.prepare,db,'student',goal,[])
        library.initialize(db)
        self.assertNotIn(self.aid,[r['id'] for r in library.live_rows(db)])

    def test_all_lesson_boards_and_original_demos(self):
        demos={}
        for r in library.live_rows(self.db):
            goal=study.Goal(mode='lesson',graph_id=r['graph_id'],point_id=r['point_id'],asset_id=r['id'],asset_version=1)
            sid=study.prepare(self.db,'student',goal,[])['session_id']
            state=json.loads(self.db.execute('SELECT state FROM sessions WHERE id=?',(sid,)).fetchone()[0])
            message=state['messages'][-1]
            board=exam_lesson.local_board(dict(**message,exam_context={'stage':'知识讲解'}))
            self.assertIn(r['practice'],message['text'])
            self.assertEqual(len(board['steps']),3)
            if r['id'].startswith('example--'):
                v=message['visuals'][0]
                self.assertIn(v['id'],board['steps'][1]['visual_ids'])
                demos[r['point_id']]=v['demo']['steps'][-1]['formulas'][0]
        self.assertEqual(len(demos),6)
        self.assertEqual(library.visuals(self.db,'example--determinantProperties',1)[0]['demo']['steps'][0]['title'],'消去主元下方的元素')
        self.assertIn('a^{2} - a - 1',demos['determinantProperties'])
        self.assertIn('1 < a',demos['principalMinors'])
        self.assertTrue(demos['eigen'].endswith('=3'))
        self.assertIn(r'\{1\}',demos['rankConsistency'])

    def test_mismatched_topic_and_private_draft(self):
        created=library.edit(self.db,library.Edit(action='save',lesson=self.original))
        self.assertNotIn(created['id'],[r['id'] for r in library.live_rows(self.db)])
        self.assertRaises(HTTPException,library.resolve,self.db,self.aid,1,dict(graph_id='linear-algebra',point_id='rank'))
        self.assertRaises(HTTPException,self.update,'withdraw',1,note='  ')

    def test_local_admin_boundary(self):
        key='x'*40
        def auth(client='127.0.0.1',token=key,origin=b'http://localhost',guard=b'1'):
            operations.authorize(Request(dict(type='http',method='POST',scheme='http',path='/api/ops/content',
                query_string=b'',client=(client,1234),headers=[(b'host',b'localhost'),(b'origin',origin),
                (b'x-prompt-editor',guard),(b'authorization',('Bearer '+token).encode())])))
        with patch.dict(os.environ,AITEACHER_OPS_KEY=key,AITEACHER_DISABLE_ADMIN='0'):
            auth()
            for kwargs in [dict(token='student'),dict(client='192.0.2.1'),dict(origin=b'https://example.com'),dict(guard=b'')]:
                self.assertRaises(HTTPException,auth,**kwargs)
            with patch.dict(os.environ,AITEACHER_DISABLE_ADMIN='1'):
                self.assertRaises(HTTPException,auth)
