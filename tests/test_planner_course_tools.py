"""Actual chat tools -> atomic course publication -> durable lesson entry."""
import json
from contextlib import closing
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from backend import planner_course_tools as tools
from backend.errors import TeachingError


class CourseToolSchemaTests(unittest.TestCase):
    def test_unknown_extra_and_invalid_arguments_fail_before_execution(self):
        for name, args in [('list_learning_courses', {'query':'','library_id':'foreign'}),
                           ('open_learning_course', {'course_id':' '}),
                           ('create_learning_course', {'title':'only a title'}),
                           ('execute_sql', {})]:
            with self.assertRaises(TeachingError): tools.validate(name,args)

    def test_tools_require_server_owned_context_and_hide_library_id(self):
        self.assertEqual(tools.definitions({}),[])
        state={'_course_access':{'library_id':'PRIVATE_LIBRARY','courses':[]}}
        self.assertEqual(len(tools.definitions(state)),4)
        self.assertNotIn('PRIVATE_LIBRARY',json.dumps(tools.workspace(state)))
        self.assertTrue(all(t['function']['parameters']['additionalProperties'] is False for t in tools.definitions(state)))


class PlannerCourseToolApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory();cls.db=Path(cls.temp.name)/'class.sqlite3'
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        cls.url=f'http://127.0.0.1:{port}'
        env=dict(os.environ,COURSE_FIXTURE_PORT=str(port),AITEACHER_DB=str(cls.db),
                 AITEACHER_USAGE_DB=str(Path(cls.temp.name)/'usage.sqlite3'),
                 AITEACHER_MODEL_DEBUG_DB=str(Path(cls.temp.name)/'debug.sqlite3'),
                 AITEACHER_PLAIN_LANGUAGE_DB=str(Path(cls.temp.name)/'plain.sqlite3'))
        cls.process=subprocess.Popen([sys.executable,'tests/course_library_fixture.py'],
            cwd=Path(__file__).resolve().parents[1],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                with urlopen(cls.url+'/api/health',timeout=1):return
            except OSError:time.sleep(.1)
        cls.process.terminate();cls.process.wait();raise RuntimeError('Course tool fixture did not start')

    @classmethod
    def tearDownClass(cls):
        cls.process.terminate();cls.process.wait(timeout=10);cls.temp.cleanup()

    def call(self,path,body=None,token=None,method=None):
        req=Request(self.url+path,data=json.dumps(body).encode() if body is not None else None,method=method,
                    headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})})
        try:r=urlopen(req,timeout=8)
        except HTTPError as error:r=error
        with r:return r.status,json.load(r)

    def space(self):return self.call('/api/learning-library',{})[1]

    def start(self,space):
        code,value=self.call('/api/sessions',{'mode':'chat','purpose':'course_planning','title':'规划对话'},space['token'])
        self.assertEqual(code,200,value);return value

    def latest(self,session):return self.call('/api/sessions/'+session['session_id'],token=session['token'])[1]['snapshot']

    def wait(self,session):
        for _ in range(140):
            value=self.latest(session)
            if not value['working']:return value
            time.sleep(.05)
        self.fail('Chat tool did not finish')

    def send(self,session,text,*,wait=True,key=None):
        state=self.latest(session)
        payload={'expected_revision':state['revision'],'idempotency_key':key or str(uuid4()),'type':'chat_message',
                 'payload':{'text':text,'recipient':'planner'}}
        code,value=self.call('/api/sessions/'+session['session_id']+'/events',payload,session['token'])
        self.assertEqual(code,200,value)
        return (self.wait(session) if wait else value['snapshot']),payload

    def result(self,state):
        results=[m['course_result'] for m in state['messages'] if m.get('course_result')]
        self.assertTrue(results,state['messages'][-1]);return results[-1]

    def test_create_course_and_enter_section_without_another_form(self):
        space=self.space();session=self.start(space)
        self.assertEqual(session['snapshot']['purpose'],'course_planning')
        state,_=self.send(session,'课程工具测试：我要系统学习函数，直接为我创建课程。')
        result=self.result(state);self.assertEqual(result['operation'],'created')
        course=result['courses'][0];self.assertEqual(len(course['sections']),3)
        self.assertIsNone(state['plan'])  # Planning chat is not the first lesson.
        self.assertEqual(self.call('/api/learning-library',token=space['token'])[1]['courses'][0]['id'],course['id'])
        detail=self.call('/api/courses/'+course['id'],token=space['token'])[1]
        self.assertEqual(detail['curriculum']['status'],'ready')
        self.assertEqual(detail['curriculum']['inputs']['learning_depth'],'systematic')
        self.assertEqual(detail['curriculum']['sections'][1]['prerequisites'][0]['id'],course['sections'][0]['id'])
        path=f"/api/courses/{course['id']}/sections/{course['sections'][0]['id']}/open"
        code,opened=self.call(path,{},space['token']);self.assertEqual(code,200,opened)
        self.assertEqual(self.call(path,{},space['token'])[1]['session_id'],opened['session_id'])
        self.assertEqual(opened['snapshot']['section']['title'],course['sections'][0]['title'])
        with closing(sqlite3.connect(self.db)) as db, db:
            raw=json.loads(db.execute('SELECT state FROM sessions WHERE id=?',(session['session_id'],)).fetchone()[0])
        self.assertNotIn('_course_access',raw);self.assertNotIn('_course_effect',raw)
        self.assertNotIn(space['token'],json.dumps(state))

    def test_unknown_depth_asks_one_question_and_does_not_create(self):
        space=self.space();session=self.start(space)
        state,_=self.send(session,'课程工具测试：深度未定，我想学函数。')
        self.assertFalse(any(m.get('course_result') for m in state['messages']))
        self.assertIn('快速了解',state['messages'][-1]['text'])
        self.assertEqual(self.call('/api/learning-library',token=space['token'])[1]['courses'],[])

    def test_one_lesson_is_a_valid_course(self):
        space=self.space();session=self.start(space)
        state,_=self.send(session,'课程工具测试：只想了解，安排一节。')
        course=self.result(state)['courses'][0]
        self.assertEqual(len(course['sections']),1);self.assertEqual(course['learning_depth'],'overview')

    def test_existing_empty_course_receives_its_first_plan_without_duplication(self):
        space=self.space();session=self.start(space)
        _,empty=self.call('/api/courses',{'title':'函数入门·自动课程测试','description':'空课程'},space['token'])
        state,_=self.send(session,'课程工具测试：创建系统学习课程。')
        course=self.result(state)['courses'][0]
        self.assertEqual(course['id'],empty['id']);self.assertEqual(len(course['sections']),3)
        self.assertEqual(len(self.call('/api/learning-library',token=space['token'])[1]['courses']),1)

    def test_event_replay_and_repeated_request_do_not_create_duplicates(self):
        space=self.space();session=self.start(space)
        state,payload=self.send(session,'课程工具测试：创建系统学习课程。')
        cid=self.result(state)['courses'][0]['id']
        code,replay=self.call('/api/sessions/'+session['session_id']+'/events',payload,session['token'])
        self.assertEqual(code,200);self.assertTrue(replay['duplicate'])
        state,_=self.send(session,'课程工具测试：再创建同一门系统学习课程。')
        self.assertEqual(self.result(state)['operation'],'reused');self.assertEqual(self.result(state)['courses'][0]['id'],cid)
        self.assertEqual(len(self.call('/api/learning-library',token=space['token'])[1]['courses']),1)

    def test_query_open_and_cross_library_isolation(self):
        space=self.space();session=self.start(space)
        state,_=self.send(session,'课程工具测试：创建课程。');cid=self.result(state)['courses'][0]['id']
        state,_=self.send(session,'课程工具测试：查询我的课程。');self.assertEqual(self.result(state)['operation'],'listed')
        state,_=self.send(session,'课程工具测试：继续已有课程。');self.assertEqual(self.result(state)['operation'],'opened')
        other=self.space();intruder=self.start(other)
        state,_=self.send(intruder,'课程工具测试：跨空间:'+cid)
        self.assertEqual(state['messages'][-1]['error']['code'],'course_tool_forbidden')
        state,_=self.send(intruder,'课程工具测试：查询我的课程。');self.assertEqual(self.result(state)['courses'],[])
        self.assertEqual(self.call('/api/courses/'+cid,token=other['token'])[0],404)

    def test_revise_unstarted_course_and_protect_started_lessons(self):
        space=self.space();session=self.start(space)
        state,_=self.send(session,'课程工具测试：创建课程。');old=self.result(state)['courses'][0]
        state,_=self.send(session,'课程工具测试：调整成一节。');revised=self.result(state)['courses'][0]
        self.assertEqual(self.result(state)['operation'],'revised');self.assertEqual(revised['id'],old['id'])
        self.assertEqual(len(revised['sections']),1)
        self.call(f"/api/courses/{old['id']}/sections/{revised['sections'][0]['id']}/open",{},space['token'])
        state,_=self.send(session,'课程工具测试：调整课程。')
        self.assertEqual(state['messages'][-1]['error']['code'],'course_already_started')
        detail=self.call('/api/courses/'+old['id'],token=space['token'])[1]
        self.assertEqual(detail['curriculum']['sections'][0]['id'],revised['sections'][0]['id'])

    def test_failed_plan_and_sql_failure_publish_no_empty_course(self):
        space=self.space();session=self.start(space)
        state,_=self.send(session,'课程工具测试：失败规划。')
        self.assertEqual(state['messages'][-1]['status'],'failed')
        self.assertEqual(self.call('/api/learning-library',token=space['token'])[1]['courses'],[])
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("CREATE TRIGGER fail_course_section BEFORE INSERT ON curriculum_sections WHEN NEW.position=2 BEGIN SELECT RAISE(ABORT,'PRIVATE SQL failure'); END")
        try:
            state,_=self.send(session,'课程工具测试：创建课程。')
            self.assertEqual(state['messages'][-1]['status'],'failed')
            self.assertNotIn('PRIVATE SQL',json.dumps(state))
            self.assertEqual(self.call('/api/learning-library',token=space['token'])[1]['courses'],[])
        finally:
            with closing(sqlite3.connect(self.db)) as db, db:db.execute('DROP TRIGGER fail_course_section')

    def test_cancelled_generation_cannot_create_a_late_course(self):
        space=self.space();session=self.start(space)
        self.send(session,'课程工具测试：慢速创建课程。',wait=False)
        time.sleep(.15)
        state,_=self.send(session,'先停下来，我暂时不建课程。')
        self.assertFalse(any(m.get('course_result') for m in state['messages']))
        # Wait beyond the fixture's original generation so a late commit would surface.
        time.sleep(1.2)
        self.assertEqual(self.call('/api/learning-library',token=space['token'])[1]['courses'],[])

    def test_planning_entry_requires_an_owned_learning_space(self):
        self.assertEqual(self.call('/api/sessions',{'mode':'chat','purpose':'course_planning'})[0],422)


if __name__=='__main__':unittest.main()
