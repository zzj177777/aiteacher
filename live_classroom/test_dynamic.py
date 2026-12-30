import json
import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from fastapi import HTTPException
from .dynamic import Context, generate, retrieve


class DynamicTests(unittest.IsolatedAsyncioTestCase):
    def test_lookup(self):
        self.assertEqual(retrieve(Context(goal='二次型如何写成对称矩阵'))[0]['title'], '二次型写成对称矩阵')
        self.assertFalse(retrieve(Context(goal='英语单词拼写')))

    async def test_decision(self):
        step=dict(action='提问', title='练习', speech='你怎么看？', board=['$x^2$'], memory='待验证')
        def remote(request):
            ctx=json.loads(json.loads(request.content)['messages'][1]['content'])
            self.assertEqual(ctx['memory'],'学生不理解交叉项')
            self.assertTrue(ctx['references'])
            self.assertNotIn('beats',ctx)
            return httpx.Response(200,json={'choices':[{'message':{'content':json.dumps(step)}}]})
        ctx=Context(goal='二次型', memory='学生不理解交叉项')
        for invalid in (False,True):
            client=httpx.AsyncClient(transport=httpx.MockTransport(remote))
            with patch.dict(os.environ, AI_API_URL='https://test.invalid', AI_API_KEY='test', AI_MODEL='test'), patch.object(httpx,'AsyncClient',return_value=client):
                if invalid:
                    step['action']='unknown'
                    with self.assertRaises(HTTPException) as error:
                        await generate(ctx)
                    self.assertEqual(error.exception.status_code,502)
                else:
                    self.assertEqual((await generate(ctx))['action'],'提问')

    def test_exact_notes(self):
        for goal, section in [('二次型如何写成对称矩阵','6.1'),('二阶行列式','1.1'),('用行变换计算行列式','1.3')]:
            refs = retrieve(Context(goal=goal))
            self.assertTrue(refs[-1]['title'].startswith(section), refs[-1]['title'])
            self.assertLessEqual(len(refs),3)

    def test_frame_binding(self):
        from .dynamic import parse_step
        obj=dict(action='举例',title='示例',memory='已讲',lab=dict(kind='form',values=[2,6,1]),
                 frames=[dict(say='先看题。',write='$x^2-3xy+2y^2$'),dict(say='再取半。',write='$-3/2$')])
        def parse():
            return parse_step(json.dumps(obj))
        self.assertEqual(parse()['lab']['values'],[1,-3,2])
        self.assertEqual(parse()['speech'],'先看题。再取半。')
        obj['frames'][0]['write']='$ax^2+2bxy+cy^2$'
        self.assertIsNone(parse()['lab'])
        obj['frames'][0]['write']='$x^2+4xy+3y^2$'
        obj['frames'][1]['say']='怎么做？'
        self.assertIsNone(parse()['lab'])
        self.assertEqual(parse()['action'],'提问')
        obj['frames']=[]
        with self.assertRaises(ValueError):
            parse()

    def test_lab_checks(self):
        from .lab import extract
        self.assertEqual(extract('vertex',['$y=-2(x+3)^2-4$','$y=x^2$'],[-2,-3,-4]),[-2,-3,-4])
        self.assertEqual(extract('det',[r'$\begin{vmatrix}2&-1\\3&4\end{vmatrix}=11$']),[2,-1,3,4])
        with self.assertRaises(ValueError):
            extract('det',[r'$\begin{vmatrix}2&-1\\3&4\end{vmatrix}=9$'])

    def test_context_limits(self):
        for bad in ({'history':[{'role':'老师','text':'x'}]*13},
                    {'board':['$x$']*5}, {'practice':['x']*5}, {'focus':'a'*241},
                    {'level':'unknown'}, {'consecutive':3}):
            with self.assertRaises(ValueError):
                Context(goal='初中数学',**bad)

    def test_different_examples(self):
        from .lab import extract
        board=['$y=(x-2)^2+1$，顶点 $(2,1)$','由 $y=x^2$ 平移得到']
        self.assertEqual(extract('vertex',board,[1,2,1]),[1,2,1])
        self.assertIsNone(extract('vertex',board,[1,-5,7]))
        self.assertIsNone(extract('form',['$ax^2+bxy+cy^2$']))

    def test_reject_wrong_matrix(self):
        from .dynamic import parse_step
        bad=dict(action='讲解',title='对称矩阵',memory='举例',speech='看这个例子。',
                 board=['$x^2+4xy+3y^2$',r'$A=\begin{pmatrix}1&4\\4&3\end{pmatrix}$'],
                 lab=dict(kind='form',values=[1,4,3]))
        with self.assertRaises(ValueError):
            parse_step(json.dumps(bad))

    async def test_offline_endpoint(self):
        from . import server
        origin='http://127.0.0.1:8020'
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),base_url=origin) as client:
            with patch.object(server,'llm',False):
                request=dict(goal='抛物线')
                self.assertEqual((await client.post('/dynamic',json=request)).status_code,403)
                result=await client.post('/dynamic',headers={'Origin':origin,'X-Live':'1'},json=request)
                self.assertEqual(result.status_code,503)
                self.assertNotIn('beats',(await client.get('/config')).json())

    async def test_matrix_spoken_answer(self):
        # Goal example and current question deliberately have different coefficients.
        ctx = Context(goal='二次型如何写成对称矩阵，例题 x²+4xy+3y²',
                      board=['$2x^2+6xy+y^2$'],
                      history=[dict(role='老师',text='现在换一道题，请你独立写出它的对称矩阵。'),
                               dict(role='学生',text='第一行二三、第二行三一')])
        for answer in ['第一行二三、第二行三一','第一行二、三，第二行三、一。','第1行23第2行31',
                       '[[2,3],[3,1]]','2 3; 3 1','第一行是2，3，第二行是3，1','二三，三一']:
            ctx.history[-1].text=answer
            result=await generate(ctx)
            self.assertEqual(result['title'],'回答正确',answer)
            self.assertNotIn('不是',result['speech'])
            self.assertNotIn('错因',result['memory'])
        for answer,expected in [('第一行二六第二行六一','12'),('2 2;4 1','相等'),('1 3;3 1','左上角')]:
            ctx.history[-1].text=answer
            result=await generate(ctx)
            self.assertEqual(result['action'],'提问')
            self.assertIn(expected,result['speech'])
        ctx.board=['$-x^2-3xy+2y^2$']
        ctx.history[-1].text='-1 -3/2; -1.5 2'
        self.assertEqual((await generate(ctx))['title'],'回答正确')

    def test_matrix_no_guess(self):
        from .grading import parse_matrix
        for text in ['第一行二三','我不知道','第一行可能是2 3，第二行3 1，为什么','二十三','3','请换个讲法']:
            self.assertIsNone(parse_matrix(text))

    def test_matrix_widget(self):
        from .dynamic import parse_step
        raw=dict(action='提问',title='写出矩阵',speech='写出矩阵。',board=['矩阵'],memory='等待学生回答')
        for shape in ([2,2],[3,4],[4,4],[1,4],[2,0],[999,999],'two',None):
            step=parse_step(json.dumps(dict(raw,matrix_size=shape)))
            self.assertEqual(step['matrix_size'],shape if shape in ([2,2],[3,4],[4,4]) else None)
        raw.update(action='讲解',matrix_size=[2,2])
        self.assertIsNone(parse_step(json.dumps(raw))['matrix_size'])

    async def test_recovery(self):
        from .dynamic import request_step
        good = dict(action='讲解',title='展开',speech='看这个式子。',board=['$x^2$'],memory='已讲')
        wrong = dict(good,lab=dict(kind='form',values=[1,4,3]),
                     board=['$x^2+4xy+3y^2$',r'$A=\begin{pmatrix}1&4\\4&3\end{pmatrix}$'])
        for kind, first in [('length',{'finish_reason':'length'}),
                            ('format',{'message':{'content':'broken'}}),
                            ('calculation',{'message':{'content':json.dumps(wrong)}})]:
            calls=[]
            def remote(request):
                calls.append(json.loads(request.content))
                choice=first if len(calls)==1 else {'message':{'content':json.dumps(good)}}
                return httpx.Response(200,json={'choices':[choice]})
            async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as client:
                with patch.dict(os.environ,AI_API_KEY='test'):
                    step=await request_step(client,'https://test.invalid',dict(messages=[dict(content='test')]))
            self.assertEqual(step['title'],'展开')
            self.assertEqual(len(calls),2)
            if kind=='length':
                self.assertEqual(calls[1]['max_tokens'],1500)

    async def test_no_retry_on_permanent_errors(self):
        from .dynamic import request_step
        for status,code in [(401,'auth'),(402,'billing'),(400,'config'),(403,'auth'),(404,'config'),(422,'config')]:
            calls=[]
            def remote(request):
                calls.append(1)
                return httpx.Response(status,text='not for display')
            async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as client:
                with patch.dict(os.environ,AI_API_KEY='test'), self.assertRaises(HTTPException) as raised:
                    await request_step(client,'https://test.invalid',{})
            self.assertEqual(raised.exception.detail,dict(code=code,retried=False))
            self.assertEqual(len(calls),1)

    async def test_transient_recovery(self):
        from .dynamic import request_step
        good = dict(action='讲解', title='展开', speech='看这里。', board=['1'], memory='完成')
        success = {'choices':[{'message':{'content':json.dumps(good)}}]}
        for failure in (408, 429, 500, 502, 503, 504, httpx.ReadTimeout('timeout'), httpx.ConnectError('unreachable')):
            calls = []
            def remote(request):
                calls.append(json.loads(request.content))
                if len(calls) == 1:
                    if isinstance(failure, Exception):
                        raise failure
                    return httpx.Response(failure, headers={'Retry-After':'2'})
                return httpx.Response(200, json=success)
            async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as client:
                with patch.dict(os.environ,AI_API_KEY='test'), patch('asyncio.sleep') as sleep:
                    step = await request_step(client,'https://test.invalid',{'messages':[{'content':'original'}]})
            self.assertEqual(step['title'],'展开')
            self.assertEqual(calls,[calls[0],calls[0]])
            sleep.assert_awaited_once()
            if failure == 429:
                sleep.assert_awaited_once_with(2)

    async def test_retry_budget(self):
        from .dynamic import request_step
        for errors,expected,code in [
            ([500,500,500],3,'provider'),
            ([200,500,200],3,'format'),
            ([200,200],2,'format'),
            ([500,401],2,'auth'),
            ([429],1,'busy'),
            ([503],1,'cancelled')
        ]:
            calls=[]
            def remote(request):
                calls.append(1)
                status=errors[len(calls)-1]
                return httpx.Response(status,headers={'Retry-After':'90'} if status==429 else {})
            async with httpx.AsyncClient(transport=httpx.MockTransport(remote)) as client:
                with patch.dict(os.environ,AI_API_KEY='test'), patch('asyncio.sleep'), self.assertRaises(HTTPException) as raised:
                    await request_step(client,'https://test.invalid',dict(messages=[dict(content='test')]),
                                       disconnected=AsyncMock(return_value=code=='cancelled'))
            self.assertEqual(raised.exception.detail['code'],code)
            self.assertEqual(len(calls),expected)
            if code!='cancelled':
                self.assertEqual(raised.exception.detail['retried'],expected>1)

    def test_phase_rules(self):
        from .dynamic import Guide, parse_step, enforce
        frames=[dict(say='讲清这一步。',write=str(i)) for i in range(4)]
        item=parse_step(json.dumps(dict(title='复习',memory='待验证',action='讲解',frames=frames)))
        self.assertEqual(enforce(item,Guide(phase='summary'))['action'],'结束')
        with self.assertRaises(ValueError):
            enforce(item,Guide(phase='practice'))
        question=dict(action='提问',board=['$2x^2+6xy+y^2$'])
        with self.assertRaises(ValueError):
            enforce(question,Guide(phase='transfer',previous=['2x^2 + 6xy + y^2']))
        with self.assertRaises(ValueError):
            enforce(question,Guide(phase='intro'))
