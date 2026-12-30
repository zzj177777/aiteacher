"""Versioned shared lessons. Private paper and classroom data never seed this catalog."""
import json
from datetime import date
from typing import Literal
from uuid import uuid4

from fastapi import Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from .worked_examples import EXAMPLES
from . import courses, knowledge_graph as kg, quality


class Fields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra='forbid')


class Lesson(Fields):
    graph_id: str
    point_id: str
    title: str = Field(min_length=1, max_length=90)
    source: str = Field(min_length=1, max_length=140)
    concept: str = Field(min_length=1, max_length=1200)
    practice: str = Field(min_length=1, max_length=1200)
    answer: str = Field(min_length=1, max_length=1800)
    mistake: str = Field(min_length=1, max_length=600)


class Edit(Fields):
    id: str = ''
    lock: int = 0
    action: Literal['save','submit','publish','return','withdraw','restore']
    lesson: Lesson | None = None
    note: str = Field('', max_length=400)
    version: int | None = None


class Mark(Fields):
    id: str
    version: int
    action: Literal['read','save','unsave','report']
    text: str = Field('', max_length=600)


class Target(Fields):
    title: str = Field(max_length=40)
    deadline: date | None


def points():
    for gid in kg.TOPICS:
        graph = kg.load(gid)
        labels = {g['id']:g['label'] for g in graph['groups']}
        for pid, p in graph['points'].items():
            yield dict(graph_id=gid, point_id=pid, chapter=labels[p['group']],
                       subject=kg.TOPICS[gid][0], name=p['title'])


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS assets(
        id TEXT PRIMARY KEY, head INTEGER, live INTEGER, stage TEXT, lock INTEGER, updated TEXT);
    CREATE TABLE IF NOT EXISTS asset_versions(
        id TEXT, version INTEGER, body TEXT NOT NULL, created TEXT, PRIMARY KEY(id,version));
    CREATE TABLE IF NOT EXISTS asset_visuals(
        id TEXT, version INTEGER, visuals TEXT, PRIMARY KEY(id,version));
    CREATE TABLE IF NOT EXISTS asset_events(
        id TEXT, version INTEGER, action TEXT, note TEXT, at TEXT);
    CREATE INDEX IF NOT EXISTS asset_history ON asset_events(id);
    CREATE TABLE IF NOT EXISTS asset_marks(
        lid TEXT, id TEXT, saved INTEGER DEFAULT 0, viewed INTEGER, at TEXT, PRIMARY KEY(lid,id));
    CREATE TABLE IF NOT EXISTS asset_uses(
        session_id TEXT PRIMARY KEY, id TEXT, version INTEGER, lid TEXT, at TEXT);
    CREATE INDEX IF NOT EXISTS uses_by_asset ON asset_uses(id);
    CREATE INDEX IF NOT EXISTS marks_by_asset ON asset_marks(id,saved);
    CREATE TABLE IF NOT EXISTS asset_reports(
        ticket TEXT PRIMARY KEY, id TEXT, version INTEGER, lid TEXT, text TEXT, at TEXT, reply TEXT, replied TEXT);
    CREATE INDEX IF NOT EXISTS report_owner ON asset_reports(lid);
    CREATE TABLE IF NOT EXISTS student_targets(lid TEXT PRIMARY KEY,title TEXT,deadline TEXT);
    """)
    now = courses.now()
    for pid,title,concept,practice,answer,mistake in EXAMPLES:
        aid='example--'+pid
        if db.execute("INSERT OR IGNORE INTO assets VALUES(?,1,1,'builtin',1,?)",(aid,now)).rowcount:
            lesson=Lesson(graph_id='linear-algebra',point_id=pid,title=title,concept=concept,
                          practice=practice,answer=answer,mistake=mistake,source='AI 私教 · 六章专题自编题')
            db.execute('INSERT INTO asset_versions VALUES(?,1,?,?)',(aid,lesson.model_dump_json(),now))
    for r in quality.resources():
        aid = r['graph_id']+'--'+r['point_id']
        if db.execute("INSERT OR IGNORE INTO assets VALUES(?,1,1,'builtin',1,?)",(aid,now)).rowcount:
            lesson = Lesson(source='AI 私教 · 内置讲义', **{k:r[k] for k in Lesson.model_fields if k!='source'})
            db.execute('INSERT INTO asset_versions VALUES(?,1,?,?)',(aid,lesson.model_dump_json(),now))

    for row in db.execute('''SELECT v.* FROM asset_versions v LEFT JOIN asset_visuals m USING(id,version)
                             WHERE m.id IS NULL''').fetchall():
        cache_demo(db,row['id'],row['version'],json.loads(row['body']))


def cache_demo(db,aid,v,lesson):
    from .drawing_tools import prepare
    visuals=[]
    if lesson['graph_id']=='linear-algebra':
        prepared,_=prepare([],dict(mode='auto',exam_stem=lesson['practice'],original_walkthrough=True,
                                  explanation=lesson['title']+' '+lesson['answer']))
        visuals=[x for x in prepared if x.get('demo',{}).get('steps')]
    db.execute('INSERT OR IGNORE INTO asset_visuals VALUES(?,?,?)',(aid,v,json.dumps(visuals,ensure_ascii=False)))


def visuals(db,aid,v):
    row=db.execute('SELECT visuals FROM asset_visuals WHERE id=? AND version=?',(aid,v)).fetchone()
    return json.loads(row[0]) if row else []


def version(db, aid, v):
    row = db.execute('SELECT body FROM asset_versions WHERE id=? AND version=?',(aid,v)).fetchone()
    if not row:
        raise HTTPException(404,'没有找到该内容版本。')
    return json.loads(row[0])


def edit(db, change):
    aid = change.id or str(uuid4())
    now = courses.now()
    action = change.action
    if not change.id and action=='save':
        db.execute("INSERT INTO assets VALUES(?,0,NULL,'draft',0,?)",(aid,now))
    row = db.execute('SELECT * FROM assets WHERE id=?',(aid,)).fetchone()
    if not row or row['lock']!=change.lock:
        raise HTTPException(409,'其他操作已更新内容，请重新载入后再编辑。')
    head, live, stage = row['head'], row['live'], row['stage']
    if action in ('save','restore') and stage!='review':
        lesson = version(db,aid,change.version) if action=='restore' else change.lesson and change.lesson.model_dump()
        if not lesson or not any(same(p,lesson) for p in points()):
            raise HTTPException(422,'请填写讲义并选择有效知识点。')
        if head and not same(version(db,aid,head),lesson):
            raise HTTPException(409,'已建内容不能更换知识点，请新建。')
        head += 1
        db.execute('INSERT INTO asset_versions VALUES(?,?,?,?)',(aid,head,json.dumps(lesson,ensure_ascii=False),now))
        cache_demo(db,aid,head,lesson)
        stage = 'draft'
    elif action=='submit' and stage in ('draft','returned','withdrawn','builtin'):
        stage='review'
    elif action=='return' and stage=='review' and change.note:
        stage='returned'
        if live==head:
            live=None
    elif action=='publish' and stage=='review':
        data=version(db,aid,head)
        quality.require_available(db,data)
        stage,live='published',head
    elif action=='withdraw' and live and change.note:
        if head==live:
            stage='withdrawn'
        live=None
    else:
        raise HTTPException(409,'状态不允许此操作，退回和下架需要填写原因。')
    if not db.execute('UPDATE assets SET head=?,live=?,stage=?,lock=lock+1,updated=? WHERE id=? AND lock=?',
                      (head,live,stage,now,aid,change.lock)).rowcount:
        raise HTTPException(409,'内容已更新，请刷新。')
    db.execute('INSERT INTO asset_events VALUES(?,?,?,?,?)',(aid,head,action,change.note,now))
    return {'id':aid}


def same(a,b):
    return a['graph_id']==b['graph_id'] and a['point_id']==b['point_id']


def live_rows(db):
    rejected={r[0] for r in db.execute("SELECT item FROM teacher_reviews WHERE library_id='' AND kind='content' AND result='disagree'")}
    blocked={(r['graph_id'],r['point_id']) for r in quality.resources() if r['key'] in rejected} if rejected else set()
    for row in db.execute("""SELECT a.id,a.live,v.body,EXISTS(SELECT 1 FROM asset_events e WHERE
        e.id=a.id AND e.version=a.live AND e.action='publish') reviewed
        FROM assets a JOIN asset_versions v ON v.id=a.id AND v.version=a.live ORDER BY a.rowid"""):
        body=json.loads(row['body'])
        if (body['graph_id'],body['point_id']) not in blocked:
            yield dict(**body,id=row['id'],version=row['live'],visuals=visuals(db,row['id'],row['live']),reviewed=bool(row['reviewed']))


def resolve(db, aid, expected, topic):
    row=db.execute('SELECT live FROM assets WHERE id=?',(aid,)).fetchone()
    if not row or not row[0] or row[0]!=expected:
        raise HTTPException(409,'讲义已更新或下架，请刷新后重试。')
    body=version(db,aid,expected)
    if topic and not same(body,topic):
        raise HTTPException(409,'讲义与知识点不匹配。')
    quality.require_available(db,body)
    return dict(**body,id=aid,version=expected,visuals=visuals(db,aid,expected))


def bind_default(db,topic,brief):
    if brief.get('resource') or not topic.get('point_id'):
        return
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='assets'").fetchone():
        return
    aid=topic['graph_id']+'--'+topic['point_id']
    row=db.execute('SELECT live FROM assets WHERE id=?',(aid,)).fetchone()
    if row:
        brief['resource']=resolve(db,aid,row[0],topic)


def register(app,connect,lock,token_value):
    prefix='/api/learning-library/'

    @app.get(prefix+'catalog')
    def catalog(token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            marks={m['id']:m for m in db.execute('SELECT * FROM asset_marks WHERE lid=?',(lid,))}
            topics={(p['graph_id'],p['point_id']):p for p in points()}
            items=[]
            for r in live_rows(db):
                m=marks.get(r['id'],{})
                p=topics.get((r['graph_id'],r['point_id']))
                if p:
                    items.append(dict(**p,**{k:v for k,v in r.items() if k not in p},
                        saved=bool(m and m['saved']),read=bool(m and m['viewed']==r['version'])))
            reports=db.execute('SELECT id,version,text,at,reply FROM asset_reports WHERE lid=? ORDER BY at DESC LIMIT 100',(lid,))
            return dict(items=items,reports=[dict(r) for r in reports])

    @app.post(prefix+'catalog')
    def mark(body:Mark,token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            resolve(db,body.id,body.version,None)
            now=courses.now()
            if body.action=='report':
                if not body.text:
                    raise HTTPException(422,'请说明需要修正的地方。')
                db.execute('INSERT INTO asset_reports VALUES(?,?,?,?,?,?,NULL,NULL)',
                           (str(uuid4()),body.id,body.version,lid,body.text,now))
            else:
                db.execute('INSERT OR IGNORE INTO asset_marks(lid,id) VALUES(?,?)',(lid,body.id))
                if body.action=='read':
                    db.execute('UPDATE asset_marks SET viewed=?,at=? WHERE lid=? AND id=?',(body.version,now,lid,body.id))
                else:
                    db.execute('UPDATE asset_marks SET saved=? WHERE lid=? AND id=?',(body.action=='save',lid,body.id))
            return {'ok':True}

    @app.get(prefix+'target')
    def summary(token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            target=db.execute('SELECT title,deadline FROM student_targets WHERE lid=?',(lid,)).fetchone()
            return dict(target=dict(target) if target else None,
                        lessons=db.execute('SELECT count(*) FROM course_sessions WHERE library_id=?',(lid,)).fetchone()[0],
                        attempts=db.execute('SELECT count(*) FROM learning_attempts a JOIN course_sessions c USING(session_id) WHERE c.library_id=?',(lid,)).fetchone()[0],
                        saved=db.execute('SELECT count(*) FROM asset_marks m JOIN assets a USING(id) WHERE lid=? AND saved=1 AND live IS NOT NULL',(lid,)).fetchone()[0])

    @app.post(prefix+'target')
    def target(body:Target,token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            if body.deadline and body.title:
                db.execute('INSERT OR REPLACE INTO student_targets VALUES(?,?,?)',(lid,body.title,body.deadline.isoformat()))
            elif not body.deadline and not body.title:
                db.execute('DELETE FROM student_targets WHERE lid=?',(lid,))
            else:
                raise HTTPException(422,'请同时填写考试名称和日期。')
            return {'ok':True}
