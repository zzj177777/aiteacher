"""Offline educational contract tests for the two pilot subjects."""
import copy
import io
import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from fractions import Fraction
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from backend import chat_classroom as chat, courses, evidence, exam_analysis, knowledge_graph as kg
from backend import learning_profile as lp, practice, quality, session_jobs as jobs, session_store as store, study, usage
from backend.errors import TeachingError


class StudyTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.enterContext(patch.object(store,'DB_PATH',Path(temp.name)/'test.sqlite3'))
        self.enterContext(patch.dict(os.environ,{'AITEACHER_USAGE_DB':str(Path(temp.name)/'usage.sqlite3')}))
        store.initialize()
        with store.connect() as db:
            study.initialize(db)

    def create(self, db, **fields):
        goal = study.Goal(**(fields or dict(graph_id='linear-algebra',point_id='determinantProperties')))
        return study.start(db,'student',study.Start(key='practice-key',goals=[goal]))[0]['session_id']

    def test_all_graph_nodes_have_valid_ids_numeric_answers_and_no_cycle(self):
        for gid in kg.TOPICS:
            graph = kg.load(gid)
            def visit(pid, path):
                self.assertNotIn(pid,path)
                for pre in graph['points'][pid]['requires']:
                    visit(pre,path+[pid])
            for pid,p in graph['points'].items():
                visit(pid,[])
                topic=kg.evidence_topic({},p['title'])
                self.assertEqual((topic['graph_id'],topic['point_id']),(gid,pid))
                for transfer in (False,True):
                    q,v,method,dimension=practice.exercise(pid,7,3,transfer)
                    self.assertTrue(q and method and dimension)
                    if transfer:
                        self.assertEqual(dimension,'transfer')
                        self.assertNotEqual(q,practice.exercise(pid,7,3,False)[0])
                    self.assertEqual(Fraction(v),practice.math_engine.number(v))

    def test_aliases_and_small_context(self):
        for name,pid in [('行列式按第一行展开','cofactor'),('交换两行行列式怎么变','determinantProperties'),
                         ('求特征值','characteristic'),('求抛物线对称轴','vertex'),('矩阵乘法','matrix')]:
            graph=kg.reference({},name)['knowledge_graph']
            self.assertEqual(graph['focus'][0]['id'],pid)
            self.assertLess(sum(len(group['points']) for group in graph['groups']),8)
        self.assertEqual(kg.reference({'school_context':{'subject_id':'english'}},'矩阵乘法'),{})

    def test_local_grade_private_rubric_and_hint(self):
        with store.connect() as db:
            sid=self.create(db)
            self.assertEqual(sid,self.create(db))
            state=store.load_state(db,sid)
            self.assertNotIn('rubric',chat.public(state)['pending_question'])
            expected=state['pending_question']['rubric']['answer']
            chat.event(state,'study_hint',{})
            chat.event(state,'chat_message',{'text':expected})
            store.save_state(db,sid,state)
            store.save_state(db,sid,state)
            item=lp.for_library(db,'student')['topics'][0]
            self.assertEqual((item['attempt_count'],item['status'],item['hint_count']),(1,'assisted',1))
            self.assertEqual(lp.for_library(db,'other')['topics'],[])
            chat.event(state,'study_transfer',{})
            self.assertEqual(state['pending_question']['dimension'],'transfer')
            self.assertNotEqual(state['pending_question']['question'],state['evidence'][0]['question'])

    def test_grading_survives_planner_timeout_and_retry_does_not_grade_twice(self):
        with store.connect() as db:
            sid=self.create(db)
            state=store.load_state(db,sid)
            state['pending_question'].pop('numeric')
            chat.event(state,'chat_message',dict(text='-5'))
            store.save_state(db,sid,state)
        result=dict(verdict='correct',message='答对',observation='正确',next_suggestion='继续')
        plan=dict(action='ask',goal='目标',message='再试一下吗',background='初学',plan_update='keep')
        with patch.object(jobs,'configured',return_value=True),patch.object(chat,'specialist',return_value=result) as grader,patch.object(chat,'decide',side_effect=[TimeoutError(),plan]):
            jobs.run_chat(sid,state['job']['id'],state)
            with store.connect() as db:
                state=store.load_state(db,sid)
                self.assertEqual(state['job']['status'],'failed')
                self.assertEqual(len(state['evidence']),1)
                self.assertIsNone(state['pending_question'])
                self.assertNotIn('_learning_profile',state)
                self.assertEqual(lp.for_library(db,'student')['topics'][0]['status'],'initial')
                chat.event(state,'chat_retry',{})
                store.save_state(db,sid,state)
            jobs.run_chat(sid,state['job']['id'],state)
            self.assertEqual(grader.call_count,1)
            with store.connect() as db:
                self.assertEqual(store.load_state(db,sid)['job']['status'],'completed')
                self.assertEqual(db.execute('SELECT count(*) FROM learning_attempts').fetchone()[0],1)

    def test_same_question_across_sessions_cannot_be_independent(self):
        with store.connect() as db:
            for i in range(3):
                sid=str(i)
                item=dict(id=sid,verdict='incorrect' if i<2 else 'correct',answer='5',
                          topic=kg.evidence_topic({},'矩阵乘法'),delivery='whiteboard',question='计算 2+3')
                db.execute("INSERT INTO sessions VALUES(?,?,?,?)",(sid,'x',json.dumps(dict(evidence=[item])),sid))
                courses.attach(db,sid,'student',None,'旧课堂')
            db.execute('DELETE FROM attempt_offsets')
            evidence.initialize(db)
            profile=lp.for_library(db,'student')
            self.assertEqual(profile['topics'][0]['status'],'assisted')
            self.assertEqual(profile['metrics']['independent'],dict(correct=0,total=1))

    def test_delayed_assessment_and_reset(self):
        start=datetime(2026,1,1,tzinfo=timezone.utc)
        def attempt(day,verdict='correct'):
            return dict(id=str(day),question=str(day),verdict=verdict,topic={},dimension='transfer' if day else 'rule',assessed_at=(start+timedelta(days=day)).isoformat())
        records=[]
        for day,status,delta in [(0,'initial',1),(1,'independent',3),(3,'independent',7),(7,'stable',14),(14,'stable',28)]:
            records.append(attempt(day))
            result=lp.summarize(copy.deepcopy(records),start+timedelta(days=day))
            self.assertEqual(result['status'],status)
            self.assertEqual(result['next_review_at'],(start+timedelta(days=delta)).isoformat())
            self.assertFalse(result['due'])
        result=lp.summarize(records+[attempt(15,'incorrect')],start+timedelta(days=15))
        self.assertTrue(result['due'])
        self.assertEqual(result['status'],'needs_practice')

    def test_exam_self_report_does_not_count_as_an_attempt(self):
        question=exam_analysis.Question(number='3',stem='已知抛物线',choices=[],figure=None,
          main_skill='韦达定理',supporting_skills=[],key_step=None,solution_steps=[],answer='6',
          missing_information=[],teaching_support=dict(planning=dict(objective='根的乘积',prerequisites=[]),
          lesson=dict(outline=['提取系数'],common_pitfalls=[],checkpoint='看哪项'),
          assessment=dict(variation='更换常数项',rubric=['应用公式'])))
        with store.connect() as db:
            sid=self.create(db,mode='exam',question=question,self_report='wrong')
            state=store.load_state(db,sid)
            self.assertEqual(lp.for_library(db,'student')['topics'],[])
            self.assertEqual(state['study_target']['point_id'],'vieta')
            self.assertEqual(chat.context(state)['targeted_practice']['assessment']['variation'],'更换常数项')
            self.assertNotIn('rubric',json.dumps(chat.public(state)))
            question.missing_information=['缺图']
            with self.assertRaises(ValueError):study.target(study.Goal(mode='exam',question=question,self_report='guess'),[])

    def test_quarantined_resources_cannot_start(self):
        with store.connect() as db:
            key=next(r['key'] for r in quality.resources() if r['point_id']=='determinantProperties')
            db.execute("INSERT INTO teacher_reviews VALUES('', 'content', ?, 'disagree', '')",(key,))
            with self.assertRaises(HTTPException):self.create(db)

    def test_responses_usage_and_budget(self):
        response={'status':'completed','usage':{'input_tokens':23,'output_tokens':7},
                  'output':[{'role':'assistant','type':'message','content':[{'type':'output_text','text':'{"questions":[],"page_notes":[]}'}]}]}
        with patch.dict(os.environ,{'AI_DAILY_CALL_LIMIT':'1'}),usage.scope(agent='exam_analysis',library_id='student'),patch.object(exam_analysis.opener,'open',return_value=io.BytesIO(json.dumps(response).encode())):
            exam_analysis.call_vision(bytearray(b'x'),'image/jpeg','dummy',model='deepseek-flash')
            with self.assertRaises(TeachingError):usage.reserve_call()
        summary=usage.for_library('student',[],[])
        self.assertEqual((summary['prompt_tokens'],summary['completion_tokens'],summary['exam_calls']),(23,7,1))
        self.assertEqual(usage.for_library('other',[],[])['call_count'],0)

    def test_cached_plan_does_not_advance_twice_after_interruption(self):
        with store.connect() as db:
            sid=self.create(db,graph_id='linear-algebra',point_id='matrix',mode='lesson')
            state=store.load_state(db,sid)
            state['plan']['nodes'].append(dict(id='second',title='下一个例子',status='pending',delivered=False))
            chat.event(state,'chat_continue',{})
            store.save_state(db,sid,state)
        teach=dict(action='teach',goal='矩阵乘法',message='继续学习',background='初学',plan_update='keep',
                   objective='下一个例子',steps=['矩阵乘法'],reason='继续')
        lecture=dict(message='讲解',covered='讲解',next_suggestion='检查理解')
        with patch.object(jobs,'configured',return_value=True),patch.object(chat,'decide',return_value=teach) as planner,patch.object(chat,'specialist',side_effect=[TimeoutError(),lecture]),patch.object(jobs.plain_language,'enqueue',return_value=(None,False)):
            jobs.run_chat(sid,state['job']['id'],state)
            with store.connect() as db:
                state=store.load_state(db,sid)
                chat.event(state,'chat_retry',{})
                store.save_state(db,sid,state)
            jobs.run_chat(sid,state['job']['id'],state)
            self.assertEqual(planner.call_count,1)
            with store.connect() as db:
                saved=store.load_state(db,sid)
                self.assertEqual(saved['job']['status'],'completed')
                self.assertEqual(chat.current_node(saved)['id'],'second')

    def test_model_diagnosis_requires_followup_for_numeric_only_answer(self):
        from backend import diagnosis, tutor
        result=dict(error_type='性质',hypothesis='可能混淆符号',evidence='答5',diagnostic_question='交换两行呢？',
                    suggested_lesson='性质',next_action='prerequisite',confidence='medium',prerequisite_id='determinant')
        with patch.object(tutor,'call_tool',return_value=dict(tool='report_diagnosis',arguments=result)):
            data=diagnosis.analyze(dict(title='性质',answer='5',verdict='incorrect'),[],{'determinant':'概念'})
            self.assertEqual((data['confidence'],data['next_action'],data['prerequisite_id']),('low','diagnostic_question','none'))
            result['prerequisite_id']='outside'
            with self.assertRaises(TeachingError):
                diagnosis.analyze(dict(title='性质',answer='5',verdict='incorrect'),[],{'determinant':'概念'})

    def test_subgraph_candidate_selection(self):
        state={'course':{'title':'线性代数'}}
        graph=kg.reference(state,'列向量逐项相乘')["knowledge_graph"]
        self.assertLessEqual(len(graph['candidates']),5)
        self.assertTrue(graph['candidates'])
        point=graph['candidates'][0]
        self.assertEqual(kg.evidence_topic(state,'选取方法',selected=point)['point_id'],point)
        self.assertNotIn('point_id',kg.evidence_topic(state,'选取方法',selected='nonexistent'))

    def test_separate_device_revocation_and_denied_session_token(self):
        from backend import accounts
        with store.connect() as db:
            sid=self.create(db)
            db.execute("INSERT INTO learning_libraries VALUES('student','invalid','date')")
            db.execute("INSERT INTO learner_accounts VALUES('demo','student','salt','verifier')")
            a=accounts.device(db,'student','demo')
            b=accounts.device(db,'student','demo')
            store.read_session(db,sid,a['token'])
            db.execute('DELETE FROM learner_devices WHERE token_hash=?',(accounts.hashlib.sha256(a['token'].encode()).hexdigest(),))
            with self.assertRaises(HTTPException):store.read_session(db,sid,a['token'])
            self.assertEqual(store.read_session(db,sid,b['token'])['study_target']['point_id'],'determinantProperties')
            with self.assertRaises(HTTPException):store.read_session(db,sid,accounts.device(db,'other','other')['token'])

    def test_elapsed_time_excludes_long_breaks(self):
        data=dict(state={},objective='乘法',question='求值',asked_at='2026-01-01T00:00:00+00:00')
        self.assertEqual(evidence.metadata(**data,answered_at='2026-01-01T00:00:14+00:00')['elapsed_seconds'],14)
        self.assertIsNone(evidence.metadata(**data,answered_at='2026-01-01T02:00:00+00:00')['elapsed_seconds'])
