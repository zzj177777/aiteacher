import unittest
from unittest.mock import patch

from backend import chat_classroom as chat, drawing_tools, exam_lesson, matrix_demo

STEM=r'矩阵 $A=\begin{pmatrix}1&2&1\\\lambda&-1&0\\-2&1&0\end{pmatrix}$ 的秩为 2，求参数。'


class MatrixDemoTests(unittest.TestCase):
    def test_rank_parameter_exact_minor_and_elimination(self):
        rows=matrix_demo.extract(STEM)
        spec=drawing_tools.validate([matrix_demo.request(rows)])[0]
        data=spec['demo']
        self.assertEqual(data['expansion']['formula'],r'\lambda - 2')
        self.assertEqual(data['expansion']['col'],2)
        case=data['cases'][data['start']]
        self.assertEqual((case['value'],case['rank'],case['det']),('2',2,'0'))
        self.assertEqual(case['minor'],dict(rows=[0,1],cols=[1,2],value='1'))
        self.assertEqual(case['frames'][-1]['values'][-1],['0','0','0'])
        self.assertTrue(all(s['rank']==3 for s in data['cases'] if s['value']!='2'))

    def test_bad_inputs_zero_rectangular_and_swap(self):
        for rows in ([[1]],[[1,2],[3]],[[1,2],[3,'1/0']], [['x',1],[0,'t']],
                     [['2**1000000',1],[0,0]], [[True,1],[0,1]],[[0]*5]*5):
            with self.assertRaises(ValueError):
                matrix_demo.validate(dict(matrix=rows))
        for rows,rank in (([[0,0],[0,0]],0),([[0,1],[1,'1/2']],2),([[1,2,3],[2,4,6]],1)):
            case=matrix_demo.validate(dict(matrix=rows))['demo']['cases'][0]
            self.assertEqual(case['rank'],rank)
            self.assertEqual(sum(any(x!='0' for x in r) for r in case['frames'][-1]['values']),rank)

    def test_lecture_tools_are_bound_to_original_and_methods_deferred(self):
        state=chat.new_state()
        state.update(study_target={},study_brief={'mode':'exam_lesson','source':{'stem':STEM},
                     'lesson':{'outline':['先看行列式'],'answer':'2'},'planning':{'objective':'矩阵求秩'}},
                     exam_lesson={'stage':'worked'},plan=dict(id='plan',steps=['读题','方法','变式']),
                     job=dict(intent='explain_exam',route='lecturer',message_id='msg',text='讲解原题',status='pending'))
        args=dict.fromkeys(('approach','why_1','check','signal','recipe','limit','contrast'),'解释')
        args.update(issue='无',visuals=[matrix_demo.request([['9','0'],['0','9']])],
                    method_visuals=[dict(tool='draw_mindmap',title='方法',caption='梳理',markdown='# 秩\n## 子式')])
        with patch.object(chat,'call_tool',return_value=dict(tool='submit_lecturer_walkthrough',arguments=args)) as model:
            chat.run(state)
        data=model.call_args.args[1]['classroom']
        self.assertIn('matrix_demo',data['drawing_tools'])
        self.assertEqual(data['visual_guidance']['matrix'],matrix_demo.extract(STEM))
        self.assertEqual(state['messages'][-1]['visuals'][0]['matrix'],matrix_demo.extract(STEM))
        self.assertNotIn('draw_mindmap',str(chat.public(state)))
        chat.event(state,'chat_continue',{})
        self.assertEqual(state['messages'][-1]['visuals'][0]['tool'],'draw_mindmap')
        self.assertFalse(state['evidence'])

    def test_old_session_projection_and_hint_boundary(self):
        state=dict(exam_lesson={'stage':'worked'},study_brief=dict(source=dict(stem=STEM),planning=dict(objective='秩')),
                   messages=[dict(kind='worked',id='msg',text='原文')])
        for _ in range(2):
            exam_lesson.attach_demo(state)
        self.assertEqual([v['id'] for v in state['messages'][0]['visuals']],['matrix-msg'])
        self.assertEqual(state['messages'][0]['text'],'原文')
        for job,pending in [('只用文字',None),('矩阵演示',{'id':'pending'})]:
            state.update(job=dict(text=job),pending_question=pending)
            hint=drawing_tools.guidance(state,STEM)
            self.assertEqual(drawing_tools.prepare([matrix_demo.request(matrix_demo.extract(STEM))],hint),([],None))

    def test_method_changes_keep_operands_not_previous_demo(self):
        rows=matrix_demo.extract(STEM)
        previous=drawing_tools.prepare([],dict(mode='auto',matrix=rows))[0][0]
        state=dict(messages=[],exam_lesson={'stage':'worked'},study_brief={'source':{'stem':STEM}})
        for request,method in [('换一种解法','reduce'),('换一种方法','expand'),('按第二行展开','expand'),('用消元法','reduce')]:
            state['messages'].append(dict(agent='lecturer',visuals=[previous]))
            state['job']=dict(text=request)
            hint=drawing_tools.guidance(state,'讲解')
            visuals,error=drawing_tools.prepare([dict(matrix_demo.request([[8,9],[7,6]]),method='minor')],hint)
            self.assertIsNone(error)
            fresh=visuals[0]
            self.assertNotEqual(fresh['id'],previous['id'])
            self.assertEqual(fresh['demo']['method'],method)
            self.assertEqual(fresh['matrix'],rows)
            if request=='按第二行展开':
                expansion=fresh['demo']['expansion']
                self.assertTrue(expansion['byRow'])
                self.assertEqual([term['row'] for term in expansion['terms']],[1,1])
                self.assertEqual(expansion['formula'],r'\lambda - 2')
            previous=fresh

    def test_signed_cofactors(self):
        data=matrix_demo.validate(dict(matrix=[[1,2],[3,4]],method='expand',axis=1))['demo']
        self.assertEqual([t['value'] for t in data['expansion']['terms']],['-6','4'])
        self.assertEqual(data['expansion']['formula'],'-2')

    def test_diagonal_method(self):
        for rows in ([[1,2],[3,4]],[[2,5,7],[1,3,4],[8,9,2]]):
            demo=matrix_demo.validate(dict(matrix=rows,method='diagonal'))['demo']
            self.assertEqual(sum(int(t['value']) for t in demo['diagonals']),int(demo['expansion']['formula']))
        with self.assertRaises(ValueError):
            matrix_demo.validate(dict(matrix=[[1]*4]*4,method='diagonal'))
