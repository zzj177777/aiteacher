"""Create sessions and apply classroom events within SQLite transactions."""

import hashlib
import json
import secrets
from copy import deepcopy
from uuid import uuid4

from fastapi import Header, HTTPException
from pydantic import BaseModel, Field

from . import chat_classroom, course_scope, courses, planner, school_learning, teacher_styles
from .lecturer import current_task
from .lesson import apply_event, new_state, public_state
from .session_jobs import arrange_classroom, enrich_lecture, enrich_message, run_chat
from .session_store import LOCK, connect, now, read_session, save_state
from .tutor import configured


class Event(BaseModel):
    expected_revision: int = Field(ge=0)
    idempotency_key: str = Field(min_length=8, max_length=100)
    type: str = Field(max_length=50)
    payload: dict = Field(default_factory=dict)


class CreateSession(BaseModel):
    mode: str = Field(default="classic", pattern="^(classic|planner|chat)$")
    course_id: str | None = Field(default=None, min_length=1, max_length=100)
    purpose: str = Field(default='lesson',pattern='^(lesson|course_planning)$')
    title: str = Field(default='', max_length=200)
    school_context: school_learning.SchoolSelection | None = None
    teacher_style: str = Field(default=teacher_styles.DEFAULT, max_length=40)


def token_value(authorization: str = Header(default="")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "课堂凭据缺失，请重新开始或恢复课堂。")
    return authorization[7:]


def envelope(state):
    return {"snapshot": chat_classroom.public(state) if state.get('mode') == 'chat' else public_state(state), "teaching_mode": "ai" if configured() else "local"}


def create_session(body: CreateSession, authorization: str, teacher_style_token: str):
    with LOCK, connect() as db:
        style_config = teacher_styles.resolve(db, body.teacher_style, teacher_style_token)
    sid, token = str(uuid4()), secrets.token_urlsafe(32)
    checked_course = None
    if body.school_context and (body.mode!='chat' or body.course_id):
        raise HTTPException(422,'学科自由小课仅支持独立聊天课堂，不能同时绑定长期课程。')
    if body.course_id:
        if body.mode!='chat':
            raise HTTPException(422,'课程管理仅支持聊天课堂。')
        with LOCK, connect() as db:
            lid=courses.library(db,token_value(authorization))
            checked_course=courses.course(db,body.course_id,lid)
        course_scope.check(checked_course,body.title,session_id=sid,kind='title')
    if body.purpose=='course_planning' and (body.mode!='chat' or body.school_context or body.course_id or not authorization):
        raise HTTPException(422,'课程规划对话需要连接学习空间，且不能同时作为已分配的小课。')
    state = chat_classroom.new_state(body.school_context.context() if body.school_context else None) if body.mode == 'chat' else new_state()
    if body.mode == 'chat':
        teacher_styles.apply(state, body.teacher_style, style_config)
        if body.purpose=='course_planning':
            state['purpose']='course_planning'
            state['messages'][0]['text']='告诉我想学什么，以及想快速了解、系统理解，还是学会应用。我会直接为你创建课程和小课入口；已有课程也可以帮你找到。'
    if body.mode == "planner":
        state["messages"] = []
        planner.initialize(state,onboarding=True)
    with LOCK, connect() as db:
        lid = None
        if authorization or body.course_id:
            if body.mode != 'chat':
                raise HTTPException(422, '课程管理仅支持聊天课堂。')
            lid = courses.library(db, token_value(authorization))
            if body.course_id:
                current_course=courses.course(db, body.course_id, lid)
                if course_scope.signature(current_course)!=course_scope.signature(checked_course):
                    raise HTTPException(409,'课程信息已更新，请重新提交。')
        db.execute("INSERT INTO sessions VALUES(?,?,?,?)", (sid, hashlib.sha256(token.encode()).hexdigest(), json.dumps(state, ensure_ascii=False), now()))
        if lid:
            title=(state['school_context']['stage_label']+state['school_context']['subject_label']+' · 自由小课') if state.get('school_context') else body.title.strip()
            courses.attach(db, sid, lid, body.course_id, title)
            state['course'] = courses.session_course(db, sid)
            if courses.registered_session(db,sid):
                token = token_value(authorization)
    return {"session_id": sid, "token": token, **envelope(state)}


def apply_session_event(sid: str, body: Event, token: str, teacher_style_token: str, schedule_task):
    if len(json.dumps(body.payload, ensure_ascii=False)) > 15000:
        raise HTTPException(413, "提交内容过长。")
    checked_signature = None
    if body.type in ('chat_intake','chat_message','chat_choose_topic'):
        with LOCK, connect() as db:
            inspected=read_session(db,sid,token)
            previous=db.execute('SELECT response FROM events WHERE session_id=? AND event_key=?',(sid,body.idempotency_key)).fetchone()
            if previous:
                return {**envelope(inspected),'result':json.loads(previous['response']),'duplicate':True}
            if body.expected_revision!=inspected['revision']:
                raise HTTPException(409,'课堂已更新，已为你重新加载，请再次提交。')
            checked_signature=course_scope.signature(school_learning.scope(inspected))
        if school_learning.scope(inspected):
            if body.type=='chat_intake':
                try: topic=chat_classroom.validate_intake(body.payload)['topic']
                except ValueError as exc: raise HTTPException(422,str(exc)) from None
            elif body.type=='chat_choose_topic':
                topic=next((c['title'] for c in inspected.get('topic_choices',[]) if c['id']==body.payload.get('choice_id')),'')
            else:topic=body.payload.get('text')
            if inspected.get('school_context') and school_learning.wants_suggestions(topic) and not inspected.get('plan'):
                topic=''
            if isinstance(topic,str) and 0<len(topic)<=4000:
                course_scope.check(school_learning.scope(inspected),topic,session_id=sid,
                    context=course_scope.message_context(inspected),kind='topic' if body.type=='chat_intake' else 'message')
    with LOCK, connect() as db:
        state = read_session(db, sid, token)
        previous = db.execute("SELECT response FROM events WHERE session_id=? AND event_key=?", (sid, body.idempotency_key)).fetchone()
        if previous:
            # Return latest snapshot, not an old revision that would roll the UI back.
            return {**envelope(state), "result": json.loads(previous["response"]), "duplicate": True}
        if body.expected_revision != state["revision"]:
            raise HTTPException(409, "课堂已更新，已为你重新加载，请再次提交。")
        if body.type in ('chat_intake','chat_message','chat_choose_topic') and course_scope.signature(school_learning.scope(state))!=checked_signature:
            raise HTTPException(409,'小课所属课程已更新，请重新提交。')
        count = db.execute("SELECT COUNT(*) FROM events WHERE session_id=?", (sid,)).fetchone()[0]
        if count >= 500:
            raise HTTPException(422, "本次课堂操作较多，请开始新的学习会话。")
        if body.type in ('study_lesson','study_variant','study_transfer') and state.get('study_target'):
            from .quality import require_available
            require_available(db,state['study_target'])
            if body.type=='study_lesson':
                from .content_library import bind_default
                bind_default(db,state['study_target'],state.setdefault('study_brief',{}))
        style_config = teacher_styles.resolve(db, body.payload.get('style_id'), teacher_style_token) if state.get('mode') == 'chat' and body.type == 'chat_teacher_style' else None
        try:
            result = chat_classroom.event(state, body.type, body.payload, style_config=style_config) if state.get('mode') == 'chat' else apply_event(state, body.type, body.payload)
        except (ValueError, TypeError, KeyError, IndexError) as exc:
            raise HTTPException(422, str(exc) if isinstance(exc, ValueError) else "提交格式无效，请检查输入。")
        state["revision"] += 1
        if state.get('mode') == 'chat':
            job=state.get('job')
            schedule=bool(job and job['status']=='pending' and not job['scheduled'])
            if schedule: job['scheduled']=True
            save_state(db, sid, state)
            db.execute('INSERT INTO events VALUES(?,?,?,?,?,?)',(sid,body.idempotency_key,body.type,json.dumps(body.payload,ensure_ascii=False),json.dumps(result),now()))
            if schedule: schedule_task(run_chat,sid,job['id'],deepcopy(state))
            return {**envelope(state),'result':result}
        task = current_task(state)
        lecture_job = bool(task and task["status"] == "pending" and not task.get("scheduled"))
        if lecture_job:
            task["scheduled"] = True
        planning=state.get("planner",{}).get("job")
        planner_job=bool(state["phase"]=="planning" and planning and planning["status"]=="pending" and not planning["scheduled"])
        if planner_job: planning["scheduled"]=True
        save_state(db, sid, state)
        db.execute("INSERT INTO events VALUES(?,?,?,?,?,?)", (sid, body.idempotency_key, body.type, json.dumps(body.payload, ensure_ascii=False), json.dumps(result, ensure_ascii=False), now()))
        if result.get("remote"):
            schedule_task(enrich_message, sid, state["revision"], result["message_id"], result["question"], state)
        if lecture_job:
            schedule_task(enrich_lecture, sid, state["revision"], task["id"], state)
        if planner_job:
            schedule_task(arrange_classroom,sid,planning["id"],deepcopy(state))
        return {**envelope(state), "result": {k: v for k, v in result.items() if k != "question"}}
