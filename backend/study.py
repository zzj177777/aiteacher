"""Turn opted-in exam items, scheduled reviews and graph nodes into real classrooms."""
import hashlib
import json
import secrets
from typing import Literal
from uuid import uuid4

from fastapi import BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict

from . import chat_classroom as chat, courses, evidence, knowledge_graph as kg, learning_profile, practice
from .exam_analysis import Question


class Goal(BaseModel):
    model_config = ConfigDict(extra='forbid')
    graph_id: str | None = Field(None, max_length=80)
    point_id: str | None = Field(None, max_length=80)
    mode: Literal['lesson','diagnostic','review','transfer','exam','exam_lesson'] = 'diagnostic'
    evidence_id: str | None = Field(None, max_length=120)
    question: Question | None = None
    asset_id: str | None = Field(None,max_length=180)
    asset_version: int | None = None
    paper_id: str | None = None
    item_id: str | None = None
    item_revision: int | None = None
    self_report: Literal['wrong','guess','unknown','known'] | None = None


class Start(BaseModel):
    key: str = Field(min_length=8, max_length=90)
    goals: list[Goal] = Field(min_length=1, max_length=50)


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS study_requests(
        library_id TEXT, request_key TEXT, digest TEXT, result TEXT,
        PRIMARY KEY(library_id, request_key));
    CREATE TABLE IF NOT EXISTS study_tasks(
        session_id TEXT PRIMARY KEY, library_id TEXT NOT NULL, title TEXT, mode TEXT, created_at TEXT);
    CREATE INDEX IF NOT EXISTS study_library ON study_tasks(library_id);
    """)


def target(goal, profile):
    brief = {'mode':goal.mode}
    if goal.mode == 'exam':
        q = goal.question
        if not q or not q.teaching_support or not q.answer or q.missing_information or not goal.self_report:
            raise ValueError('请核对题目信息并标记作答情况。')
        lesson = q.teaching_support
        objective = q.main_skill or lesson.planning.objective
        if not objective.strip():
            raise ValueError('缺少可用的学习目标。')
        brief.update(self_report=goal.self_report, planning=lesson.planning.model_dump(),
                     lesson=lesson.lesson.model_dump(), assessment=lesson.assessment.model_dump(),
                     source=dict(number=q.number,stem=q.stem,choices=[c.model_dump() for c in q.choices],figure=q.figure))
        topic = kg.evidence_topic({},objective,lesson.planning.objective)
    elif goal.evidence_id:
        match = next((t for t in profile if t['recent_evidence'][0]['id']==goal.evidence_id), None)
        if not match:
            raise ValueError('学习记录已更新，请刷新后再试。')
        topic = match['recent_evidence'][0]['topic']
        brief.update(review_of=goal.evidence_id,last_result=match['status_label'], diagnosis=match['recent_evidence'][0].get('diagnosis'),
                     previous_questions=[r.get('question','')[:500] for r in match['recent_evidence']])
    else:
        graph = kg.load(goal.graph_id)
        if not graph or goal.point_id not in graph['points']:
            raise ValueError('请选择有效的知识点。')
        title = graph['points'][goal.point_id]['title']
        topic = dict(graph_id=graph['id'],point_id=goal.point_id,point_title=title,objective=title,subject=graph['title'])
    return topic, brief


def prepare(db, lid, goal, profile):
    queue=None
    if goal.mode=='exam_lesson' and not (goal.paper_id and goal.item_id and goal.item_revision):
        raise ValueError('请从已分析的题目进入讲题小课。')
    if goal.mode in ('exam','exam_lesson') and goal.item_id:
        from . import exam_learning
        topic,brief,queue=exam_learning.plan(db,lid,goal,profile)
    else:
        topic, brief = target(goal,profile)
    if goal.mode=='lesson' and not goal.asset_id:
        from .content_library import bind_default
        bind_default(db,topic,brief)
    title = topic.get('point_title') or topic.get('objective') or '专项练习'
    if goal.asset_id is not None or goal.asset_version is not None:
        if goal.mode!='lesson' or goal.evidence_id:
            raise ValueError('讲义只能通过知识点小课打开。')
        from .content_library import resolve
        brief['resource']=resolve(db,goal.asset_id,goal.asset_version,topic)
        title=brief['resource']['title']
    state = chat.new_state()
    state.update(study_target=topic, study_brief=brief)
    state['profile']['goal'] = title
    state['plan'] = dict(goal=title,steps=[title],id=str(uuid4()))
    chat.ensure_outline(state)
    state['plan']['nodes'][0]['topic'] = topic
    state['messages'][0]['text'] = '本节聚焦「'+title+'」。先独立尝试，再决定需要补哪一步。'
    if brief.get('diagnosis'):
        d=brief['diagnosis']
        state['messages'][0]['text'] += ' 先想一想：'+d['diagnostic_question']
    if goal.mode=='exam_lesson':
        from . import exam_lesson
        title=exam_lesson.initialize(state)
    elif queue:
        state['exam_route']=dict(target=topic,queue=queue,total=len(queue))
        state['messages'][0]['text']='第 '+brief['source']['number']+' 题 · '+topic['objective']+'。自评不计分，先检查解题步骤。'
        exam_learning.ask(state)
    elif goal.mode == 'exam':
        state['messages'][0]['text'] += ' 试卷自评只用于安排诊断。点击「AI 出一道诊断题」开始。'
    elif topic.get('point_id'):
        from .quality import require_available
        require_available(db,topic)
        if goal.mode=='lesson' or (brief.get('diagnosis') or {}).get('next_action')=='reteach':
            practice.teach(state)
        else:
            previous = db.execute("""SELECT json_extract(a.record,'$.question') FROM learning_attempts a
                JOIN course_sessions cs ON cs.session_id=a.session_id WHERE cs.library_id=?
                AND json_extract(a.record,'$.topic.point_id')=?""", (lid, topic['point_id']))
            practice.ask(state, goal.mode in ('transfer','review'), [evidence.fingerprint(r[0]) for r in previous])
    else:
        state['messages'][0]['text'] += ' 点击「AI 出一道诊断题」开始。'
    sid = str(uuid4())
    timestamp = courses.now()
    db.execute('INSERT INTO sessions VALUES(?,?,?,?)',
               (sid,secrets.token_hex(32),json.dumps(state,ensure_ascii=False),timestamp))
    courses.attach(db,sid,lid,None,title)
    if resource:=brief.get('resource'):
        db.execute('INSERT INTO asset_uses VALUES(?,?,?,?,?)',(sid,resource['id'],resource['version'],lid,timestamp))
    db.execute('INSERT INTO study_tasks VALUES(?,?,?,?,?)',(sid,lid,title,goal.mode,timestamp))
    return {'session_id':sid, 'title':title}


def start(db, lid, body, background=None):
    if len(body.goals)>1 and any(g.mode=='exam_lesson' for g in body.goals):
        raise HTTPException(422,'每次讲题请选择一道原题。')
    content = body.model_dump_json()
    if len(content)>120000:
        raise HTTPException(413,'题目内容过多，请分批安排。')
    digest = hashlib.sha256(content.encode()).hexdigest()
    prior = db.execute('SELECT * FROM study_requests WHERE library_id=? AND request_key=?',(lid,body.key)).fetchone()
    if prior:
        if prior['digest'] != digest:
            raise HTTPException(409,'同一个请求标识不能用于不同任务。')
        return json.loads(prior['result'])
    profile = learning_profile.for_library(db,lid)['topics'] if any(g.evidence_id or g.item_id for g in body.goals) else []
    try:
        tasks = [prepare(db,lid,g,profile) for g in body.goals if g.mode=='exam_lesson' or g.self_report!='known']
    except ValueError as exc:
        raise HTTPException(422,str(exc)) from None
    if not tasks:
        raise HTTPException(422,'没有需要诊断的题目。')
    if background is not None and body.goals[0].mode=='exam_lesson':
        from . import exam_lesson
        exam_lesson.schedule(db,tasks[0]['session_id'],background)
    db.execute('INSERT INTO study_requests VALUES(?,?,?,?)',(lid,body.key,digest,json.dumps(tasks)))
    return tasks


def register(app,connect,lock,token_value):
    with lock,connect() as db:
        initialize(db)

    @app.post('/api/learning-library/study')
    def create(body:Start, background:BackgroundTasks, token=Depends(token_value)):
        with lock,connect() as db:
            return start(db,courses.library(db,token),body,background)

    @app.get('/api/learning-library/today')
    def today(token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            profile=learning_profile.for_library(db,lid)
            pending=db.execute("""SELECT t.*,json_extract(s.state,'$.study_brief.review_of') AS review_of FROM study_tasks t JOIN sessions s ON s.id=t.session_id
                WHERE t.library_id=? AND (NOT EXISTS(SELECT 1 FROM learning_attempts a WHERE a.session_id=t.session_id)
                OR (t.mode='exam_lesson' AND json_extract(s.state,'$.exam_lesson.stage')='practice'))
                AND json_extract(s.state,'$.completed')=0 ORDER BY t.created_at DESC LIMIT 50""",(lid,))
            pending = [dict(row) for row in pending]
            in_progress = {item['review_of'] for item in pending}
            return {'pending':pending,
                    'reviews':sorted([t for t in profile['topics'] if t['due'] and t['recent_evidence'][0]['id'] not in in_progress], key=lambda t:t['next_review_at'] or ''),
                    'metrics':profile['metrics']}


def register_diagnosis(app,connect,lock,token_value):
    from . import diagnosis, usage
    from .errors import TeachingError

    @app.post('/api/learning-library/diagnose/{item_id}')
    def analyze(item_id:str,token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            topic=next((t for t in learning_profile.for_library(db,lid)['topics']
                        if t['recent_evidence'][0]['id']==item_id),None)
            if not topic or not topic['recent_evidence'][0].get('diagnosis'):
                raise HTTPException(409,'此记录已更新，或无需错因诊断。')
            current,*history=topic['recent_evidence']
            if current['diagnosis'].get('source')=='ai':
                return current['diagnosis']
            graph=kg.load(topic['graph_id'])
            pre={}
            if graph and topic['point_id'] in graph['points']:
                pre={k:graph['points'][k]['title'] for k in graph['points'][topic['point_id']]['requires']}
        try:
            with usage.scope(session_id=current['session_id'],agent='diagnosis'):
                result=diagnosis.analyze(current,history,pre)
        except TeachingError as exc:
            raise HTTPException(502,exc.message) from None
        with lock,connect() as db:
            lid=courses.library(db,token)
            db.execute('''UPDATE learning_attempts SET record=json_set(record,'$.analysis',json(?))
                WHERE item_id=? AND session_id=? AND session_id IN
                (SELECT session_id FROM course_sessions WHERE library_id=?)''',
                (json.dumps(result,ensure_ascii=False),item_id,current['session_id'],lid))
        return result
