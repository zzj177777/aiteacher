"""No real provider calls."""
import asyncio
import json
import tempfile
from pathlib import Path
from uuid import uuid4
import unittest
from unittest.mock import patch

import httpx
from . import server
from .turns import Detector


class Runtime(unittest.IsolatedAsyncioTestCase):
    async def test_silent_audio(self):
        gate=Detector()
        try:
            for _ in range(20):
                self.assertFalse(await gate.start(bytes(1024)))
        finally:
            await gate.vad.cleanup()

    async def test_streaming(self):
        def remote(request):
            body=json.loads(request.content)
            self.assertTrue(body['stream'])
            visible=json.loads(body['messages'][-1]['content'])['visible']
            self.assertEqual(len(visible),2)
            frames=[json.dumps({'choices':[{'delta':{'content':t}}]}) for t in ['交叉项','要取半。','分别写入','两个位置。']]
            return httpx.Response(200,text=''.join('data: '+s+'\n\n' for s in frames+['[DONE]']))
        client=httpx.AsyncClient(transport=httpx.MockTransport(remote))
        with patch.object(server,'llm',True),patch.object(server.httpx,'AsyncClient',return_value=client),patch.dict(
            server.os.environ,AI_API_URL='https://classroom.invalid',AI_API_KEY='unit-test',AI_MODEL='fixture'):
            result=[s async for s in server.stream_answer(server.Question(text='讲一下',step=1))]
            self.assertEqual(result,['交叉项要取半。','分别写入两个位置。'])

    async def test_local_boundary(self):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),base_url='http://127.0.0.1:8020') as client:
            data={'text':'为什么取半？','step':0}
            for origin in ['http://evil.invalid','http://127.0.0.1:8012']:
                res=await client.post('/ask',json=data,headers={'origin':origin,'x-live':'1'})
                self.assertEqual(res.status_code,403)
            headers={'origin':'http://127.0.0.1:8020','x-live':'1'}
            with patch.object(server,'llm',False):
                res=await client.post('/ask',json=data,headers=headers)
                self.assertIn('交叉项',res.text)
                res=await client.post('/ask',json={**data,'step':-1},headers=headers)
                self.assertEqual(res.status_code,422)
                self.assertEqual((await client.get('/.env')).status_code,404)

    async def test_dynamic_recovery_and_local_limit(self):
        from collections import deque
        calls = []
        def remote(request):
            calls.append(json.loads(request.content))
            if len(calls)==1:
                return httpx.Response(500)
            step = dict(action='讲解', title='基础', speech='先看这个式子。', board=['x'], memory='已讲')
            return httpx.Response(200, json={'choices':[{'message':{'content':json.dumps(step)}}]})
        url='http://127.0.0.1:8020'
        headers={'origin':url, 'x-live':'1'}
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),base_url=url) as client:
            upstream=httpx.AsyncClient(transport=httpx.MockTransport(remote))
            with (patch.object(server,'llm',True), patch.object(httpx,'AsyncClient',return_value=upstream),
                  patch.dict(server.calls,{'/dynamic':(deque(),1)}),
                  patch.dict(server.os.environ,AI_API_URL='https://test.invalid',AI_API_KEY='test',AI_MODEL='test')):
                for expected in (200,429):
                    res=await client.post('/dynamic',headers=headers,json={'goal':'数学','guide':{'phase':'intro'}})
                    self.assertEqual(res.status_code,expected)
                self.assertTrue(0<int(res.headers['Retry-After'])<=60)
                self.assertEqual(len(calls),2)
                self.assertEqual(calls[0],calls[1])

    async def test_asr_session(self):
        class Provider:
            def __init__(self):
                self.events=[]
                self.end=asyncio.Event()
            async def __aenter__(self):return self
            async def __aexit__(self,*args):pass
            async def send(self,s):
                self.events.append(json.loads(s))
                if self.events[-1]['type']=='session.close':
                    self.end.set()
            async def recv(self):return '{"type":"session.created"}'
            async def __aiter__(self):
                await self.end.wait()
                yield '{"type":"conversation.item.input_audio_transcription.completed","transcript":"讲一下"}'
                yield '{"type":"session.closed"}'
        class Socket:
            headers={'origin':'http://localhost','host':'localhost'}
            client_state=type('State',(),{'name':'CONNECTED'})
            audio=True
            results=[]
            async def accept(self):pass
            async def receive(self):
                if self.audio:
                    self.audio=False
                    return dict(type='websocket.receive',bytes=bytes(1024))
                return dict(type='websocket.receive',text='end')
            async def send_json(self,data):self.results.append(data)
            async def close(self,code=1000):self.code=code
        fake=Provider()
        socket=Socket()
        with patch.object(server,'asr_key','unit-test'),patch.object(server,'connect',return_value=fake):
            key=uuid4()
            with tempfile.TemporaryDirectory() as tmp, patch.object(server.billing,'DB',Path(tmp)/'test.sqlite'):
                await server.listen(socket,key)
                usage=server.billing.report(key)
                self.assertEqual(usage['pending'],0)
                self.assertAlmostEqual(usage['seconds'],.032)
                self.assertAlmostEqual(usage['asr_cost'],.032/3600)
        self.assertEqual(socket.code,1000)
        self.assertEqual(socket.results[-1],{'type':'final','text':'讲一下'})
        self.assertEqual([r['type'] for r in fake.events],['session.create','input_audio_buffer.append','session.close'])
