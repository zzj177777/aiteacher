"""Machine-local operations console. Never return account secrets or raw classroom logs."""
from collections import defaultdict
from contextlib import closing
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import secrets

from fastapi import Depends, HTTPException, Request
from pydantic import Field

from . import content_library as assets, courses, usage
from .prompt_editor import local_editor

KEY_FILE = Path(__file__).resolve().parents[1]/'data'/'ops-access.txt'


def authorize(request: Request):
    local_editor(request)
    key = os.getenv('AITEACHER_OPS_KEY')
    if key is None and KEY_FILE.is_file():
        key = KEY_FILE.read_text().strip()
    if not key or len(key)<32:
        raise HTTPException(403,'后台尚未启用，请先在服务器运行 scripts/setup_ops.py。')
    if not secrets.compare_digest(request.headers.get('authorization','').encode(),('Bearer '+key).encode()):
        raise HTTPException(401,'管理密钥不正确。')


class Reply(assets.Fields):
    ticket: str
    reply: str = Field(min_length=1,max_length=600)


def overview(db):
    today=datetime.now(timezone.utc).date()
    days=[(today-timedelta(days=i)).isoformat() for i in reversed(range(30))]
    activity=defaultdict(set)
    for row in db.execute("""SELECT library_id,substr(added_at,1,10) FROM course_sessions WHERE added_at>=?
        UNION SELECT c.library_id,substr(a.assessed_at,1,10) FROM learning_attempts a
          JOIN course_sessions c USING(session_id) WHERE a.assessed_at>=?
        UNION SELECT lid,substr(at,1,10) FROM asset_marks WHERE at>=?
        UNION SELECT c.library_id,substr(e.created_at,1,10) FROM events e
          JOIN course_sessions c USING(session_id) WHERE e.created_at>=?""",[days[0]]*4):
        activity[row[1]].add(row[0])
    active=set().union(*(activity[d] for d in days[-7:]))
    prior=set().union(*(activity[d] for d in days[-14:-7]))
    growth=dict(db.execute('SELECT substr(created_at,1,10),count(*) FROM learning_libraries GROUP BY 1'))
    stats=[dict(day=d,active=len(activity[d]),new=growth.get(d,0)) for d in days]
    people=[dict(row) for row in db.execute("""SELECT l.id,a.name,l.created_at,
        (SELECT count(*) FROM course_sessions c WHERE c.library_id=l.id) lessons,
        (SELECT count(*) FROM learner_devices d WHERE d.library_id=l.id AND expires>?) devices,
        (SELECT count(*) FROM asset_marks m WHERE m.lid=l.id AND m.saved=1) saved
        FROM learning_libraries l LEFT JOIN learner_accounts a ON l.id=a.library_id
        ORDER BY l.created_at DESC""",(courses.now(),))]
    items=[dict(**dict(r),lesson=assets.version(db,r['id'],r['head'])) for r in db.execute("""
        SELECT a.*,(SELECT count(*) FROM asset_uses u WHERE u.id=a.id) uses,
        (SELECT count(*) FROM asset_marks m WHERE m.id=a.id AND m.saved=1) saves
        FROM assets a ORDER BY a.updated DESC,a.rowid""")]
    reports=[dict(r) for r in db.execute("""SELECT ticket,id,version,text,at,reply,replied,
        json_extract(body,'$.title') title FROM asset_reports JOIN asset_versions USING(id,version)
        ORDER BY replied IS NOT NULL,at DESC""")]
    events=[dict(r) for r in db.execute('SELECT * FROM asset_events ORDER BY rowid DESC LIMIT 100')]
    return dict(items=items,points=list(assets.points()),reports=reports,events=events,people=people,
                active=len(active),prior=len(prior),returning=len(active & prior),stats=stats)


def costs():
    models=defaultdict(list)
    with closing(usage.connect()) as db:
        for row in db.execute('SELECT record FROM model_calls'):
            call=json.loads(row[0])
            models[call.get('model') or '未知',call.get('agent') or '未分类'].append(call)
    result=[]
    for (model,agent),records in models.items():
        summary=usage.aggregate(records)
        del summary['recent_calls']
        result.append(dict(model=model,agent=agent,**summary))
    return sorted(result,key=lambda r:-r['call_count'])


def register(app,connect,lock):
    auth=[Depends(authorize)]

    @app.get('/api/ops',dependencies=auth)
    def dashboard():
        with lock,connect() as db:
            result=overview(db)
        return dict(**result,costs=costs())

    @app.get('/api/ops/history/{aid}',dependencies=auth)
    def history(aid:str):
        with lock,connect() as db:
            return dict(versions=[dict(version=r[0],lesson=json.loads(r[1]),at=r[2],visuals=assets.visuals(db,aid,r[0])) for r in db.execute(
                'SELECT version,body,created FROM asset_versions WHERE id=? ORDER BY version DESC',(aid,))],
                events=[dict(r) for r in db.execute('SELECT * FROM asset_events WHERE id=? ORDER BY rowid DESC',(aid,))])

    @app.post('/api/ops/content',dependencies=auth)
    def update(body:assets.Edit):
        with lock,connect() as db:
            db.execute('BEGIN IMMEDIATE')
            return assets.edit(db,body)

    @app.post('/api/ops/reply',dependencies=auth)
    def reply(body:Reply):
        with lock,connect() as db:
            if not db.execute('UPDATE asset_reports SET reply=?,replied=? WHERE ticket=? AND reply IS NULL',
                              (body.reply,courses.now(),body.ticket)).rowcount:
                raise HTTPException(409,'反馈已处理或不存在。')
            return {'ok':True}

    @app.post('/api/ops/revoke/{lid}',dependencies=auth)
    def revoke(lid:str):
        with lock,connect() as db:
            count=db.execute('DELETE FROM learner_devices WHERE library_id=?',(lid,)).rowcount
            return dict(revoked=count)
