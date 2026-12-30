import json
import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import httpx

from . import billing, server


class Billing(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(billing,'DB',Path(tmp.name)/'test.sqlite'))
        self.enterContext(patch.dict(os.environ,AI_API_URL='https://api.deepseek.com/chat/completions',
                                     AI_MODEL='deepseek-flash',AI_API_KEY='test',LIVE_HOLIDAYS=''))
        self.key = uuid4()
        self.url = 'http://127.0.0.1:8020'
        self.headers = {'origin':self.url,'x-live':'1','x-lesson':str(self.key)}

    def test_rates(self):
        def cost(hour):
            timestamp = datetime(2026,12,29,hour,tzinfo=billing.BEIJING).timestamp()
            return billing.tokens(dict(prompt_tokens=1000,prompt_cache_hit_tokens=300,completion_tokens=50),
                                  'deepseek-flash',timestamp)['cost']
        self.assertAlmostEqual(cost(9),.001812)
        self.assertAlmostEqual(cost(12),.000906)
        self.assertEqual(cost(14),cost(9))
        self.assertEqual(cost(18),cost(12))
        with patch.dict(os.environ,LIVE_HOLIDAYS='2026-12-29'):
            self.assertEqual(cost(9),cost(12))
        self.assertEqual(billing.synthesis('你好A！','doubao-seed-tts-3.0')['chars'],6)
        self.assertEqual(billing.synthesis('你好A！','doubao-seed-tts-2.0')['chars'],4)

    async def test_bill_endpoint_and_retry(self):
        origin = self.url
        events = iter(['bad json',json.dumps(dict(action='讲解',title='例子',speech='讲清楚。',board=['x'],memory='已讲')),
                       json.dumps(dict(status='uncertain',detail='请说得具体一点。'))])
        def remote(request):
            data=json.loads(request.content)
            self.assertNotIn(str(self.key),str(data))
            return httpx.Response(200,json={'usage':{'prompt_tokens':120,'completion_tokens':20,
                                  'prompt_cache_hit_tokens':30},'choices':[{'message':{'content':next(events)}}]})
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=server.app),base_url=origin) as client:
            with patch.object(server,'llm',True):
                for data in [dict(goal='数学'),dict(goal='数学',board=['定义'],
                      question=dict(prompt='说说理解。',board=['定义'],kind='explain'),
                      history=[dict(role='学生',text='我觉得是这样')])]:
                    upstream=httpx.AsyncClient(transport=httpx.MockTransport(remote))
                    with patch.object(httpx,'AsyncClient',return_value=upstream):
                        res=await client.post('/dynamic',headers=self.headers,json=data)
                        self.assertEqual(res.status_code,200)
            with patch.object(server,'voice',dict(model='doubao-seed-tts-3.0')),patch.object(server,'doubao_synthesize',return_value=b'123'):
                res=await client.post('/voice',headers=self.headers,json={'text':'你好！'})
                self.assertEqual(res.status_code,200)
            res=await client.post('/lesson-bill',headers=self.headers)
            self.assertEqual(res.status_code,200)
            bill=res.json()
            self.assertEqual((bill['lesson'],bill['review'],bill['retry'],bill['chars']),(2,1,1,5))
            self.assertEqual((bill['incoming'],bill['outgoing'],bill['hit']),(360,60,90))
            self.assertEqual(bill['unpriced'],0)
            self.assertGreater(bill['cost'],.00075)
            self.assertEqual((await client.post('/lesson-bill',headers={'x-lesson':str(self.key)})).status_code,403)
            self.assertIsNone(billing.report(uuid4())['cost'])
            self.assertNotIn('我觉得是这样'.encode(),billing.DB.read_bytes())

    def test_unknown_and_pending(self):
        token=billing.lesson.set(self.key)
        try:
            with billing.call('lesson','unknown') as meter:
                self.assertEqual(billing.report(self.key)['pending'],1)
                meter['usage']=dict(prompt_tokens=500,completion_tokens=200)
            with billing.call('lesson'):
                pass
            bill=billing.report(self.key)
            self.assertEqual(bill['unpriced'],2)
            self.assertIsNone(bill['cost'])
            self.assertIsNone(bill['lesson_cost'])
            self.assertEqual(bill['incoming'],500)
        finally:
            billing.lesson.reset(token)
