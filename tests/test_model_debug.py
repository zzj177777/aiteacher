"""Planner traces capture wire bodies, survive failures, and stay session scoped."""
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from contextlib import closing, nullcontext
from unittest.mock import patch

from backend import chat_classroom as chat,model_debug as debug,tutor


def decision(action='plan'):
    return dict(action=action,message='先看这个安排。',reason='依据学习目标',goal='学习分数',
                background='学生自述刚开始学习',objective='理解平均分',
                steps=['平均分','分数意义'],plan_update='keep')


def response(arguments=None):
    return {'id':'test-response','model':'deepseek-test','choices':[{'finish_reason':'tool_calls','message':{
        'role':'assistant','content':None,'tool_calls':[{'id':'tool-1','type':'function','function':{
            'name':'arrange_learning','arguments':json.dumps(arguments or decision(),ensure_ascii=False)}}]}}],
        'usage':{'prompt_tokens':120,'completion_tokens':50}}


def lecture_response():
    raw=response({'message':'把整体平均分成几份。','covered':'平均分','next_suggestion':'再看分数的含义','visuals':[],
                  'assessment_request':{'objective':'解释平均分','covered':'平均分的概念','prerequisites':'尚未确认','reason':'小节后检查'}})
    raw['choices'][0]['message']['tool_calls'][0]['function']['name']='submit_lecturer_result'
    return raw


class ModelDebugTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{'AITEACHER_DB':str(Path(self.temp.name)/'classroom.sqlite3'),
            'AITEACHER_MODEL_DEBUG_DB':str(Path(self.temp.name)/'debug.sqlite3'),
            'AITEACHER_USAGE_DB':str(Path(self.temp.name)/'usage.sqlite3'),
            'AI_API_URL':'https://api.deepseek.com/chat/completions','AI_API_KEY':'private-model-key','AI_MODEL':'deepseek-test'})
        self.env.start()
    def tearDown(self):self.env.stop();self.temp.cleanup()

    def invoke(self,raw,state=None):
        with debug.scope(session_id='session-a',job_id='job-a'),patch.object(tutor,'urlopen',return_value=io.BytesIO(json.dumps(raw,ensure_ascii=False).encode())):
            return chat.decide(state or chat.new_state(),'我的目标是理解分数')

    def test_actual_request_pending_capture_and_verbatim_response(self):
        raw=response()
        def provider(request,timeout):
            pending=debug.recent('session-a')['calls'][0]
            self.assertEqual(pending['status'],'pending')
            self.assertEqual(pending['request'],json.loads(request.data))
            self.assertEqual(pending['request']['thinking'],{'type':'disabled'})
            self.assertEqual(pending['request']['tool_choice'],'required')
            self.assertIsNone(pending['response'])
            return io.BytesIO(json.dumps(raw,ensure_ascii=False).encode())
        with debug.scope(session_id='session-a',job_id='job-a'),patch.object(tutor,'urlopen',side_effect=provider):
            chat.decide(chat.new_state(),'想学分数')
        calls=debug.recent('session-a')['calls']
        self.assertEqual(len(calls),1)
        self.assertEqual(calls[0]['status'],'completed')
        self.assertEqual(calls[0]['response'],raw)
        self.assertEqual(calls[0]['job_id'],'job-a')
        self.assertEqual(debug.recent('session-b')['calls'],[])
        self.assertNotIn('private-model-key',json.dumps(calls))
        self.assertIsNone(debug._call.get())

    def test_selected_course_tool_is_shown_in_debug_header(self):
        state=chat.new_state();state['_course_access']={'library_id':'PRIVATE_SPACE','courses':[]}
        raw=response({'query':''});raw['choices'][0]['message']['tool_calls'][0]['function']['name']='list_learning_courses'
        result=self.invoke(raw,state)
        self.assertEqual(result['action'],'course_tool')
        self.assertEqual(debug.recent('session-a')['calls'][0]['tool'],'list_learning_courses')
        self.assertNotIn('PRIVATE_SPACE',json.dumps(debug.recent('session-a')))

    def test_invalid_tool_json_stays_visible_after_parse_failure(self):
        raw=response();raw['choices'][0]['message']['tool_calls'][0]['function']['arguments']='{invalid original JSON'
        with self.assertRaises(ValueError):self.invoke(raw)
        call=debug.recent('session-a')['calls'][0]
        self.assertEqual(call['status'],'failed')
        self.assertEqual(call['error']['code'],'arguments_json')
        self.assertEqual(call['response'],raw)

    def test_invalid_schema_is_a_failed_call_with_raw_reply(self):
        with self.assertRaises(ValueError):self.invoke(response(decision('invented_action')))
        call=debug.recent('session-a')['calls'][0]
        self.assertEqual(call['error']['code'],'invalid_enum')
        self.assertIn('invented_action',json.dumps(call['response']))

    def test_network_failure_records_request_without_unsafe_exception(self):
        with debug.scope(session_id='session-a'),patch.object(tutor,'urlopen',side_effect=TimeoutError('secret transport details')):
            with self.assertRaises(RuntimeError):chat.decide(chat.new_state(),'开始')
        call=debug.recent('session-a')['calls'][0]
        self.assertEqual(call['status'],'failed');self.assertEqual(call['error']['code'],'timeout')
        self.assertIsNotNone(call['request']);self.assertIsNone(call['response'])
        self.assertNotIn('secret transport details',json.dumps(call))

    def test_planner_never_receives_pending_private_rubric(self):
        state=chat.new_state();state['pending_question']={'question':'问题','rubric':'private-answer-key','objective':'平均分'}
        self.invoke(response(),state)
        call=debug.recent('session-a')['calls'][0]
        context=json.loads(call['request']['messages'][1]['content'])
        self.assertNotIn('rubric',context['classroom']['pending_question'])
        self.assertEqual(state['pending_question']['rubric'],'private-answer-key')
        self.assertNotIn('private-answer-key',json.dumps(call))

    def test_secret_and_reasoning_fields_are_redacted_in_nested_payloads(self):
        raw=response();message=raw['choices'][0]['message']
        message['reasoning_content']='hidden-private-reasoning'
        message['content']='private-model-key'
        self.invoke(raw)
        text=json.dumps(debug.recent('session-a'),ensure_ascii=False)
        self.assertNotIn('hidden-private-reasoning',text)
        self.assertNotIn('private-model-key',text)
        self.assertIn('已隐藏',text)
        cleaned=debug.safe({'content':json.dumps({'token':'private-session-token','rubric':'private-rubric'})})
        self.assertNotIn('private-session-token',str(cleaned));self.assertNotIn('private-rubric',str(cleaned))

    def test_later_specialist_failure_does_not_erase_or_overwrite_trace(self):
        state=chat.new_state();chat.event(state,'chat_message',{'text':'直接开始'})
        raw=response(decision('teach'))
        with debug.scope(session_id='session-a'),patch.object(tutor,'urlopen',return_value=io.BytesIO(json.dumps(raw).encode())),patch.object(chat,'specialist',side_effect=RuntimeError('later failure')):
            with self.assertRaises(RuntimeError):chat.run(state)
        calls=debug.recent('session-a')['calls']
        self.assertEqual(len(calls),1)
        self.assertEqual(calls[0]['response'],raw)
        self.assertEqual(calls[0]['status'],'completed')

    def test_retention_and_finish_order_use_start_time(self):
        for i in range(32):debug.save(dict(id=f'id-{i}',session_id='session-a',at=f'2026-10-30T00:00:{i:02d}',status='pending'))
        debug.save(dict(id='id-0',session_id='session-a',at='2026-10-30T00:00:00',status='completed'))
        calls=debug.recent('session-a')['calls']
        self.assertEqual(len(calls),30);self.assertEqual(calls[0]['id'],'id-31')
        self.assertNotIn('id-0',[call['id'] for call in calls])

    def test_specialist_transport_is_not_captured_as_planner_reply(self):
        raw=response()
        with debug.scope(session_id='session-a'),patch.object(tutor,'urlopen',side_effect=[
                io.BytesIO(json.dumps(raw).encode()),io.BytesIO(b'{"choices":[{"message":{"content":"specialist reply"}}]}')]):
            chat.decide(chat.new_state(),'学习分数')
            tutor.complete('specialist prompt',{'specialist':'private context'})
        calls=debug.recent('session-a')['calls']
        self.assertEqual(len(calls),1)
        self.assertEqual(calls[0]['response'],raw)
        self.assertNotIn('specialist prompt',json.dumps(calls))

    def test_debug_storage_failure_does_not_break_teaching(self):
        with patch.object(debug,'connect',side_effect=OSError('private local path')),self.assertLogs('backend.model_debug',level='ERROR') as logs:
            self.assertEqual(self.invoke(response())['action'],'plan')
        self.assertNotIn('private local path',''.join(logs.output))

    def test_lecturer_captures_actual_wire_request_and_is_separate_from_planner(self):
        seen=[]
        def provider(request,timeout):
            seen.append(json.loads(request.data))
            return io.BytesIO(json.dumps(lecture_response(),ensure_ascii=False).encode())
        with debug.scope(session_id='session-a',job_id='lecture-job'),patch.object(tutor,'urlopen',side_effect=provider):
            result=chat.specialist(chat.new_state(),'lecturer','讲解平均分')
        trace=debug.lecturer_trace('session-a',result['_debug_trace_id'])['call']
        self.assertEqual(trace['request'],seen[0])
        self.assertEqual(trace['response'],lecture_response())
        self.assertEqual(trace['agent'],'lecturer')
        self.assertEqual(trace['tool'],'submit_lecturer_result')
        self.assertEqual(trace['status'],'completed')
        self.assertIn('你是授课 Agent',trace['request']['messages'][0]['content'])
        self.assertEqual(json.loads(trace['request']['messages'][1]['content'])['objective'],'讲解平均分')
        self.assertEqual(debug.recent('session-a')['calls'],[])
        self.assertIsNone(debug.lecturer_trace('session-b',trace['id'])['call'])
        self.assertIsNone(debug._call.get())

    def test_committed_lecture_is_bound_to_its_own_request_not_latest_call(self):
        state=chat.new_state()
        with debug.scope(session_id='session-a',job_id='lecture-job'),patch.object(tutor,'urlopen',side_effect=lambda *args,**kwargs:io.BytesIO(json.dumps(lecture_response()).encode())):
            for topic in ('讲解平均分','再讲解分数'):
                chat.event(state,'chat_message',{'text':topic,'recipient':'lecturer'})
                chat.run(state)
        messages=[m for m in state['messages'] if m.get('agent')=='lecturer' and m.get('status')=='ai']
        self.assertEqual(len(messages),2)
        self.assertNotEqual(messages[0]['debug_trace_id'],messages[1]['debug_trace_id'])
        from backend import app as server
        for message,topic in zip(messages,('讲解平均分','再讲解分数')):
            with patch.object(server,'connect',return_value=nullcontext(None)),patch.object(server,'read_session',return_value=state):
                trace=server.lecturer_debug('session-a',message['id'],token='fixture')['call']
            self.assertEqual(json.loads(trace['request']['messages'][1]['content'])['objective'],topic)
        self.assertNotIn('_debug_trace_id',json.dumps(state['tasks']))
        self.assertEqual(debug.lecturer_trace('session-a',None),{'call':None,'reason':'not_recorded'})

    def test_lecturer_trace_retention_does_not_evict_planner_calls(self):
        self.invoke(response())
        for i in range(32):debug.save(dict(id=f'lecture-{i}',agent='lecturer',session_id='session-a',at=f'2026-10-30T01:00:{i:02d}',status='completed'))
        self.assertEqual(len(debug.recent('session-a')['calls']),1)
        self.assertIsNone(debug.lecturer_trace('session-a','lecture-0')['call'])
        self.assertEqual(debug.lecturer_trace('session-a','lecture-31')['call']['id'],'lecture-31')

    def test_lecturer_trace_hides_private_fields_and_preserves_failed_requests(self):
        state=chat.new_state();state['pending_question']={'question':'问题','rubric':'PRIVATE_ANSWER','objective':'平均分'}
        raw=lecture_response();raw['choices'][0]['message']['reasoning_content']='PRIVATE_REASONING'
        with debug.scope(session_id='session-a'),patch.object(tutor,'urlopen',return_value=io.BytesIO(json.dumps(raw).encode())):
            result=chat.specialist(state,'lecturer','private-model-key')
        text=json.dumps(debug.lecturer_trace('session-a',result['_debug_trace_id']))
        self.assertNotIn('PRIVATE_ANSWER',text);self.assertNotIn('PRIVATE_REASONING',text);self.assertNotIn('private-model-key',text)
        with debug.scope(session_id='session-a'),patch.object(tutor,'urlopen',side_effect=TimeoutError('private details')):
            with self.assertRaises(RuntimeError):chat.specialist(chat.new_state(),'lecturer','讲解分数')
        with closing(debug.connect()) as db:
            records=[json.loads(row[0]) for row in db.execute('SELECT record FROM lecturer_traces')]
        failed=next(record for record in records if record['status']=='failed')
        self.assertIsNotNone(failed['request']);self.assertIsNone(failed['response'])
        self.assertNotIn('private details',json.dumps(failed))


if __name__=='__main__':unittest.main()
