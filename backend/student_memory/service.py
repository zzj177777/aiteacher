"""Authenticated controls and a single durable, low-priority reflection queue."""
from datetime import timedelta
import logging
from threading import Event, Thread
from typing import Literal

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .. import courses, tutor, usage
from . import classroom, reflection
from .engine import Engine, now

logger = logging.getLogger(__name__)


class Operation(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)
    action: Literal['configure','refresh','delete','correct','clear']
    id: str | None = Field(default=None,max_length=60)
    text: str | None = Field(default=None,max_length=180)
    enabled: bool | None = None


def view(engine):
    s = engine.status()
    keys = ('id','kind','subject','topic','text','action','confidence','source','updated_at','evidence')
    return dict(enabled=bool(s['enabled']),configured=tutor.configured(),
        processing=bool(tutor.configured() and (s['lease'] or (s['due'] and s['due'] <= (now()+timedelta(seconds=10)).isoformat()))),
        pending=engine.pending(),notice=s['notice'],
        items=[{k:c[k] for k in keys} for c in sorted(engine.cards(),key=lambda c:c['updated_at'],reverse=True)])


def process_one(connect, lock):
    with lock, connect() as db:
        row = db.execute("""SELECT owner FROM learner_memory WHERE enabled=1
            AND lease IS NULL AND due<=? ORDER BY due LIMIT 1""",(now().isoformat(),)).fetchone()
        if not row:
            return False
        owner = row[0]
        batch = Engine(db,owner).claim()
    if not batch:
        return False
    try:
        with usage.scope(agent='student_memory', library_id=owner):
            notes = reflection.reflect(tutor.call_tool,batch)
    except Exception:
        logger.warning('student_memory_reflection_failed')
        notes = None
    with lock, connect() as db:
        Engine(db,owner).finish(batch,notes)
    return True


def register(app, connect, lock, token_value):
    from . import live
    live.register(app, connect, lock, token_value)
    stopping = Event()
    worker = None

    def process():
        while not stopping.is_set():
            try:
                if tutor.configured() and process_one(connect,lock):
                    continue
            except Exception:
                logger.warning('student_memory_worker_error')
            stopping.wait(2)

    @app.on_event('startup')
    def start():
        nonlocal worker
        if worker and worker.is_alive():
            return
        with lock, connect() as db:
            db.execute("""UPDATE learner_memory SET lease=NULL,due=NULL,
                notice='上次整理因服务重启中断，可重新整理。' WHERE lease IS NOT NULL""")
        if tutor.configured():
            stopping.clear()
            worker = Thread(target=process,name='learner-reflection',daemon=True)
            worker.start()

    @app.on_event('shutdown')
    def stop():
        stopping.set()
        if worker:
            worker.join(timeout=1)

    @app.get('/api/learning-library/memory')
    def get(token=Depends(token_value)):
        with lock, connect() as db:
            return view(Engine(db,courses.library(db,token)))

    @app.post('/api/learning-library/memory')
    def update(body:Operation, token=Depends(token_value)):
        with lock, connect() as db:
            engine = Engine(db,courses.library(db,token))
            enabled = bool(engine.status()['enabled'])
            if body.action=='refresh':
                if not enabled:
                    raise HTTPException(409,'请先开启学习记忆。')
                classroom.import_recent(engine)
                if tutor.configured():
                    if not engine.pending():
                        engine.change(notice='暂无新的待整理片段。')
                    engine.schedule(manual=True)
                else:
                    engine.change(notice='当前只整理测评表现，连接模型后可以进一步提炼。')
            elif body.action=='clear':
                engine.configure(enabled,clear=True)
            elif body.action=='configure':
                if body.enabled is None:
                    raise HTTPException(422,'请选择是否启用学习记忆。')
                engine.configure(body.enabled)
            else:
                if not body.id or (body.action=='correct' and not body.text):
                    raise HTTPException(422,'请指定记忆和有效的更正内容。')
                try:
                    engine.edit(body.id, body.text if body.action=='correct' else None)
                except KeyError:
                    raise HTTPException(404,'这条记忆已不存在。') from None
                except ValueError as exc:
                    raise HTTPException(422,str(exc)) from None
            return view(engine)
