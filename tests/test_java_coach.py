"""Offline contract tests of the same route handlers used by the web app and extension."""
from datetime import datetime, timezone
import sqlite3
import threading
import unittest
from unittest.mock import patch
from fastapi import FastAPI, HTTPException
from backend import java_coach as j, courses


class JavaTests(unittest.TestCase):
    def setUp(self):
        db=sqlite3.connect(':memory:')
        db.row_factory=sqlite3.Row
        self.addCleanup(db.close)
        self.db=db
        db.execute('CREATE TABLE sessions(id TEXT PRIMARY KEY, state TEXT, created_at TEXT)')
        courses.initialize(db)
        db.executemany("INSERT INTO learning_libraries VALUES(?,?,?)",
                       [('one',j.digest('a'),'now'),('two',j.digest('b'),'now')])
        app=FastAPI()
        j.register(app,lambda:db,threading.RLock(),lambda:'')
        self.routes={r.name:r.endpoint for r in app.routes}
        self.model=self.enterContext(patch.object(j.tutor,'call_tool',
            return_value={'tool':'coach','arguments':{'reply':'用相同的值测一下。'}}))

    def call(self,handler,*args,token='a'):
        return self.routes[handler](*args,token=token)

    def start(self,mode='practice'):
        return self.call('start',j.Start(number=1,mode=mode))

    def turn(self,r,action,**kw):
        return self.call('apply',r['id'],j.Turn(action=action,revision=r['revision'],seconds=20,**kw))

    def test_catalog(self):
        rows=self.call('overview')['problems']
        self.assertEqual(len(rows),100)
        self.assertEqual(len({r['slug'] for r in rows}),100)
        self.assertEqual(len({r['topic'] for r in rows}),17)

    def test_pair_only_once_scope_and_revoke(self):
        pair=j.Pair(**self.call('pair'))
        token=self.routes['exchange'](pair)['token']
        self.assertEqual(j.owner(self.db,token),'one')
        with self.assertRaises(HTTPException): self.routes['exchange'](pair)
        with self.assertRaises(HTTPException): self.call('pair',token=token)
        with self.assertRaises(HTTPException): courses.library(self.db,token)
        self.call('disconnect',token='b')
        self.assertEqual(j.owner(self.db,token),'one')
        self.call('disconnect')
        with self.assertRaises(HTTPException): self.call('overview',token=token)

    def test_expired_code_and_invalidated_source(self):
        first=j.Pair(**self.call('pair'))
        self.db.execute('UPDATE java_access SET expires=0')
        with self.assertRaises(HTTPException): self.routes['exchange'](first)
        token=self.routes['exchange'](j.Pair(**self.call('pair')))['token']
        self.db.execute("UPDATE learning_libraries SET token_hash='expired' WHERE id='one'")
        with self.assertRaises(HTTPException): j.owner(self.db,token)

    def test_solo_and_isolation(self):
        r=self.start('solo')
        with self.assertRaises(HTTPException): self.turn(r,'hint')
        with self.assertRaises(HTTPException): self.call('resume',r['id'],token='b')
        r=self.turn(r,'talk',text='先遍历')
        r=self.turn(r,'result',verdict='accepted',code='class A {}')
        self.model.assert_not_called()
        r=self.turn(r,'finish',code=r['code'])
        self.assertEqual(self.model.call_count,1)
        self.assertFalse(r['assisted'])
        self.assertEqual(self.call('summary')['passed'],1)
        self.assertEqual(self.call('summary',token='b')['attempts'],0)
        self.assertGreater((datetime.fromisoformat(r['due'])-datetime.now(timezone.utc)).days,5)
        with self.assertRaises(HTTPException): self.turn(r,'talk',text='继续')

    def test_result_invalidated_and_optimistic_updates(self):
        original=self.start()
        r=self.turn(original,'result',verdict='accepted',code='v1',text='1ms')
        with self.assertRaises(HTTPException) as ctx: self.turn(original,'save')
        self.assertEqual(ctx.exception.status_code,409)
        r=self.turn(r,'save',code='v2')
        self.assertEqual((r['verdict'],r['result']),('unknown',''))
        self.assertNotIn('code',self.call('overview')['history'][0])

    def test_no_model_on_sync_and_only_analyze_shares_code(self):
        r=self.start()
        for code in ('a', 'a1', 'a2', '', 'private snapshot'):
            r=self.turn(r,'save',code=code)
        self.model.assert_not_called()
        self.assertFalse(r['assisted'])
        self.assertEqual(r['messages'],[])
        with self.assertRaises(ValueError):
            self.turn(r,'inspect',code='old client')
        with self.assertRaises(HTTPException):
            self.turn(r,'analyze',code=' ')
        r=self.turn(r,'analyze',code='private snapshot',text='看一下循环')
        self.assertEqual(self.model.call_count,1)
        self.assertEqual(self.model.call_args.args[1]['java'],'private snapshot')
        for action,text in [('idea','我打算排序'), ('guide',''), ('interview','')]:
            r=self.turn(r,action,text=text)
            data=self.model.call_args.args[1]
            self.assertNotIn('java',data)
            self.assertNotIn('private snapshot',str(data))
            self.assertEqual(data['history'],[])
            self.assertEqual(r['code'],'private snapshot')
        self.assertIn('最优思路',self.model.call_args_list[1].args[0])
        self.assertIn('循序渐进',self.model.call_args_list[2].args[0])
        r=self.turn(r,'guide',text='继续')
        self.assertEqual([m['kind'] for m in self.model.call_args.args[1]['history']],['guide'])

    def test_concept_lesson_isolated_from_interview_code_and_verdict(self):
        r=self.start()
        with self.assertRaises(HTTPException): self.turn(r,'concept',text='   ')
        self.model.assert_not_called()
        r=self.turn(r,'result',verdict='accepted',code='secret snapshot')
        r=self.turn(r,'interview')
        r=self.turn(r,'concept',text='什么是装箱和拆箱？')
        system,data=self.model.call_args.args[:2]
        self.assertIn('底层',system)
        self.assertIn('语言规范',system)
        self.assertEqual(data['history'],[])
        self.assertNotIn('java',data)
        self.assertNotIn('secret snapshot',str(data))
        self.assertEqual(r['messages'][-1]['label'],'讲讲原理')
        self.assertTrue(r['assisted'])
        self.assertEqual(r['plan'],'')
        self.assertEqual((r['code'],r['verdict']),('secret snapshot','accepted'))
        r=self.turn(r,'concept',text='换一个更直观的例子')
        self.assertEqual(self.model.call_args.args[1]['history'][0]['text'],'什么是装箱和拆箱？')
        r=self.turn(r,'interview',text='我的回答')
        self.assertEqual([m['kind'] for m in self.model.call_args.args[1]['history']],['interview'])
        saved=self.call('resume',r['id'])
        self.assertEqual(saved['messages'],r['messages'])

    def test_interview_tracks_and_technology_privacy(self):
        r=self.start()
        code = ('import java.util.ArrayList; /* TreeMap */ // PriorityQueue\n'
                'Map<Integer,Integer> privateName = new HashMap<>(); '
                'String s = "ArrayDeque and secret";')
        r=self.turn(r,'save',code=code)
        self.model.assert_not_called()
        r=self.turn(r,'interview',track='java')
        system,data=self.model.call_args.args[:2]
        self.assertIn('本轮只问 Java 八股',system)
        self.assertEqual(data['technologies'],['HashMap','Integer','String','Map'])
        for value in ('privateName','ArrayList','ArrayDeque','secret','TreeMap','PriorityQueue'):
            self.assertNotIn(value,str(data))
        self.assertNotIn('java', data)
        self.assertEqual(r['messages'][-1]['label'],'八股追问')
        r=self.turn(r,'interview',track='algorithm')
        system,data=self.model.call_args.args[:2]
        self.assertIn('本轮只问算法',system)
        self.assertEqual(data['technologies'],[])
        self.assertEqual(data['history'],[])
        r=self.turn(r,'interview',track='java',text='根据哈希值选桶')
        self.assertEqual([m['track'] for m in self.model.call_args.args[1]['history']],['java'])
        self.assertEqual(r['code'],code)
        self.assertFalse(r['assisted'])
        self.assertEqual(r['verdict'],'unknown')

    def test_mixed_alternates_across_switches_and_uses_current_snapshot(self):
        r=self.turn(self.start(),'interview',track='mixed')
        self.assertEqual(r['messages'][-1]['focus'],'algorithm')
        self.assertIn('没有实现证据',self.model.call_args.args[0])
        r=self.turn(r,'interview',track='java')
        self.assertEqual(self.model.call_args.args[1]['history'],[])
        r=self.turn(r,'save',code='int [] a; Arrays . sort(a);')
        r=self.turn(r,'interview',track='mixed',text='可以先排序')
        self.assertEqual(r['messages'][-1]['focus'],'java')
        self.assertEqual(r['messages'][-1]['technologies'],['Arrays.sort','int[]'])
        self.assertEqual(len(self.model.call_args.args[1]['history']),1)
        r=self.turn(r,'save',code='PriorityQueue<Integer> heap;')
        saved=self.call('resume',r['id'])
        r=self.turn(saved,'interview',track='mixed')
        self.assertEqual(r['messages'][-1]['focus'],'algorithm')
        self.assertEqual(r['messages'][-1]['technologies'],['PriorityQueue','Integer'])
        self.assertIn('下一问',self.model.call_args.args[0])
        with self.assertRaises(ValueError): self.turn(r,'interview',track='bogus')
        with self.assertRaises(HTTPException): self.turn(r,'guide',track='java')

    def test_original_interviews_resume_under_mixed(self):
        state=self.start()
        state['messages']=[dict(kind='interview',text='',label='模拟面试',reply='如何证明？')]
        history,meta=j.java_interview.interview_context(state,'mixed')
        self.assertEqual(len(history),1)
        self.assertEqual(meta['focus'],'java')
        self.assertEqual(j.java_interview.interview_context(state,'algorithm')[0],[])

    def test_interview_directly_without_fake_acceptance(self):
        r=self.start()
        with self.assertRaises(HTTPException):
            self.turn(r,'idea')
        self.model.assert_not_called()
        r=self.turn(r,'interview')
        self.assertIn('假设学生已正确提交',self.model.call_args.args[0])
        self.assertEqual(r['verdict'],'unknown')
        self.assertFalse(r['assisted'])
        r=self.turn(r,'interview',text='哈希表，平均线性时间')
        self.assertEqual(len(self.model.call_args.args[1]['history']),1)
        self.assertEqual(self.call('summary')['passed'],0)

    def test_main_mock_and_hints(self):
        r=self.start('mock')
        with self.assertRaises(HTTPException): self.turn(r,'hint')
        r=self.turn(r,'talk',text='先想一下')
        for level in range(4):
            r=self.turn(r,'hint',code='test')
            self.assertIn(j.HINTS[level],self.model.call_args.args[0])
        self.assertEqual(r['hints'],4)
        self.assertTrue(r['assisted'])
        with self.assertRaises(HTTPException): self.turn(r,'hint')

    def test_failure_keeps_result_and_no_phantom_hint(self):
        r=self.start()
        self.model.side_effect=j.TeachingError('provider','bad','测试服务未连接')
        with self.assertRaises(HTTPException): self.turn(r,'hint')
        r=self.turn(r,'result',verdict='failed',text='超时')
        self.assertEqual(r['hints'],0)
        r=self.turn(r,'finish')
        self.assertIn('未生成',r['messages'][-1]['reply'])
        self.assertEqual(r['verdict'],'failed')
        self.assertEqual(r['warning'],'测试服务未连接')
