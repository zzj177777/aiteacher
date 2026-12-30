"""A short-lived capability for the live teacher. No session/library access on port 8020."""
from collections import OrderedDict
from datetime import timedelta
import hashlib
import os
import re
import secrets
import time
from typing import Literal
from uuid import UUID

from fastapi import Depends, HTTPException
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, ConfigDict, Field

from .. import courses, tutor
from ..live_protocol import Strategy
from . import classroom
from .engine import Engine, FIELDS, digest, now, slot_for, summary
from .retrieval import clean, key, retrieve


class Call(BaseModel):
    model_config = ConfigDict(extra='forbid')
    action: Literal['recall','statement','attempt']
    goal: str = Field(min_length=1, max_length=100)
    lesson: UUID
    turn: UUID | None = None
    query: str = Field(default='', max_length=80)
    quote: str = Field(default='', max_length=400)
    problem: str = Field(default='', max_length=240)
    fingerprint: str = Field(default='', pattern='^([a-f0-9]{64})?$')
    verdict: Literal['correct','incorrect'] | None = None
    assisted: bool | None = None
    strategy: Strategy | None = None
    taught: str = Field(default='', max_length=80)
    topic: str = Field(default='', max_length=80)


def target(goal, topic=''):
    # Examples vary from class to class. Resolve the concept before the example.
    label = re.split(r'[,，]\s*(?:例题|例如|比如)', clean(goal,100))[0]
    def resolve(text):
        if '二次型' in text and re.search('矩阵|交叉项',text) and not re.search('正定|标准形|合同',text):
            text = '二次型写成对称矩阵'
        return classroom.focus({},text)
    focus = resolve(label)
    if topic:
        specific = resolve(clean(topic,80))
        if specific['point']:
            return specific
    return focus


def recall(engine, focus):
    cards = engine.cards()
    result = retrieve([c for c in cards if 'outcomes' not in c],focus)
    cutoff = (now()-timedelta(days=120)).isoformat()
    results = [dict(strategy=c['strategy'], **c['outcomes']) for c in cards
               if 'outcomes' in c and key(c)==key(focus) and c['updated_at']>=cutoff]
    return dict(result, topic=focus['topic'], outcomes=results[:6])


def associate(engine, event, method):
    slot = slot_for(event, 'live/'+method)
    old = engine.read(slot)
    stats = old.get('outcomes',dict(independent=0, correct=0, other=0, other_correct=0))
    success = event['verdict']=='correct'
    if event['helped']:
        stats['other'] += 1
        stats['other_correct'] += int(success)
    else:
        stats['independent'] += 1
        stats['correct'] += int(success)
    n = stats['independent']
    text = (f"「{method}」后，独立新题答对 {stats['correct']}/{n} 道，"
            f"提示、重试或独立性未确认时答对 {stats['other_correct']}/{stats['other']} 道。")
    action = ('独立样本不足，先用新题复测。' if n<3 else
              '只作关联参考，结合难度和当前表现调整讲法，再用同类新题验证。')
    card = {k:event.get(k) for k in FIELDS}
    engine.put(slot,card | dict(kind='strategy',source='evidence',general=False,
        text=text,action=action,confidence='低',strategy=method,outcomes=stats,
        updated_at=event['at'],evidence=(old.get('evidence',[])+summary([event]))[-4:]))


def apply(engine, body, *, configured):
    if not engine.status()['enabled']:
        return dict(enabled=False)
    focus = target(body.goal,body.topic)
    if body.action=='recall':
        if body.query and clean(body.query):
            if body.query in ('当前','本课','当前知识点','学习偏好','偏好','学习目标','教学效果'):
                focus['query'] += ' '+body.query
            else:
                focus = target(body.query)
        return dict(enabled=True, can_reflect=configured, **recall(engine,focus))
    rejected = dict(enabled=True, saved=False)
    if not body.turn or focus['topic']=='未指定':
        return rejected
    uid = digest(['live',str(body.lesson),str(body.turn),body.action])
    event = {k:focus.get(k) for k in FIELDS}
    event.update(uid=uid,at=now().isoformat(),type=body.action)
    method = None
    if body.action=='statement':
        quote = clean(body.quote,320)
        if not configured or len(quote)<5 or quote in classroom.BUTTONS:
            return rejected
        event.update(excerpt=quote)
    else:
        question = clean(body.problem,110)
        if not body.verdict or not question or not body.fingerprint:
            return rejected
        if body.strategy and body.taught and key(target(body.goal,body.taught))==key(focus):
            method = body.strategy
        event.update(verdict=body.verdict,question=body.fingerprint,helped=body.assisted is not False)
        label = '答对' if body.verdict=='correct' else '答错'
        event.update(excerpt=' · '.join(filter(None,[method,question[:80],label])))
    prior = engine.run('SELECT helped FROM live_memory_events WHERE owner=? AND uid=?',uid).fetchone()
    if prior:
        return dict(enabled=True,saved=True,duplicate=True,strategy=method,
                    assisted=bool(prior[0]) if prior[0] is not None else None)
    seen = None
    if body.action=='attempt':
        # Keep only opaque hashes. Editing/removing the performance card should
        # not turn a retry of an old question into independent evidence.
        seen = digest(['question',key(focus),body.fingerprint])
        if engine.run('SELECT 1 FROM live_memory_events WHERE owner=? AND question=? LIMIT 1',seen).fetchone():
            event['helped'] = True
        if event['helped']:
            event['excerpt'] += '（提示、重试或独立性待确认）'
    engine.observe([event],configured=configured,urgent=body.action=='statement')
    engine.run('INSERT INTO live_memory_events VALUES(?,?,?,?)',uid,seen,event.get('helped'))
    engine.run("""DELETE FROM live_memory_events WHERE owner=? AND rowid IN
        (SELECT rowid FROM live_memory_events WHERE owner=? ORDER BY rowid DESC LIMIT -1 OFFSET 4096)""",
        engine.owner)
    if method:
        # progress() also marks a previously seen question as assisted.
        associate(engine,event,method)
    return dict(enabled=True,saved=True,assisted=event.get('helped'),strategy=method)


def register(app, connect, lock, token_value):
    tickets = OrderedDict()
    port = int(os.getenv('LIVE_CLASSROOM_PORT','8020'))
    origins = [f'http://{host}:{port}' for host in ('127.0.0.1','localhost')]

    @app.get('/live-memory-link',include_in_schema=False)
    def link():
        nonce = secrets.token_urlsafe(18)
        policy = (f"default-src 'none'; connect-src 'self'; script-src 'nonce-{nonce}'; "
                  "frame-ancestors "+' '.join(origins))
        script = """
const key='aiteacher.learning.library.v1';
addEventListener('message',async e=>{
  if(e.source!==parent||!ORIGINS.includes(e.origin)||e.data!=='live-memory-connect')return;
  const send=data=>parent.postMessage({type:'live-memory',...data},e.origin);
  try{
    const access=JSON.parse(localStorage.getItem(key));
    if(!access?.token)return send({missing:true});
    const res=await fetch('/api/learning-library/live-ticket',{
      method:'POST',headers:{Authorization:'Bearer '+access.token}
    });
    if(!res.ok)throw Error();
    const data=await res.json();
    if(data.space!==access.library_id)throw Error();
    send(data);
  }catch{send({error:true})}
});
addEventListener('storage',e=>{
  if(!e.key||e.key===key)for(const origin of ORIGINS)
    parent.postMessage({type:'live-memory',changed:true},origin);
});
"""
        return HTMLResponse(f'<script nonce="{nonce}">'+script.replace('ORIGINS',repr(origins))+'</script>',
            headers={'Content-Security-Policy':policy,'Cache-Control':'no-store'})

    @app.post('/api/learning-library/live-ticket')
    def issue(token=Depends(token_value)):
        with lock, connect() as db:
            owner = courses.library(db,token)
            ticket = secrets.token_urlsafe(32)
            tickets[ticket] = (hashlib.sha256(token.encode()).hexdigest(),time.monotonic()+7200)
            if len(tickets)>256:
                tickets.popitem(last=False)
            return dict(ticket=ticket,space=owner,enabled=bool(Engine(db,owner).status()['enabled']))

    @app.post('/api/learning-library/live-memory')
    def handle(body:Call, token=Depends(token_value)):
        with lock, connect() as db:
            hashed, expiry = tickets.get(token,(None,0))
            if not hashed or time.monotonic()>=expiry:
                raise HTTPException(401,'学习记忆连接已失效。')
            owner = courses.library_by_hash(db,hashed)
            return apply(Engine(db,owner),body,configured=tutor.configured())
