"""Planner course tools: prepare outside locks, commit with the classroom turn.

No credentials or caller-provided library IDs enter a model prompt. Ownership is
derived from the authenticated source session again at commit time.
"""
import json
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from .errors import TeachingError


class CourseSpec(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    title: str = Field(min_length=1, max_length=80)
    description: str = Field(max_length=400)
    goal: str = Field(min_length=1, max_length=500)
    learning_depth: Literal['overview', 'systematic', 'application']
    target_outcomes: list[Annotated[str, Field(min_length=1, max_length=100)]] = Field(min_length=1, max_length=6)
    background: str = Field(max_length=500)
    scope: str = Field(min_length=1, max_length=500)
    lesson_minutes: int = Field(ge=10, le=60)
    section_limit: int = Field(ge=1, le=24)


class RevisionSpec(CourseSpec):
    course_id: str = Field(min_length=1, max_length=100)
    expected_revision: int = Field(ge=0)


class QuerySpec(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    query: str = Field(max_length=200)


class OpenSpec(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    course_id: str = Field(min_length=1, max_length=100)


SPECS = {'list_learning_courses': QuerySpec, 'create_learning_course': CourseSpec,
         'revise_learning_course': RevisionSpec, 'open_learning_course': OpenSpec}
DESCRIPTIONS = {
    'list_learning_courses': '查询当前学生已拥有的课程；query为空列出课程，不创建或修改。',
    'create_learning_course': '实际创建一门课程及有序小课卡片。先明确学习目标与深度；不直接讲课。',
    'revise_learning_course': '调整一门尚未开始学习的课程路线；必须使用查询所得ID和版本，已开课路线不能覆盖。',
    'open_learning_course': '返回已有课程及小课的真实入口，不重复创建课程。'}

INSTRUCTION = (
    '你拥有课程工具，必须通过真实工具完成创建、查询、调整或返回入口，不能只口头声称已创建。'
    '用户想系统学习、深入理解、学会应用，或明确要求创建课程时，优先使用课程工具，而非只返回一节课的大纲。'
    '先确定目标深度：overview快速了解、systematic系统理解、application学会应用。深度或用途不清时用arrange_learning(action=ask)只问一个易回答的问题；'
    '用户已明确“系统学习/深入理解/只想了解/实际应用”就直接采用，不反复确认、不要要求填表。基础未知写尚未确认，留给课堂诊断。'
    '目标明确后调用create_learning_course，scope限定本轮覆盖范围，target_outcomes写可检查的学习结果；不要承诺无边界的完整掌握。'
    '没指定时每节25分钟，最多12节；数量是上限，简单需求可以仅1节，不机械凑数，细节由课程规划器按前置关系拆分。'
    'course_workspace来自服务端，里面是当前学生有权访问的真实课程。优先检查是否已有同主题课程；继续已有课用open_learning_course，查找更多用list_learning_courses。'
    '明确要求改计划才用revise_learning_course；只允许修改未开始路线，不能覆盖任何已开课小节。不要用陌生ID或编造入口。'
    '学生只想问一个问题或上当前小课时仍使用arrange_learning，不把每次提问都变成新课程。'
    '本轮只调用一个工具；创建成功提示与卡片由后端按实际执行结果生成。')


def reject(code, message):
    raise TeachingError('workflow', code, message)


def owner(db, sid):
    row = db.execute('SELECT library_id FROM course_sessions WHERE session_id=?', (sid,)).fetchone()
    return row['library_id'] if row else None


def records(db, lid):
    result = []
    for row in db.execute('SELECT * FROM courses WHERE library_id=? ORDER BY updated_at DESC,id', (lid,)):
        plan_row = db.execute('SELECT * FROM course_curricula WHERE course_id=?', (row['id'],)).fetchone()
        inputs = json.loads(plan_row['inputs']) if plan_row else {}
        sections = []
        for section in db.execute('SELECT * FROM curriculum_sections WHERE course_id=? ORDER BY position', (row['id'],)):
            value = json.loads(section['content'])
            sections.append({**value, 'started': section['session_id'] is not None})
        result.append({'id': row['id'], 'title': row['title'], 'description': row['description'],
                       'revision': plan_row['revision'] if plan_row else 0,
                       'status': plan_row['status'] if plan_row else 'empty',
                       'goal': inputs.get('goal', ''), 'learning_depth': inputs.get('learning_depth'),
                       'sections': sections, 'started': any(s['started'] for s in sections)})
    return result


def attach_context(db, sid, state):
    # Assigned lessons and school-specific free lessons keep their original scope.
    if state.get('section') or state.get('school_context'): return
    lid = owner(db, sid)
    if lid: state['_course_access'] = {'library_id': lid, 'courses': records(db, lid)}


def workspace(state):
    access = state.get('_course_access')
    if not access: return None
    return {'courses': [{k: c[k] for k in ('id', 'title', 'description', 'revision', 'status', 'goal', 'learning_depth', 'started')}
                        for c in access['courses'][:30]], 'total': len(access['courses'])}


def definitions(state):
    if not state.get('_course_access'): return []
    return [{'type': 'function', 'function': {'name': name, 'description': DESCRIPTIONS[name],
                                             'parameters': spec.model_json_schema()}}
            for name, spec in SPECS.items()]


def validate(name, arguments):
    if name not in SPECS: reject('course_tool_unknown', '课程工具不存在。')
    try:
        result = SPECS[name].model_validate(arguments).model_dump()
    except ValidationError:
        reject('course_tool_arguments', '课程工具参数不完整或格式不正确，请重新安排。')
    for key, value in result.items():
        if isinstance(value, str):
            result[key] = value.strip()
            if key in ('title', 'goal', 'scope', 'course_id') and not result[key]:
                reject('course_tool_arguments', '课程名称、目标、范围或标识不能为空。')
    if 'target_outcomes' in result and any(not v.strip() for v in result['target_outcomes']):
        reject('course_tool_arguments', '课程学习结果不能为空。')
    return {'action': 'course_tool', 'tool': name, 'arguments': result}


def prepare(state, decision):
    """No database writes here; cancelled or failed turns must leave no courses."""
    from . import curriculum, usage
    access = state.get('_course_access')
    if not access: reject('course_tool_unavailable', '当前课堂未连接学习空间，无法管理课程。')
    checked = validate(decision['tool'], decision['arguments'])
    name, args = checked['tool'], checked['arguments']
    effect = {'tool': name, 'arguments': args, 'library_id': access['library_id']}
    existing = next((c for c in access['courses'] if c['id'] == args.get('course_id')), None)
    if name in ('revise_learning_course', 'open_learning_course') and not existing:
        reject('course_tool_forbidden', '课程不存在或不属于当前学习空间。')
    if name == 'list_learning_courses' or name == 'open_learning_course': return effect
    if name == 'create_learning_course':
        # Same-title courses are returned rather than silently duplicating them.
        match = next((c for c in access['courses'] if c['title'].casefold() == args['title'].casefold()), None)
        if match:
            if match['status'] == 'empty' and not match['sections']:
                # An existing empty folder can receive its first real plan.
                return prepare(state, {'tool': 'revise_learning_course', 'arguments': {
                    **args, 'course_id': match['id'], 'expected_revision': match['revision']}})
            return {**effect, 'tool': 'open_learning_course', 'arguments': {'course_id': match['id']}, 'reused': True}
    else:
        if existing['started']: reject('course_already_started', '已有小课开始学习，原路线会保留；请继续学习或新建补充课程。')
        if existing['revision'] != args['expected_revision'] or existing['status'] == 'planning':
            reject('course_revision_conflict', '课程路线已变化或正在规划，请重新查询。')
        effect['expected_title'] = existing['title']; effect['expected_description'] = existing['description']
    cid = args.get('course_id') or str(uuid4()); effect['course_id'] = cid
    inputs = {k: args[k] for k in ('goal', 'background', 'scope', 'learning_depth', 'target_outcomes', 'lesson_minutes', 'section_limit')}
    inputs['creation_source'] = 'planner_tool'
    with usage.scope(course_id=cid, agent='course_planner'):
        effect['plan'] = curriculum.generate({'id': cid, 'title': args['title'], 'description': args['description']}, inputs)
    effect['inputs'] = inputs
    return effect


def commit(db, sid, job_id, effect):
    """Called only after the source job is verified current, inside its transaction."""
    from . import curriculum, courses
    lid = owner(db, sid)
    if not lid or lid != effect['library_id']: reject('course_tool_forbidden', '课堂的学习空间归属已变化，未执行课程操作。')
    name, args = effect['tool'], effect['arguments']
    owned = records(db, lid)
    if name == 'list_learning_courses':
        query = args['query'].casefold()
        found = [c for c in owned if not query or query in (c['title'] + ' ' + c['goal']).casefold()]
        return {'operation': 'listed', 'courses': found[:30], 'total': len(found)}
    if name == 'open_learning_course':
        found = next((c for c in owned if c['id'] == args['course_id']), None)
        if not found: reject('course_tool_forbidden', '课程不存在或不属于当前学习空间。')
        return {'operation': 'reused' if effect.get('reused') else 'opened', 'courses': [found]}
    existing = next((c for c in owned if c['id'] == effect['course_id']), None)
    if name == 'create_learning_course':
        match = next((c for c in owned if c['title'].casefold() == args['title'].casefold()), None)
        if match: return {'operation': 'reused', 'courses': [match]}
    elif not existing or existing['revision'] != args['expected_revision'] or existing['started'] or existing['status'] == 'planning' or (existing['title'], existing['description']) != (effect['expected_title'], effect['expected_description']):
        reject('course_revision_conflict', '课程已更新或已有小课开始学习，本次调整未覆盖原路线。')
    # The prepared plan has passed curriculum validation with server-generated IDs.
    plan = effect['plan']; cid = effect['course_id']; timestamp = courses.now()
    if name == 'create_learning_course':
        db.execute('INSERT INTO courses VALUES(?,?,?,?,?,?)', (cid, lid, args['title'], args['description'], timestamp, timestamp))
        revision = 1
    else:
        db.execute('UPDATE courses SET title=?,description=?,updated_at=? WHERE id=? AND library_id=?',
                   (args['title'], args['description'], timestamp, cid, lid))
        db.execute('DELETE FROM curriculum_sections WHERE course_id=?', (cid,))
        revision = existing['revision'] + 1
    db.execute('INSERT INTO course_curricula VALUES(?,?,?,?,?,?,NULL,?) ON CONFLICT(course_id) DO UPDATE SET '
               'revision=excluded.revision,status=excluded.status,job_id=excluded.job_id,plan=excluded.plan,inputs=excluded.inputs,error=NULL,updated_at=excluded.updated_at',
               (cid, revision, 'ready', job_id, json.dumps(plan, ensure_ascii=False), json.dumps(effect['inputs'], ensure_ascii=False), timestamp))
    for section in plan['sections']:
        db.execute('INSERT INTO curriculum_sections VALUES(?,?,?,?,NULL)', (section['id'], cid, section['position'], json.dumps(section, ensure_ascii=False)))
    found = next(c for c in records(db, lid) if c['id'] == cid)
    return {'operation': 'created' if name == 'create_learning_course' else 'revised', 'courses': [found]}


def finalize(state, result):
    from . import chat_classroom as chat
    operation, items = result['operation'], result['courses']
    text = {'created': '课程已创建，小课入口已准备好。', 'revised': '课程路线已更新。',
            'reused': '已经有同名课程，已为你找到原课程，没有重复创建。', 'opened': '已找到这门课程，可以选择小课开始或继续。',
            'listed': f"找到 {result.get('total', len(items))} 门课程。"}[operation]
    if items and operation != 'listed': text += f"「{items[0]['title']}」共 {len(items[0]['sections'])} 节。"
    task=chat.handoff(state,'planner','course_planner','管理学习课程',text,{'next_suggestion':'通过已保存的课程卡片进入小课，按节规划教学节点。'})
    task.update(tool_operation=operation,course_ids=[item['id'] for item in items])
    chat.message(state, 'planner', text, status='local', kind='course_result', course_result=result)
    state['active_agent'] = 'planner'
