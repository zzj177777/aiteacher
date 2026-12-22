"""Lecturer calls, safety boundaries and whiteboard handoff with synthetic model responses."""
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from backend import chat_classroom as chat, digital_board as board, drawing_tools as drawing, tutor


def visual(tool='model_lab', **fields):
    return dict(tool=tool, title='观察模型', caption='拖动滑杆，对比变化。', **fields)


def vector():
    return dict(kind='vector', coords=[0, 0, 2, 1], label='向量', color='green')


def slider(**values):
    return {**dict(name='a', min=-2, max=2, value=1), **values}


class InteractiveTools(unittest.TestCase):
    def test_geometry_curve_and_controls_are_normalized_without_mutating_request(self):
        request = visual('draw_geometry', parameters=[slider()], objects=[
            vector(), dict(kind='point', coords=['a', 'a^2']),
            dict(kind='curve', coords=['log(x,2)+a*sin(x)']),
            dict(kind='circle', coords=[0, 0, 'sqrt(a^2+1)']),
            dict(kind='segment', coords=[0, 0, 'a', 2]),
            dict(kind='polygon', coords=[0, 0, 1, 0, 0, 'a']),
        ], readouts=[dict(label='面积', expression='abs(a)/2')])
        spec = drawing.validate([request])[0]
        self.assertEqual(spec['objects'][0]['coords'], ['0', '0', '2', '1'])
        self.assertEqual(request['objects'][0]['coords'], [0, 0, 2, 1])
        self.assertEqual(spec['parameters'][0], slider(step=0.04, label='a'))
        self.assertEqual(spec['engine'], 'SVG')
        self.assertEqual((spec['x_min'], spec['x_max'], spec['y_min'], spec['y_max']), (-5, 5, -5, 5))

    def test_templates_are_fresh_and_use_the_same_safe_protocol(self):
        for name, control_count in [('linear_transform', 4), ('parabola', 3), ('traveling_wave', 2)]:
            first, second = drawing.validate([visual(preset=name)] * 2)
            self.assertEqual(len(first['parameters']), control_count)
            self.assertTrue(first['objects'] and first['readouts'])
            self.assertEqual(first['objects'], second['objects'])
            self.assertNotEqual(first['id'], second['id'])
            self.assertIsNot(first['objects'][0], second['objects'][0])
            self.assertEqual('duration' in first, name == 'traveling_wave')

    def test_animation_time_and_optional_lab_timeline(self):
        point = dict(kind='point', coords=['cos(2*pi*t)', 'sin(2*pi*t)'])
        animation, lab = drawing.validate([
            visual('animate_scene', objects=[point]),
            visual(parameters=[slider()], duration=3, objects=[dict(kind='point', coords=['a*t', '0'])]),
        ])
        self.assertEqual(animation['duration'], 6)
        self.assertEqual(lab['duration'], 3)
        for invalid in (visual('draw_geometry', objects=[point]),
                        visual(objects=[point], parameters=[slider()]),
                        visual('draw_geometry', objects=[point], duration=4)):
            with self.assertRaises(ValueError):
                drawing.validate([invalid])

    def test_untrusted_formulas_never_become_executable_content(self):
        for value in ['1/(', '2x', 'x=3', 'x**2', 'sqrt()', 'sin(x,1)', 'cos', 'log(x,2,3)',
                      'x.constructor', 'print(x)', 'alert(1)', 'x\n+1', "(x, 2)", 'x;3', 'x[0]',
                      'x<2', 'lambda:1', 'sin.__class__', '1e309', 'd*x', 't', '2//3', '?', '&', 'x+'*80]:
            for item in (visual('draw_function', expression=value),
                         visual('draw_geometry', objects=[dict(kind='curve', coords=[value])])):
                with self.subTest(value=value), self.assertRaises(ValueError):
                    drawing.validate([item])

    def test_invalid_inputs_and_expensive_scenes_are_rejected(self):
        for item in [
            visual(preset='unknown'), visual(preset='parabola', x_min=-10),
            visual('animate_scene', preset='traveling_wave'), visual(objects=[vector()]),
            visual('draw_geometry', script='no', objects=[vector()]),
            visual('draw_geometry', y_max=float('nan'), objects=[vector()]),
            visual('draw_geometry', objects=[]), visual('draw_geometry', objects=[vector()] * 21),
            visual('draw_geometry', objects=[dict(kind='curve', coords=['x'])] * 5),
            visual('draw_geometry', objects=[dict(kind='polygon', coords=[1] * 7)]),
            visual('draw_geometry', objects=[dict(kind='circle', coords=[1, 2])]),
            visual('draw_geometry', objects=[dict(kind='point', coords=['x', 0])]),
            visual('draw_geometry', objects=[dict(kind='point', coords=[True, 0])]),
            visual('draw_geometry', objects=[dict(vector(), click='no')]),
            visual('draw_geometry', objects=[dict(vector(), color='url(https://example.org)')]),
            visual('draw_geometry', objects=[dict(vector(), label='字'*33)]),
            visual('draw_geometry', objects=[dict(vector(), kind=[])]),
            visual('draw_geometry', objects=[vector()], readouts=[dict(label='x', expression='x')]),
            visual('draw_geometry', objects=[vector()], readouts=[dict(label='1', expression='1')] * 7),
            visual([], preset='parabola'), visual(preset=[]),
            visual('animate_scene', objects=[vector()]),
            visual(parameters=[slider()], objects=[vector()]),
            *[visual('animate_scene', duration=d, objects=[vector()]) for d in (0, 31, 1e100, True, [], {})],
            *[visual(parameters=p, objects=[vector()]) for p in [
                [], [slider()] * 2, [slider(step=0)], [slider(step=1e-10)], [slider(name='x')],
                [slider(name=[])], [slider(value=9)], [slider(max=0, min=0)], [slider(max=float('inf'))],
            ]],
        ]:
            with self.subTest(item=item), self.assertRaises(ValueError):
                drawing.validate([item])


class ToolSelection(unittest.TestCase):
    def test_guidance_is_local_to_request_and_topic(self):
        for topic, suggestion in [
            ('知识框架', 'draw_mindmap'), ('用流程图展示步骤', 'draw_diagram'),
            ('比较矩形逼近', 'draw_riemann_sum'), ('函数图像', 'draw_function'),
            ('向量投影', 'draw_geometry'), ('让点动起来', 'animate_scene'), ('线性变换', 'model_lab'),
        ]:
            self.assertEqual(drawing.guidance({}, topic)['suggestion'], suggestion)
        self.assertEqual(drawing.guidance({}, '复述术语'), {'mode': 'auto'})
        state = {'job': {'text': '画一张思维导图'},
                 'messages': [{'agent': 'lecturer', 'visuals': [visual(preset='parabola')]}]}
        hint = drawing.guidance(state, '函数图像')
        self.assertEqual(hint['mode'], 'requested')
        self.assertEqual(hint['suggestion'], 'draw_mindmap')
        self.assertEqual(hint['recent_titles'], ['观察模型'])

    def lecture(self, items, request='用交互实验讲线性变换', pending=False):
        state = chat.new_state()
        if pending:
            state['pending_question'] = {'id': 'q', 'question': '测评', 'rubric': 'PRIVATE_ANSWER'}
            chat.event(state, 'chat_example', {})
        else:
            chat.event(state, 'chat_message', dict(text=request, recipient='lecturer'))
        response = dict(tool='submit_lecturer_result', arguments={
            'message': '线性变换将单位正方形映射为平行四边形。', 'covered': '面积倍率',
            'next_suggestion': '检查理解', 'visuals': items,
            'assessment_request': dict(objective='面积倍率', covered='行列式', prerequisites='向量', reason='检查理解')})
        with patch.object(chat, 'call_tool', return_value=response) as call, patch.object(chat, 'check_course_output') as check:
            chat.run(state)
        self.assertEqual(call.call_count, 1)
        self.assertEqual(state['job']['status'], 'completed')
        message = next(m for m in state['messages'] if m.get('agent') == 'lecturer' and m.get('status') == 'ai')
        return message, call.call_args.args, check.call_args.args[1], state['tasks']

    def test_lecturer_to_digital_board_with_one_validated_request(self):
        msg, (system, data, definitions), scope, tasks = self.lecture([visual(preset='linear_transform')])
        self.assertIn('linear_transform', system)
        self.assertEqual(data['classroom']['visual_guidance']['suggestion'], 'model_lab')
        schema = definitions[0]['function']['parameters']['properties']['visuals']
        self.assertEqual(set(schema['items']['properties']['tool']['enum']), set(drawing.TOOLS))
        self.assertIn('面积倍率', scope)
        self.assertIn('拖动滑杆', scope)
        self.assertTrue(any(t['recipient'] == 'drawing' and t['feedback']['tool'] == 'model_lab' for t in tasks))
        spec = msg['visuals'][0]
        self.assertEqual(spec['status'], 'validated')
        # The board keeps the original artifact even when its designer omitted an assignment.
        response = dict(tool='design_step_board', arguments=dict(title='观察变化', steps=[
            dict(title='观察变化', board='行列式', source_quote=msg['text'], narration='观察面积。', visual_ids=[])]))
        with patch.object(board, 'call_tool', return_value=response) as call:
            result = board.design(msg, '初学者')
        self.assertEqual(call.call_args.args[1]['visuals'][0]['id'], spec['id'])
        self.assertEqual(result['steps'][0]['visual_ids'], [spec['id']])

    def test_invalid_call_cannot_erase_a_valid_lab_or_the_lecture(self):
        msg, _, _, tasks = self.lecture([{'tool': []}, visual(preset='parabola'), {'tool': 'bad'}])
        self.assertEqual(len(msg['visuals']), 1)
        self.assertEqual(sum(t['recipient'] == 'drawing' for t in tasks), 1)
        self.assertTrue(msg['visual_error'])
        for items in [None, {}, [None], [visual(preset='parabola')] * 4]:
            msg, _, _, _ = self.lecture(items)
            self.assertTrue(msg['text'] and msg['visual_error'])
            self.assertFalse(msg['visuals'])

    def test_text_only_and_pending_assessment_suppress_visuals(self):
        for request, pending in [('不用图，简单解释线性变换', False), ('举例', True)]:
            msg, (_, data, definitions), _, tasks = self.lecture([visual(preset='linear_transform')], request, pending)
            self.assertEqual(data['classroom']['visual_guidance']['mode'], 'none')
            self.assertNotIn('PRIVATE_ANSWER', json.dumps(data))
            self.assertEqual(definitions[0]['function']['parameters']['properties']['visuals']['maxItems'], 0)
            self.assertFalse(msg['visuals'] or msg['visual_error'])
            self.assertFalse(any(t['recipient'] == 'drawing' for t in tasks))


    def test_provider_protocol_for_simultaneous_lab_animation_and_followup(self):
        """Run the adapter and parser; substitute only the remote HTTP response."""
        scene = visual('animate_scene', objects=[dict(kind='point', coords=['t', 't^2'])])
        scene['title'] = '抛物线上的动点'
        args = dict(message='曲线上点的位置随横坐标变化。', covered='抛物线', next_suggestion='比较变化',
                    visuals=[visual(preset='parabola'), scene],
                    assessment_request=dict(objective='图像', covered='坐标关系', prerequisites='函数', reason='检查'))
        response = {'choices': [{'finish_reason': 'tool_calls', 'message': {'tool_calls': [
            {'function': {'name': 'submit_lecturer_result', 'arguments': json.dumps(args)}}]}}]}
        state = chat.new_state()
        chat.event(state, 'chat_message', dict(text='用互动实验和动画讲抛物线', recipient='lecturer'))
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            'AI_API_URL': 'https://model.example.invalid/chat/completions', 'AI_API_KEY': 'test', 'AI_MODEL': 'test',
            'AITEACHER_USAGE_DB': str(Path(directory)/'usage.db'),
            'AITEACHER_MODEL_DEBUG_DB': str(Path(directory)/'debug.db'),
        }), patch.object(tutor, 'urlopen', return_value=io.BytesIO(json.dumps(response).encode())) as provider:
            chat.run(state)
        self.assertEqual(provider.call_count, 1)
        body = json.loads(provider.call_args.args[0].data)
        self.assertEqual(body['tools'][0]['function']['name'], 'submit_lecturer_result')
        lecture = next(m for m in state['messages'] if m.get('agent') == 'lecturer' and m.get('status') == 'ai')
        self.assertEqual([v['tool'] for v in lecture['visuals']], ['model_lab', 'animate_scene'])
        self.assertEqual(lecture['visuals'][1]['duration'], 6)
        chat.event(state, 'chat_message', dict(text='已经做了对照。\n在「观察模型」中，当前数据为 a=0。这个结果说明了什么？',
                                              recipient='lecturer'))
        hint = drawing.guidance(state, '解释当前读数')
        self.assertEqual(hint['mode'], 'followup')
        self.assertEqual(hint['reference']['preset'], 'parabola')
        self.assertEqual(hint['reference']['objects'][0]['coords'], ['a*(x-b)^2+c'])
        self.assertNotIn('抛物线上的动点', json.dumps(hint, ensure_ascii=False))
