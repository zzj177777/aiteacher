import json
import os
import unittest
from unittest.mock import patch
import httpx
from fastapi import HTTPException

from .agent import State, validate
from .dynamic import Context, generate, parse_step


def turn(action='交流', **kw):
    raw = dict(action=action, title='二次型', frames=[dict(say='你好，我是林老师。之前学过矩阵吗？',write='二次型')],
               memory='刚见面', plan=['了解起点','用矩阵写二次型'], purpose='找到合适的起点', replies=['没接触过','学过'])
    return dict(raw, **kw)


class Teacher(unittest.IsolatedAsyncioTestCase):
    async def execute(self, ctx, *responses):
        self.requests=[]
        def remote(req):
            self.requests.append(json.loads(req.content))
            answer = responses[len(self.requests)-1]
            return httpx.Response(200,json={'choices':[{'message':{'content':json.dumps(answer)}}]})
        client=httpx.AsyncClient(transport=httpx.MockTransport(remote))
        with patch.dict(os.environ,AI_API_URL='https://test.invalid',AI_API_KEY='test',AI_MODEL='mock'),patch.object(httpx,'AsyncClient',return_value=client):
            return await generate(ctx)

    async def test_adaptive_choices(self):
        ctx=Context(goal='矩阵',agent=State(opening=True))
        step=await self.execute(ctx,turn())
        self.assertTrue(step['dialogue'])
        self.assertNotIn('question',step)
        self.assertNotIn('guide',json.loads(self.requests[0]['messages'][1]['content']))
        ctx=Context(goal='矩阵',agent=State(plan=['先复习']),history=[dict(role='学生',text='直接挑战')])
        for action in ['补讲','答疑','举例','小结','讲解','提问']:
            speech='这个位置是多少？' if action=='提问' else '从这里开始。'
            step=await self.execute(ctx,turn(action,frames=[dict(say=speech,write='x')]))
            self.assertEqual(step['action'],action)
            self.assertEqual(step['agent']['replies'],[])

    async def test_local_tool_loop(self):
        ctx=Context(goal='数学',agent=State())
        calc=dict(tool='验算',query='求对称矩阵',check='form',board=['$2x^2+6xy+y^2$'])
        step=await self.execute(ctx,calc,turn())
        self.assertEqual(step['tool'],'验算')
        self.assertEqual(len(self.requests),2)
        self.assertIn('[["2", "3"], ["3", "1"]]',self.requests[-1]['messages'][-1]['content'])
        lookup=dict(tool='查资料',query='二次型如何写成对称矩阵')
        step=await self.execute(ctx,lookup,turn())
        self.assertIn('二次型写成对称矩阵',step['sources'])
        self.assertIn('二次型写成对称矩阵',self.requests[-1]['messages'][-1]['content'])
        with self.assertRaises(HTTPException):
            await self.execute(ctx,calc,calc,calc)
        self.assertEqual(len(self.requests),3)

    async def test_grade_becomes_observation(self):
        board=['$2x^2+6xy+y^2$']
        q=dict(prompt='请写出对称矩阵。',kind='form',board=board)
        ctx=Context(goal='矩阵',agent=State(),question=q,question_bound=True,board=board,
                    history=[dict(role='学生',text='第一行二三、第二行三一')])
        step=await self.execute(ctx)
        self.assertEqual(self.requests,[])
        self.assertTrue(step['observation'])
        self.assertEqual(step['verdict'],'correct')
        self.assertEqual(step['action'],'反馈')
        ctx.history[-1].text='为什么是这样'
        step=await self.execute(ctx,turn('答疑',frames=[dict(say='展开看有两项。',write='x')]))
        self.assertEqual(step['action'],'答疑')
        self.assertNotIn('checked',step)
        self.assertEqual(json.loads(self.requests[0]['messages'][1]['content'])['pending_check']['verdict'],'hint')
        ctx.agent.finish=True
        ending=turn('结束',frames=[dict(say='下课。',write='回顾')],plan=[])
        self.assertEqual((await self.execute(ctx,ending))['action'],'结束')

    def test_support_evidence(self):
        quiz=turn('提问',assisted=False,frames=[dict(say='请写出对称矩阵，注意交叉项系数要平分。',write='x')])
        step=validate(State(),quiz,parse_step(quiz,autonomous=True))
        self.assertTrue(step['agent']['assisted'])
        closing=turn('结束',frames=[dict(say='你独立完成了这道题。',write='回顾')])
        evidence=dict(problem='题',answer='3',method='exact',feedback='答对了',verdict='correct',assisted=True)
        with self.assertRaises(ValueError):
            validate(State(finish=True,observations=[evidence]),closing,parse_step(closing,autonomous=True))

    def test_boundaries(self):
        def check(state,action):
            raw=turn(action,frames=[dict(say='复习。',write='要点')])
            validate(state,raw,parse_step(raw,autonomous=True))
        for state, action in [(State(opening=True),'讲解'),(State(streak=2),'举例'),
                              (State(),'结束'),(State(has_attempt=True),'结束'),(State(),'提问')]:
            with self.assertRaises(ValueError):
                check(state,action)
        check(State(invited=True,has_attempt=True),'结束')
