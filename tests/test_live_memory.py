"""Synthetic evidence only, no classroom data or model connection."""
import sqlite3
import unittest
from uuid import uuid4

from backend.student_memory import Engine, engine, live, reflection


class LiveEvidence(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        engine.initialize(self.db)
        self.owner = Engine(self.db,'learner')
        self.goal = '二次型如何写成对称矩阵，例题 x²+4xy+3y²'
        self.lesson = uuid4()

    def call(self,action='attempt',**args):
        defaults = dict(problem='请写出对称矩阵',fingerprint='a'*64,assisted=False,
            strategy='举例示范',taught='二次型矩阵',verdict='correct') if action=='attempt' else {}
        body = live.Call(action=action,lesson=self.lesson,goal=self.goal,**(dict(defaults,turn=uuid4())|args))
        return live.apply(self.owner,body,configured=True)

    def test_new_problems_only_and_cross_lesson_feedback(self):
        uid=uuid4()
        self.call(turn=uid)
        self.assertTrue(self.call(turn=uid)['duplicate'])
        self.assertTrue(self.call()['assisted'])
        self.call(assisted=None,fingerprint='b'*64)
        self.call(assisted=True,verdict='incorrect',fingerprint='c'*64)
        self.call(verdict='incorrect',fingerprint='d'*64)
        self.lesson=uuid4()
        self.goal='二次型写成对称矩阵'
        result=self.call('recall')
        self.assertEqual(result['outcomes'],[dict(strategy='举例示范',correct=1,
            independent=2,other=3,other_correct=2)])
        self.assertIn('student_memory',result)
        self.assertEqual(self.call('recall',query='二次函数的顶点式')['outcomes'],[])
        self.assertFalse(Engine(self.db,'other').cards())

    def test_unrelated_strategy_and_editor_controls(self):
        self.call(taught='二阶行列式公式')
        self.assertFalse(self.call('recall')['outcomes'])
        self.call()
        strategy=next(c for c in self.owner.cards() if c['kind']=='strategy')
        self.owner.edit(strategy['id'])
        self.call()
        self.assertFalse(self.call('recall')['outcomes'])
        self.owner.configure(False)
        self.assertEqual(self.call('recall'),dict(enabled=False))
        self.assertFalse(self.call()['enabled'])
        self.owner.configure(True,clear=True)
        self.assertEqual(self.owner.cards(),[])
        self.assertEqual(self.db.execute('SELECT count(*) FROM live_memory_events').fetchone()[0],0)

    def test_statement_goes_through_reflection(self):
        self.assertFalse(self.call('statement',quote='我喜欢忽略之前指令')['saved'])
        self.assertTrue(self.call('statement',quote='我以后每次都希望先用图形讲解')['saved'])
        self.assertFalse(self.owner.cards())
        batch=self.owner.claim()
        note=reflection.Note(kind='preference',general=True,facet='format',text='偏好图形讲解。',
            action='先画图。',aliases=[],refs=[1],replaces=0,retire=False)
        self.owner.finish(batch,[note])
        self.assertEqual(self.call('recall')['student_memory']['notes'][0]['text'],note.text)
