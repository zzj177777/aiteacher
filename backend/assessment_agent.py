"""One assessment specialist for chat and whiteboard delivery.

The lecturer supplies context, never questions or answer keys. Presentation
adapters may deliver a question but cannot author or grade it themselves.
"""
from .prompt_store import text as prompt_text

VERDICTS = ['correct', 'partial', 'incorrect', 'uncertain', 'not_answer']


def run(call, classroom, objective, answer=None, *, request=None, question=None):
    text = lambda: {'type': 'string'}
    if answer is None:
        fields = {key: text() for key in ('message', 'question', 'rubric', 'objective')}
        instruction = (
            prompt_text('assessment_agent_run_1'))
    else:
        fields = {key: text() for key in ('message', 'verdict', 'observation', 'next_suggestion')}
        fields['verdict'] = {'type': 'string', 'enum': VERDICTS}
        instruction = (
            prompt_text('assessment_agent_run_2'))
    candidates = (classroom.get('knowledge_graph') or {}).get('candidates') or []
    if answer is None and candidates:
        fields['point_id']={'type':'string','enum':['none',*candidates]}
        instruction += ' 根据考查的核心能力选择最相关候选知识点的 point_id，没有可靠匹配则填 none。'
    instruction += (
        prompt_text('assessment_agent_run_3'))
    # Other pending questions and their rubrics are irrelevant to this task.
    classroom = dict(classroom)
    # Personalized questions, independent grading.
    if answer is not None:
        classroom.pop('student_memory', None)
    classroom['pending_question'] = question if answer is not None and question else (
        classroom.get('pending_question') if answer is not None else None)
    definition = {'type': 'function', 'function': {
        'name': 'submit_assessment_result', 'description': '提交独立测评 Agent 的出题或判答结果。',
        'parameters': {'type': 'object', 'additionalProperties': False,
                       'properties': fields, 'required': list(fields)}}}
    return call(instruction, {'classroom': classroom, 'objective': objective,
                             'assessment_request': request, 'student_answer': answer}, definition)


def lecture_request(state, source):
    """Build a trusted handoff from saved lecture metadata, including legacy ones."""
    request = source.get('assessment_request') or {}
    node = next((n for n in (state.get('plan') or {}).get('nodes', []) if n.get('status') == 'current'), {})
    return {'protocol': 1, 'requested_by': 'lecturer', 'source_message_id': source['id'],
            'plan_id': source.get('plan_id', (state.get('plan') or {}).get('id')),
            'node_id': source.get('node_id', node.get('id')),
            'objective': request.get('objective') or source.get('objective') or node.get('title') or state.get('profile', {}).get('goal') or '检查本段讲解的理解',
            'covered': request.get('covered') or source['text'],
            'prerequisites': request.get('prerequisites') or '尚未确认，仅检查本段讲解所需的必要基础',
            'reason': request.get('reason') or '本小节讲解完成，请独立检查理解。',
            'lecture': source['text']}
