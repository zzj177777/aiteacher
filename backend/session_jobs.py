"""Execute classroom generation and recover interrupted jobs on startup."""

import json
import logging
from copy import deepcopy
from uuid import uuid4

from . import chat_classroom, curriculum, model_debug, plain_language, planner, planner_course_tools, usage, learning_profile
from .student_memory import classroom as memory
from .errors import TeachingError, diagnostic, failure_text
from .lecturer import current_task, remote_lecture
from .lesson import message
from .session_store import LOCK, connect, load_state, now, save_state
from .teaching_session import context_key, question_answered, settle_generation, upgrade_legacy
from .tutor import configured, remote_answer


def enrich_message(sid, revision, message_id, question, context):
    try:
        with usage.scope(session_id=sid,agent="tutor"):
            text, status = remote_answer(question, context), "ai"
    except Exception:
        text, status = None, "fallback"
    with LOCK, connect() as db:
        state = load_state(db, sid)
        if state is None:
            return
        for item in state["messages"]:
            if item["id"] == message_id:
                # Old tasks cannot introduce new advice after the student moves on.
                fresh = context_key(state) == context_key(context)
                if fresh and text:
                    item["text"] = text
                    item["status"] = status
                else:
                    item["status"] = "fallback" if status == "fallback" else "local"
                break
        captured_task = current_task(context)
        if captured_task:
            task = next((t for t in state.get("teaching_tasks", []) if t["id"] == captured_task["id"]), None)
            question_answered(task, message_id, stale=context_key(state) != context_key(context))
        save_state(db, sid, state)


def enrich_lecture(sid, revision, task_id, context):
    task = current_task(context)
    generation_id = task.get("session", {}).get("generation_id") if task else None
    try:
        with usage.scope(session_id=sid,agent="lecturer"):
            text, status = remote_lecture(task, context), "ai"
    except Exception:
        text, status = None, "fallback"
    with LOCK, connect() as db:
        state = load_state(db, sid)
        if state is None:
            return
        task = current_task(state)
        if not task or task["id"] != task_id or state["phase"] != "lecture" or task.get("session", {}).get("generation_id") != generation_id:
            return
        for item in state["messages"]:
            if item["id"] == task["message_id"]:
                if text:
                    item["text"], item["status"] = text, "ai"
                else:
                    item["status"] = "fallback" if status == "fallback" else "local"
                break
        settle_generation(task, "ai" if text else "local")
        message(state, "本段讲授已就绪，请完成页面上的理解检查，再决定继续或补讲。", agent="scheduler", kind="announcement", task_id=task_id)
        save_state(db, sid, state)


def arrange_classroom(sid, job_id, context):
    source, failure = "ai", None
    try:
        with usage.scope(session_id=sid,job_id=job_id,agent="planner"):
            decision = planner.remote_decision(context) if configured() else planner.fallback_decision(context)
        if not configured(): source="fallback"
    except Exception as exc:
        decision=planner.fallback_decision(context)
        source,failure="fallback","invalid_tool" if isinstance(exc,ValueError) else "provider_unavailable"
    lecture_context=None
    with LOCK, connect() as db:
        state = load_state(db, sid)
        if state is None:
            return
        p=state.get("planner",{})
        if state["phase"]!="planning" or (p.get("job") or {}).get("id")!=job_id or p["job"]["status"]!="pending": return
        candidate=deepcopy(state)
        try:
            record=planner.execute(candidate,decision,source)
        except Exception:
            candidate=deepcopy(state)
            source,failure="fallback","tool_rejected"
            try: record=planner.execute(candidate,planner.fallback_decision(candidate),source)
            except Exception:
                candidate=deepcopy(state)
                record=planner.execute(candidate,{"tool":"ask_student","arguments":{"message":"这次安排未能执行。请告诉我希望继续原课堂、补充目标，还是调整计划。","reason":"保留当前进度，请求澄清后再安排。","options":["继续原课堂","调整学习目标"]}},"fallback")
        if failure: record["fallback_reason"]=failure
        candidate["revision"]+=1
        task=current_task(candidate)
        if task and task["status"]=="pending" and not task.get("scheduled"):
            task["scheduled"]=True
            lecture_context=deepcopy(candidate)
        save_state(db, sid, candidate)
        db.execute("INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?)",(sid,"planner:"+job_id,"planner_tool_result",json.dumps(record,ensure_ascii=False),json.dumps({"phase":candidate["phase"],"tool":record["tool"]}),now()))
    if lecture_context:
        enrich_lecture(sid,lecture_context["revision"],task["id"],lecture_context)


def run_chat(sid, job_id, context):
    candidate=deepcopy(context)
    committed = context

    def checkpoint(current):
        nonlocal committed
        snapshot = deepcopy({k:v for k,v in current.items() if not k.startswith('_')})
        with LOCK, connect() as db:
            latest = load_state(db, sid) or {}
            active = latest.get('job') or {}
            if latest.get('completed') or active.get('id') != job_id or active.get('status') != 'pending':
                raise ValueError('任务已过期')
            snapshot['revision'] = latest['revision'] + 1
            save_state(db, sid, snapshot)
        committed = snapshot
    try:
        with LOCK, connect() as db:
            planner_course_tools.attach_context(db,sid,candidate)
            candidate['_learning_profile']=learning_profile.learner_context(db, sid)
            candidate['_student_memory']=memory.for_session(db, sid)
        if not configured(): raise TeachingError('configuration','model_unavailable','模型连接配置不完整。')
        with usage.scope(session_id=sid,job_id=job_id,agent='planner'),model_debug.scope(session_id=sid,job_id=job_id):
            chat_classroom.run(candidate, checkpoint=checkpoint)
    except Exception as exc:
        failure=diagnostic(exc, getattr(exc,'agent',candidate['job'].get('stage_agent','planner')), str(uuid4()))
        failure['at']=now()
        logging.getLogger(__name__).error('chat_failure %s',json.dumps(failure,ensure_ascii=False))
        # Resume from the last committed grade or validated planner decision.
        candidate=deepcopy(committed)
        candidate['job']['status']='failed'
        candidate['job']['error']=failure
        for m in candidate['messages']:
            if m['id']==candidate['job']['message_id']:
                m.update(status='failed',error=failure,text=failure_text(failure))
    with LOCK, connect() as db:
        latest = load_state(db, sid)
        if latest is None:
            return
        job=latest.get('job') or {}
        if latest.get('completed') or job.get('id')!=job_id or job.get('status')!='pending': return
        effect=candidate.pop('_course_effect',None)
        candidate.pop('_course_access',None)
        candidate.pop('_learning_profile',None)
        candidate.pop('_student_memory',None)
        if effect:
            db.execute('SAVEPOINT planner_course_effect')
            try:
                outcome=planner_course_tools.commit(db,sid,job_id,effect)
                planner_course_tools.finalize(candidate,outcome)
                db.execute('RELEASE SAVEPOINT planner_course_effect')
            except Exception as exc:
                db.execute('ROLLBACK TO SAVEPOINT planner_course_effect');db.execute('RELEASE SAVEPOINT planner_course_effect')
                candidate=deepcopy(committed)
                detail=diagnostic(exc,'planner',str(uuid4()));detail['at']=now()
                candidate['job'].update(status='failed',error=detail)
                for m in candidate['messages']:
                    if m['id']==candidate['job']['message_id']:m.update(status='failed',error=detail,text=failure_text(detail))
        candidate['revision']=latest['revision']+1
        save_state(db, sid, candidate)
        db.execute('INSERT OR IGNORE INTO events VALUES(?,?,?,?,?,?)',(sid,'chat:'+job_id,'chat_agent_result','{}',json.dumps({'status':candidate['job']['status'],'error':candidate['job'].get('error')},ensure_ascii=False),now()))
    # Commit the main classroom before starting the optional side explanation.
    if candidate['job']['status']=='completed':
        original_ids={m['id'] for m in context['messages']}
        source=next((m for m in reversed(candidate['messages']) if m['id'] not in original_ids and m['agent']=='lecturer' and m.get('status')=='ai' and m.get('kind')!='handoff'),None)
        if source:
            try:
                record,requested=plain_language.enqueue(sid,source,job_id)
                if requested:run_plain_language(sid,record['id'],plain_language.context(candidate,source),job_id)
            except Exception:
                logging.getLogger(__name__).error('plain_language_schedule_failed session_id=%s',sid)


def run_plain_language(sid,record_id,data,job_id=None):
    try:
        with usage.scope(session_id=sid,job_id=job_id or record_id,agent='plain_language'):
            plain_language.run(sid,record_id,data)
    except Exception:
        logging.getLogger(__name__).error('plain_language_storage_failed record_id=%s',record_id)


def recover_interrupted_generations():
    # Background work cannot survive a process restart. Keep the saved local
    # lecture usable rather than leaving the student waiting indefinitely.
    with LOCK, connect() as db:curriculum.recover(db)
    try:plain_language.recover()
    except Exception:logging.getLogger(__name__).error('plain_language_recovery_failed')
    with LOCK, connect() as db:
        for row in db.execute("SELECT id,state FROM sessions").fetchall():
            state = json.loads(row["state"])
            if state.get('mode') == 'chat':
                if chat_classroom.recover(state):
                    state['revision']+=1
                    save_state(db, row['id'], state)
                continue
            changed = upgrade_legacy(state)
            for item in state.get("messages", []):
                if item.get("status") == "pending":
                    item["status"] = "fallback"
                    changed = True
            for saved_task in state.get("teaching_tasks", []):
                for q in saved_task.get("session", {}).get("open_questions", []):
                    if q["status"] == "awaiting_answer":
                        q["status"] = "needs_followup"
                        changed = True
            task = current_task(state)
            if task and task["status"] == "pending":
                settle_generation(task, "local")
                message(state, "服务已恢复，保留当前段规则讲稿与理解检查，请从原位置继续。", agent="scheduler", kind="announcement", task_id=task["id"])
                changed = True
            p=state.get("planner")
            if p and p.get("job") and p["job"]["status"]=="pending":
                p["job"]["status"]="interrupted"
                p["status"]="awaiting_student"
                p["question"]={"text":"服务已恢复，当前计划与学习记录仍在。请重新发送需求或选择继续。","options":["继续原课堂","重新安排学习"]}
                changed=True
            if changed:
                save_state(db, row["id"], state)
