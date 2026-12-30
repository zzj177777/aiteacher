import json
import unittest
from unittest.mock import patch

from backend.answer_engine import prepare, grade
from backend.answer_review import validate
from .dynamic import Context, generate, parse_step

FORM='$2x^2+y^2+6xy$'
MAT=r'$A=\begin{pmatrix}2&-1\\3&4\end{pmatrix}$'


class Grading(unittest.IsolatedAsyncioTestCase):
    def test_reordered_and_equivalent(self):
        for expr in (FORM,'$6yx+2x²+y²$',r'$2x_1^2+6x_1x_2+x_2^2$'):
            r=prepare('这个对称矩阵应该怎么表示？',(expr,))
            for text in ['对角线是2和1，另外两格都是3','第一行二三，第二行三一','[[2.0,6/2],[3,1]]']:
                self.assertEqual(grade(r,text).status,'correct',(expr,text))
            self.assertEqual(grade(r,'第一行二三').status,'uncertain')
            self.assertEqual(grade(r,'[[2,6],[6,1]]').status,'incorrect')
            self.assertEqual(grade(r,'提示').status,'hint')
        self.assertEqual(grade(prepare('两个位置各填多少？',(FORM,)),'三').status,'correct')
        self.assertEqual(grade(prepare('交叉项系数是多少？',(FORM,)),'六').status,'correct')

    def test_exact_cases(self):
        for kind,board,answer in [
            ('form',('$x²+4xz+3z²+y²$',),'[[1,0,2],[0,1,0],[2,0,3]]'),
            ('determinant',(MAT,),'十一'), ('rank',(MAT,),'二'),
            ('transpose',(MAT,),'[[2,3],[-1,4]]'),
            ('inverse',(MAT,),'[[4/11,1/11],[-3/11,2/11]]'),
            ('product',(MAT,'$B=[[1,0],[0,1]]$'),'[[2,-1],[3,4]]'),
            ('arithmetic',('$1/4+0.25$',),'二分之一'),
            ('arithmetic',('$2×(-3)+1$',),'负五'),
            ('equivalent',('$(x-2)^2$',),'4-4x+x²'),
            ('equivalent',('$x^2-1$',),'(x+1)(x-1)')]:
            with self.subTest(kind=kind,answer=answer):
                r=prepare('测试',board,kind)
                self.assertEqual(grade(r,answer).status,'correct')
                self.assertEqual(grade(r,'我没说完').status,'uncertain')

    def test_ambiguous(self):
        for source in ['x^99999','1/0','1/x','3**5','3 4','2+','(1+2','a.__class__','x^2+sin(x)']:
            self.assertIsNone(prepare('测试',(source,),'equivalent'))
        self.assertIsNone(prepare('写对称矩阵',(FORM,'$x²-4xy+y²$'),'form'))
        self.assertIsNone(prepare('计算',(MAT,MAT),'determinant'))

    def test_quote_guard(self):
        bad=dict(status='incorrect',quote='两个格子都填六',detail='你错误地把交叉项系数全放进了两个位置。')
        self.assertEqual(validate(bad,'两个位置各填三').status,'uncertain')
        self.assertEqual(validate(bad,'两个格子都填六').status,'incorrect')

    async def test_retry_keeps_original_question(self):
        step=parse_step(json.dumps(dict(action='提问',speech='现在请写出这个矩阵。',title='试试',memory='待验证',
            board=[FORM],check='form')))
        with patch('live_classroom.dynamic.request_step',side_effect=AssertionError),patch(
                'live_classroom.grading.review',side_effect=AssertionError):
            for text,status in [('提示','hint'),('第一行二三','uncertain'),('[[2,6],[6,1]]','incorrect'),
                                ('[[2,3],[3,1]]','correct')]:
                ctx=Context(goal='另一道例题',board=step['board'],question=step['question'],question_bound=True,
                            history=[dict(role='老师',text=step['speech']),dict(role='学生',text=text)])
                step=await generate(ctx)
                self.assertEqual(step['verdict'],status)
                self.assertEqual(step['method'],'exact')
                if status in ('hint','uncertain'):
                    self.assertEqual(step['memory'],'')
        self.assertIsNone(step['question'])

    async def test_focused_answer(self):
        from .grading import assess, Question
        q=Question(prompt='两个位置各填多少？',board=[FORM],kind='entry')
        ctx=Context(goal='二次型',board=q.board,question=q,focus=FORM,
                    history=[dict(role='学生',text='三')])
        self.assertEqual((await assess(ctx))['verdict'],'correct')
        ctx.history[0].text='这一步怎么来的？'
        self.assertIsNone(await assess(ctx))
        self.assertIsNone(prepare(q.prompt,(FORM,),'form'))

    async def test_semantic_isolation(self):
        from .grading import assess, Question
        from backend.answer_engine import Verdict
        q=Question(prompt='解释为什么。',board=[FORM],kind='explain',criterion='解释理由')
        ctx=Context(goal='另一个例题',board=q.board,question=q,memory='以前的错因',
                    history=[dict(role='学生',text='我说的是两个位置各贡献一次')])
        with patch.dict('os.environ',AI_API_URL='https://test.invalid',AI_API_KEY='test',AI_MODEL='fixture'),patch(
                'live_classroom.grading.review',return_value=Verdict('uncertain','请继续说。','semantic')) as reviewer:
            result=await assess(ctx)
            reviewer.assert_awaited_once()
            self.assertNotIn(ctx.memory,str(reviewer.call_args))
            self.assertNotIn(ctx.goal,str(reviewer.call_args))
            self.assertEqual(result['memory'],ctx.memory)
            self.assertEqual(result['verdict'],'uncertain')
