import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

import httpx
from .agent import State
from .dynamic import Context, generate
from .memory import Link, Trace
from .test_agent import turn


class MemoryTools(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.transport = httpx.AsyncClient
        self.ctx = Context(goal='二次型如何写成对称矩阵',agent=State(),trace=Trace(turn=uuid4()),
            history=[dict(role='学生',text='我以后希望多给我举例子')])
        self.link = Link('secret-ticket',uuid4(),self.ctx)

    async def run_steps(self,*steps,fail=False):
        self.tools=[]
        self.provider=[]
        def remote(req):
            body = json.loads(req.content)
            if req.url.host=='test.invalid':
                self.provider.append(body)
                self.assertNotIn(self.link.ticket,str(body))
                self.assertNotIn(str(self.ctx.trace.turn),str(body))
                result=steps[len(self.provider)-1]
                return httpx.Response(200,json={'choices':[{'message':{'content':json.dumps(result)}}]})
            self.assertEqual(req.headers['authorization'],'Bearer secret-ticket')
            self.tools.append(body)
            if fail:
                raise httpx.ConnectError('offline')
            return httpx.Response(200,json=dict(enabled=True,can_reflect=True,saved=True,
                topic='二次型',outcomes=[dict(strategy='举例示范',independent=3,correct=2)],
                student_memory=dict(notes=[dict(text='先练习')])) )
        def client(**kw):
            return self.transport(transport=httpx.MockTransport(remote),**kw)
        with patch.dict(os.environ,AI_API_URL='https://test.invalid',AI_API_KEY='test',AI_MODEL='mock'),patch.object(httpx,'AsyncClient',side_effect=client):
            return await generate(self.ctx,link=self.link)

    async def test_automatic_context_and_active_lookup(self):
        step=await self.run_steps(dict(tool='查询记忆',query='矩阵'),turn())
        self.assertEqual(step['tool'],'查询记忆')
        self.assertEqual(self.tools[-1]['query'],'矩阵')
        self.assertIn('先练习',self.provider[0]['messages'][1]['content'])
        self.assertIn('先练习',self.provider[1]['messages'][-1]['content'])
        await self.run_steps(dict(tool='查询教学效果',query='二次型矩阵'),turn())
        self.assertIn('举例示范',self.provider[1]['messages'][-1]['content'])
        self.assertNotIn('先练习',self.provider[1]['messages'][-1]['content'])

    async def test_only_student_evidence_can_be_written(self):
        step=await self.run_steps(dict(tool='记录观察',query='我以后希望多给我举例子'),turn())
        self.assertEqual(step['tool'],'记录观察')
        self.assertEqual(self.tools[-1]['quote'],self.ctx.history[-1].text)
        self.assertEqual(self.tools[-1]['action'],'statement')
        step=await self.run_steps(dict(tool='记录观察',query='我经常算错'),turn())
        self.assertIsNone(step['tool'])
        self.assertEqual(len(self.tools),1)
        step=await self.run_steps(turn(remember=True))
        self.assertEqual(step['tool'],'记录观察')
        self.assertEqual(len(self.provider),1)
        self.ctx.history[-1].text='我喜欢先看图但不要记录'
        await self.run_steps(turn(remember=True))
        self.assertEqual(len(self.tools),1)

    async def test_degraded_mode(self):
        step=await self.run_steps(turn(),fail=True)
        self.assertEqual(self.link.status,'unavailable')
        self.assertEqual(step['action'],'交流')
        self.assertNotIn('learner',json.loads(self.provider[0]['messages'][1]['content']))

    async def test_answer_does_not_consult_history(self):
        self.ctx.board=['$2x^2+6xy+y^2$']
        from .grading import Question
        self.ctx.question=Question(prompt='请写出对称矩阵。',kind='form',board=self.ctx.board)
        self.ctx.history[-1].text='第一行二三，第二行三一'
        step=await self.run_steps()
        self.assertEqual(step['verdict'],'correct')
        self.assertFalse(self.provider)
        self.assertEqual([t['action'] for t in self.tools],['attempt'])
        self.assertNotIn(self.ctx.history[-1].text,str(self.tools))
        self.ctx.history[-1].text='提示'
        await self.run_steps(turn(remember=True))
        self.assertEqual([t['action'] for t in self.tools],['recall'])
