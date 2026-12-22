"""Session-authorized planner/lecturer wire traces, independent of classroom commits."""
import json
import logging
import os
import sqlite3
import time
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path
from uuid import uuid4

LIMIT=30
MAX_TEXT=700000
_scope=ContextVar('model_debug_scope',default={})
_call=ContextVar('model_debug_call',default=None)
_private={'student_memory','_student_memory','authorization','api_key','access_token','token','token_hash','rubric','private_rubric',
          'reasoning_content','reasoning','chain_of_thought'}


@contextmanager
def scope(**values):
    token=_scope.set({**_scope.get(),**values})
    try:yield
    finally:_scope.reset(token)


def path():
    root=Path(__file__).resolve().parents[1]
    classroom=Path(os.getenv('AITEACHER_DB',str(root/'data'/'classroom.sqlite3')))
    return Path(os.getenv('AITEACHER_MODEL_DEBUG_DB',str(classroom.parent/'model_debug.sqlite3')))


def connect():
    target=path();target.parent.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(target,timeout=10)
    db.execute('CREATE TABLE IF NOT EXISTS planner_traces(id TEXT PRIMARY KEY,session_id TEXT NOT NULL,started_at TEXT NOT NULL,record TEXT NOT NULL)')
    db.execute('CREATE INDEX IF NOT EXISTS planner_traces_session ON planner_traces(session_id,started_at)')
    db.execute('CREATE TABLE IF NOT EXISTS lecturer_traces(id TEXT PRIMARY KEY,session_id TEXT NOT NULL,started_at TEXT NOT NULL,record TEXT NOT NULL)')
    db.execute('CREATE INDEX IF NOT EXISTS lecturer_traces_session ON lecturer_traces(session_id,started_at)')
    return db


def safe(value):
    """Keep raw argument strings unless private fields require redaction."""
    if isinstance(value,dict):return {k:('[已隐藏]' if k.lower() in _private else safe(v)) for k,v in value.items()}
    if isinstance(value,list):return [safe(item) for item in value]
    if isinstance(value,str):
        secret=os.getenv('AI_API_KEY','')
        if len(secret)>=8:value=value.replace(secret,'[已隐藏密钥]')
        if value.lstrip().startswith(('{','[')):
            try:
                decoded=json.loads(value);clean=safe(decoded)
                if clean!=decoded:value=json.dumps(clean,ensure_ascii=False)
            except (ValueError,RecursionError):pass
        return value[:MAX_TEXT]+'\n[内容过长，已截断]' if len(value)>MAX_TEXT else value
    return value


def save(record):
    try:
        db=connect()
        try:
            with db:
                table='lecturer_traces' if record.get('agent')=='lecturer' else 'planner_traces'
                db.execute(f'INSERT INTO {table} VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record',
                           (record['id'],record['session_id'],record['at'],json.dumps(record,ensure_ascii=False)))
                db.execute(f'DELETE FROM {table} WHERE session_id=? AND id NOT IN (SELECT id FROM {table} WHERE session_id=? ORDER BY started_at DESC,id DESC LIMIT ?)',
                           (record['session_id'],record['session_id'],LIMIT))
        finally:db.close()
    except Exception:
        # Diagnostics must never break teaching or leak input/output into server logs.
        logging.getLogger(__name__).error('planner_debug_write_failed call_id=%s',record['id'])


def capture_request(body):
    record=_call.get()
    if record is None:return
    definitions=body.get('tools') or []
    if definitions:
        record['tool']=definitions[0].get('function',{}).get('name',record['tool'])
    record.update(request=safe(body),status='pending',sent_at=datetime.now(timezone.utc).isoformat())
    save(record)


def capture_response(body):
    record=_call.get()
    if record is None:return
    choices=body.get('choices',[]) if isinstance(body,dict) else []
    if isinstance(choices,list) and choices and isinstance(choices[0],dict):
        message=choices[0].get('message')
        calls=message.get('tool_calls',[]) if isinstance(message,dict) else []
        if isinstance(calls,list) and len(calls)==1 and isinstance(calls[0],dict):
            function=calls[0].get('function')
            selected=function.get('name') if isinstance(function,dict) else None
            if isinstance(selected,str):record['tool']=selected[:100]
    record.update(response=safe(body),received_at=datetime.now(timezone.utc).isoformat())
    save(record)


@contextmanager
def trace_call(agent, tool):
    context=_scope.get()
    if not context.get('session_id'):
        yield None
        return
    record=dict(id=str(uuid4()),session_id=context['session_id'],job_id=context.get('job_id'),
                agent=agent,tool=tool,at=datetime.now(timezone.utc).isoformat(),
                status='preparing',request=None,response=None,duration_ms=0,error=None)
    token=_call.set(record);started=time.monotonic();save(record)
    try:
        yield record
        record['status']='completed'
    except Exception as exc:
        record.update(status='failed',error={'code':getattr(exc,'code','internal_error'),
                      'stage':getattr(exc,'stage','workflow'),
                      'message':exc.message if hasattr(exc,'message') else '调用处理失败，查看课堂错误提示。'})
        raise
    finally:
        record['duration_ms']=round((time.monotonic()-started)*1000)
        _call.reset(token);save(record)


def planner_call(function):
    @wraps(function)
    def wrapped(*args,**kwargs):
        with trace_call('planner','arrange_learning'):
            return function(*args,**kwargs)
    return wrapped


def recent(session_id):
    db=connect()
    try:records=[json.loads(row[0]) for row in db.execute('SELECT record FROM planner_traces WHERE session_id=? ORDER BY started_at DESC,id DESC LIMIT ?',(session_id,LIMIT))]
    finally:db.close()
    return {'calls':records,'limit':LIMIT}


def lecturer_trace(session_id, trace_id):
    """Exact committed-message binding; never substitute the latest call."""
    if not trace_id:return {'call':None,'reason':'not_recorded'}
    db=connect()
    try:row=db.execute('SELECT record FROM lecturer_traces WHERE session_id=? AND id=?',(session_id,trace_id)).fetchone()
    finally:db.close()
    return {'call':safe(json.loads(row[0])) if row else None,'reason':None if row else 'not_retained'}
