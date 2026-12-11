import json
import sqlite3
import unittest

from backend import chat_classroom, courses, knowledge_graph, learning_profile


class KnowledgeGraphTests(unittest.TestCase):
    def test_graph_depends_on_topic_and_school_subject(self):
        state = chat_classroom.new_state()
        state['job'] = {'route': 'auto', 'text': '我想学行变换化上三角'}
        reference = chat_classroom.context(state)['knowledge_graph']
        self.assertEqual(reference['id'], 'linear-algebra')
        self.assertEqual(reference['focus'][0]['id'], 'determinantTriangular')
        self.assertNotIn('answer', reference['focus'][0])
        state['school_context'] = {'subject_id': 'english', 'stage_id': 'junior'}
        self.assertNotIn('knowledge_graph', chat_classroom.context(state))

    def test_assessment_answer_does_not_change_teaching_scope(self):
        state = {'school_context': {'subject_id': 'math', 'stage_id': 'junior'},
                 'pending_question': {'objective': '顶点式与平移'},
                 'job': {'route': 'assessment_answer', 'text': '特征向量'}}
        topic = knowledge_graph.evidence_topic(state, '顶点式与平移')
        self.assertEqual((topic['graph_id'], topic['point_id']), ('quadratic-function', 'vertex'))


class LearningProfileTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.execute('CREATE TABLE sessions(id TEXT PRIMARY KEY, state TEXT, created_at TEXT)')
        courses.initialize(self.db)

    def attach(self, session_id, library_id, evidence):
        state = {'mode': 'chat', 'evidence': evidence}
        self.db.execute('INSERT INTO sessions VALUES(?,?,?)', (session_id, json.dumps(state), '2026-01-01'))
        courses.attach(self.db, session_id, library_id, None, '课堂')

    def test_latest_status_and_isolation_from_other_libraries(self):
        topic = knowledge_graph.evidence_topic({'course': {'title': '线性代数'}}, '换行变号')
        prior = dict(id='q1', topic=topic, answer='6', verdict='incorrect',
                     assessed_at='2026-01-01T09:00:00+00:00')
        latest = dict(id='q2', topic=topic, answer='-6', verdict='correct', assisted=True,
                      assessed_at='2026-01-03T09:00:00+00:00')
        self.attach('first', 'mine', [prior])
        self.attach('second', 'mine', [latest, dict(latest, id='empty', verdict='not_answer')])
        self.attach('other', 'theirs', [dict(latest, id='q3', answer='other learner', assisted=False)])
        profile = learning_profile.for_library(self.db, 'mine')['topics']
        self.assertEqual(len(profile), 1)
        self.assertEqual(profile[0]['status'], 'assisted')
        self.assertEqual(profile[0]['attempt_count'], 2)
        self.assertEqual([e['id'] for e in profile[0]['recent_evidence']], ['q2', 'q1'])
        scope = {'course': {'title': '行列式'}, '_learning_profile': profile}
        reference = learning_profile.reference(scope)['learning_profile']['topics']
        self.assertNotIn('answer', reference[0])
        scope['course'] = {'title': '物理', 'id': 'another-course'}
        self.assertEqual(learning_profile.reference(scope), {})
