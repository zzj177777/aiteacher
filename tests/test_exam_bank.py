"""Offline tests for the question bank, including classroom and archive handoffs."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from backend import chat_classroom as chat, exam_bank as bank, exam_engine as engine
from backend import exam_analysis as vision, exam_check as check, exam_papers as papers
from backend import session_store as store, study, exam_learning
from backend.errors import TeachingError

STEM = r'计算行列式 $\begin{vmatrix}2&1\\3&4\end{vmatrix}$'


def question(n, text, *missing):
    return dict(number=n, stem=text, figure=None, choices=[], missing_information=list(missing))


def fixture(db, pid='p', lid='mine'):
    db.execute("INSERT INTO exam_papers VALUES(?,?,?,?)", (pid,lid,'示例大学《线性代数》2024-2025 学年',store.now()))
    papers.insert_files(db,pid,[('示例.pdf','application/pdf',b'example',2)])
    pages = papers.detail(db,lid,pid)['pages']
    for page, data in zip(pages, [
        vision.PrintedPage(transcript='一、计算题（共3小题，每题5分，共15分）',
                           questions=[question('1',STEM),question('2','已知矩阵 A','跨页')],page_notes=[]),
        vision.PrintedPage(transcript='下一页',questions=[question(None,'求其秩','前页'),
            question('3（1）','求特征值'),question('3（2）','求特征向量')],page_notes=[]),
    ]):
        papers.save_result(db,pid,page['id'],'transcribe',data)
    return bank.view(db,lid,pid)


def analysis(answer='5'):
    return dict(engine=engine.VERSION, model='offline', references=[], analysis=engine.Analysis(
        chapter='行列式', kind='数值行列式计算', main='determinant2x2', supporting=['determinantProperties'],
        prerequisites=['determinant'], methods=['二阶公式法'], skills=['运算'], focus='计算二阶行列式',
        key='对角线乘积作差', answer=answer, confidence='高', difficulty=1, reason='直接应用公式',
        signals='二阶方阵', variation='交换两行', rubric=['符号正确'], missing=[], new_points=[],
        steps=[dict(point='determinant2x2',action='2×4−1×3=5',probe='二阶单位阵的行列式是多少？',
                    criterion='判据甲，结果为1',pitfall='误用加法'),
               dict(point='determinantProperties',action='交换行复核',probe='行列式值为3，交换两行后是多少？',
                    criterion='判据乙，结果为−3',pitfall='忘记变号')]).model_dump())


def edit(i, **updates):
    data={k:i.get(k) for k in bank.Edit.model_fields}
    return bank.Edit(**{**data, **updates})


class BankTests(unittest.TestCase):
    def setUp(self):
        path=Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(store,'DB_PATH',path/'test.sqlite3'))
        self.enterContext(patch.dict('os.environ',{'AITEACHER_USAGE_DB':str(path/'usage.sqlite3')}))
        store.initialize()
        with store.connect() as db:
            study.initialize(db)
            self.p=fixture(db)
        self.q=self.p['items'][0]['id']
        self.model=self.enterContext(patch.object(engine,'analyze',return_value=analysis()))

    def analyze(self):
        return bank.analyze('p',self.q,0,lid='mine')

    def lesson(self, online=True):
        from fastapi import BackgroundTasks
        item=self.analyze()
        goal=study.Goal(mode='exam_lesson',paper_id='p',item_id=self.q,item_revision=item['revision'])
        request=study.Start(key='worked-example',goals=[goal])
        background=BackgroundTasks()
        with store.connect() as db, patch('backend.tutor.configured',return_value=online):
            tasks=study.start(db,'mine',request,background)
            self.assertEqual(study.start(db,'mine',request,background),tasks)
            self.assertEqual(len(background.tasks),int(online))
            sid=tasks[0]['session_id']
            return sid,store.load_state(db,sid)

    def teach(self,state,issue='无'):
        args=dict(issue=issue,approach='看矩阵阶数',why_1='先乘后减',why_2='交换行变号',
                  check='复核得到负五',signal='二行二列',recipe='先求两个积，再相减',
                  limit='三阶不能直接套',contrast='倒过来由结果求未知元')
        with patch.object(chat,'call_tool',return_value=dict(tool='submit_lecturer_walkthrough',arguments=args)) as model:
            chat.run(state)
            system,context,tools=model.call_args.args
            self.assertIn('先完整示范原题',system)
            self.assertEqual(context['classroom']['targeted_practice']['source']['stem'],STEM)

    def test_lesson_then_method_then_independent_transfer(self):
        sid,state=self.lesson()
        self.assertEqual(state['messages'][0]['text'],STEM)
        self.assertIsNone(state['pending_question'])
        with self.assertRaises(ValueError):
            chat.event(state,'chat_continue',{})
        self.teach(state)
        self.assertIn('先乘后减',state['messages'][-1]['text'])
        self.assertNotIn('三阶不能直接套',str(chat.public(state)))
        with self.assertRaises(ValueError):
            chat.event(state,'study_transfer',{})
        chat.event(state,'chat_continue',{})
        self.assertIn('三阶不能直接套',state['messages'][-1]['text'])
        self.assertNotIn('判据甲',str(chat.public(state)))
        self.assertEqual(state['evidence'],[])
        with patch('backend.tutor.configured',return_value=True):
            chat.event(state,'study_transfer',{})
        new=dict(question='第一行是 1 和 x，第二行是 1 和 3，行列式值为 1，求 x。',
                 message='说明思路',rubric='私有标准',objective='逆用公式')
        with patch.object(chat,'specialist',return_value=new):
            chat.run(state)
        self.assertNotIn('私有标准',str(chat.public(state)))
        self.assertEqual(state['exam_lesson']['stage'],'practice')
        for verdict in ('not_answer','partial','correct'):
            chat.event(state,'chat_message',{'text':{'not_answer':'怎么做','partial':'3−x','correct':'3−x=1，x=2'}[verdict]})
            self.assertEqual(state['job']['route'],'assessment_answer')
            with patch.object(chat,'specialist',return_value=dict(message='说明',verdict=verdict,observation='符号')):
                chat.run(state)
            self.assertEqual(bool(state['pending_question']),verdict!='correct')
        self.assertEqual([e['verdict'] for e in state['evidence']],['partial','correct'])
        self.assertEqual(state['evidence'][-1]['dimension'],'transfer')
        self.assertEqual(state['evidence'][-1]['exam_item'],self.q)
        self.assertTrue(state['evidence'][-1]['assisted'])
        self.assertEqual(state['exam_lesson']['stage'],'done')
        with store.connect() as db:
            store.save_state(db,sid,state)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM learning_attempts').fetchone()[0],2)
        with patch('backend.tutor.configured',return_value=True):
            chat.event(state,'study_transfer',{})
        with patch.object(chat,'specialist',return_value=new),self.assertRaises(TeachingError):
            chat.run(state)

    def test_exam_lesson_fallback_and_hint(self):
        _,state=self.lesson(False)
        self.assertIn('2×4',state['messages'][1]['text'])
        chat.event(state,'chat_continue',{})
        self.assertIn('ad-bc',state['messages'][-1]['text'])
        with patch('backend.tutor.configured',return_value=False),self.assertRaises(ValueError):
            chat.event(state,'study_transfer',{})
        with patch('backend.tutor.configured',return_value=True):
            chat.event(state,'study_transfer',{})
        with patch.object(chat,'specialist',return_value=dict(message='说明',question='交换两行后求值',
                objective='公式',rubric='检查变号')):
            chat.run(state)
        q=state['pending_question']
        chat.event(state,'chat_example',{})
        with patch.object(chat,'specialist',return_value=dict(message='看看对角线',covered='提示')):
            chat.run(state)
        self.assertIs(state['pending_question'],q)
        self.assertTrue(q['assisted'])
        self.assertFalse(state['evidence'])

    def test_exam_lesson_conflict_and_scope(self):
        _,state=self.lesson()
        self.teach(state,'有矛盾，检查符号')
        self.assertTrue(state['exam_lesson']['issue'])
        self.assertFalse(any(m.get('kind')=='worked' for m in state['messages']))
        with self.assertRaises(ValueError):
            chat.event(state,'chat_continue',{})
        rev=state['exam_lesson']['revision']
        with store.connect() as db:
            for lid,revision in [('theirs',rev),('mine',rev+1)]:
                goal=study.Goal(mode='exam_lesson',paper_id='p',item_id=self.q,item_revision=revision)
                with self.assertRaises(HTTPException):
                    study.start(db,lid,study.Start(key='invalid-item',goals=[goal]))

    def test_cross_page_and_subquestions(self):
        self.assertEqual((self.p['raw_count'],len(self.p['items']),self.p['total']),(5,3,15))
        second,third=self.p['items'][1:]
        self.assertEqual(second['pages'],[1,2])
        self.assertFalse(second['missing'])
        self.assertIn('求其秩',second['stem'])
        self.assertEqual(len(third['sources']),2)
        self.assertEqual(self.p['gaps'],[])
        bank.edit('p',self.q,edit(self.p['items'][0],label='4',score=7),'mine')
        p=bank.library('mine')['papers'][0]
        self.assertEqual((p['gaps'],p['total']),([1],17))

    def test_cache_scope_versions_and_replacement(self):
        item=self.analyze()
        self.assertEqual(item['check']['status'],'pass')
        with store.connect() as db:
            q2=fixture(db,'same')['items'][0]['id']
            q3=fixture(db,'other','theirs')['items'][0]['id']
        self.assertEqual(bank.analyze('same',q2,0,lid='mine')['origin'],'复用')
        bank.analyze('other',q3,0,lid='theirs')
        self.assertEqual(self.model.call_count,2)
        with self.assertRaises(HTTPException):
            bank.versions('p',self.q,'theirs')
        with self.assertRaises(HTTPException) as err:
            bank.edit('p',self.q,edit(item,revision=0),'mine')
        self.assertEqual(err.exception.status_code,409)
        item=bank.edit('p',self.q,edit(item,approved=True),'mine')
        self.assertTrue(item['approved'])
        self.model.side_effect=TeachingError('provider_request','timeout','超时')
        with self.assertRaises(HTTPException):
            bank.analyze('p',self.q,2,True,'mine')
        self.assertEqual(len(bank.versions('p',self.q,'mine')),2)
        updated=bank.edit('p',self.q,edit(item,stem='变更题干',approved=False),'mine')
        self.assertIsNone(updated['analysis'])
        self.assertFalse(updated['approved'])
        with store.connect() as db:
            first=papers.detail(db,'mine','p')['pages'][0]
            data=vision.PrintedPage(transcript=first['transcript'],questions=[question('1',STEM)],page_notes=[])
            papers.save_result(db,'p',first['id'],'transcribe',data)
            self.assertEqual(bank.view(db,'mine','p')['items'][0]['revision'],3)
            data.questions[0].stem='不同的原始题目'
            papers.save_result(db,'p',first['id'],'transcribe',data)
            self.assertFalse(db.execute("SELECT * FROM exam_versions WHERE qid=?",(self.q,)).fetchone())

    def test_conflict_and_mocks(self):
        self.model.return_value=analysis('4')
        i=self.analyze()
        self.assertEqual(i['check']['status'],'conflict')
        body=bank.MockRequest(title='练习',ids=[self.q],variants=True)
        with self.assertRaises(HTTPException):
            bank.create_mock('p',body,'mine')
        with self.assertRaises(HTTPException):
            bank.edit('p',self.q,edit(i,approved=True),'mine')
        bank.edit('p',self.q,edit(i,approved=True,analysis=analysis()['analysis']),'mine')
        mid=bank.create_mock('p',body,'mine')['id']
        with patch.object(engine,'variant',return_value=dict(stem=STEM.replace('4','5'),answer='7',solution='10−3')) as m:
            for _ in range(2):
                mock=bank.generate_variant(mid,self.q,'mine')
            m.assert_called_once()
            self.assertEqual(mock['questions'][0]['check']['status'],'pass')
        with self.assertRaises(HTTPException):
            bank.delete_mock(mid,'theirs')
        papers.delete('p',None,'mine')
        self.assertEqual(bank.library('mine')['mocks'],[])
        with store.connect() as db:
            self.assertFalse(db.execute("SELECT * FROM exam_versions").fetchone())

    def test_diagnosis_remediation_and_learning_record(self):
        item=self.analyze()
        goal=study.Goal(mode='exam',paper_id='p',item_id=self.q,item_revision=item['revision'])
        with store.connect() as db:
            profile=[dict(graph_id='linear-algebra',point_id='determinantProperties',status='needs_practice')]
            _,_,queue=exam_learning.plan(db,'mine',goal,profile)
            self.assertEqual(queue[0]['topic']['point_id'],'determinantProperties')
            sid=study.start(db,'mine',study.Start(key='test-bank',goals=[goal]))[0]['session_id']
            state=store.load_state(db,sid)
        self.assertFalse(bank.library('mine')['profile'])
        self.assertNotIn('判据甲',str(chat.public(state)))
        for verdict in ('incorrect','correct'):
            chat.event(state,'chat_message',{'text':'−3'})
            with patch.object(chat,'specialist',return_value=dict(message='说明',verdict=verdict,observation='符号')):
                chat.run(state)
            if verdict=='incorrect':
                self.assertTrue(state['pending_question']['exam_retry'])
                chat.event(state,'chat_message',{'text':'999999'})
                chat.event(state,'chat_message',{'text':state['pending_question']['rubric']['answer']})
                self.assertEqual(state['study_target']['point_id'],'determinantProperties')
        self.assertIsNone(state['pending_question'])
        self.assertEqual(len(state['evidence']),4)
        with store.connect() as db:
            store.save_state(db,sid,state)
        self.assertEqual({t['point_id'] for t in bank.library('mine')['profile']},
                         {'determinant2x2','determinantProperties'})
        self.assertEqual(bank.library('theirs')['profile'],[])

    def test_bounded_algebra(self):
        self.assertEqual(check.numeric(STEM,'−5')['status'],'conflict')
        plain='计算行列式 |5 2; 1 3| 的值。'
        self.assertEqual(check.numeric(plain,'13')['status'],'pass')
        self.assertEqual(check.numeric(plain,'12')['status'],'conflict')
        self.assertIsNone(check.numeric(plain.replace('1 3','13'),'13'))
        self.assertIsNone(check.numeric(STEM,'2*4-3'))
        self.assertIsNone(check.numeric(STEM.replace('4','x'),'3'))
        s=r'解方程组 $\begin{cases}x_1+x_2=1\\2x_1+2x_2=2\end{cases}$ 通解'
        self.assertEqual(check.numeric(s,'(1,0)+t(-1,1)')['status'],'pass')
        self.assertEqual(check.numeric(s,'(2,0)+t(-1,1)')['status'],'conflict')
        with self.assertRaises(ValueError):
            engine.validate_links(engine.Analysis(**{**analysis()['analysis'],'main':'unknown'}),'linear-algebra')
