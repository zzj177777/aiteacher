"""Versioned study items, derived from (and scoped by) the original local paper."""
from collections import Counter
import json
import re
from threading import BoundedSemaphore

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from . import exam_engine as engine, exam_organize as org, exam_papers as papers, knowledge_graph as kg, usage
from .errors import TeachingError
from .session_store import LOCK, connect, now

router = APIRouter(prefix='/api/exam-bank')
slots = BoundedSemaphore(3)
running = set()


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS exam_versions(
        qid TEXT NOT NULL, pid TEXT NOT NULL, revision INTEGER NOT NULL, raw_key TEXT NOT NULL,
        fingerprint TEXT NOT NULL, record TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(qid,revision));
    CREATE INDEX IF NOT EXISTS exam_versions_paper ON exam_versions(pid);
    CREATE INDEX IF NOT EXISTS exam_versions_key ON exam_versions(fingerprint);
    CREATE TABLE IF NOT EXISTS exam_mocks(
        id TEXT PRIMARY KEY,library_id TEXT NOT NULL, pid TEXT NOT NULL,record TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS exam_version_cleanup AFTER DELETE ON exam_questions BEGIN
        DELETE FROM exam_versions WHERE qid=old.id OR EXISTS
            (SELECT 1 FROM json_each(exam_versions.record,'$.sources') WHERE value=old.id);
    END;
    CREATE TRIGGER IF NOT EXISTS exam_mock_cleanup AFTER DELETE ON exam_papers BEGIN
        DELETE FROM exam_mocks WHERE pid=old.id;
    END;
    """)


def fingerprint(item):
    return org.digest([engine.VERSION, item['graph'],item['subject'],item['section'],
                       item['stem'].strip(), item['choices'], item['figure']])


def view(db,lid,pid):
    paper = org.organize(papers.detail(db,lid,pid))
    rows = {row['qid']:row for row in db.execute('''SELECT * FROM exam_versions v WHERE pid=? AND
        revision=(SELECT max(revision) FROM exam_versions WHERE qid=v.qid AND raw_key=v.raw_key)''',(pid,))}
    for item in paper['items']:
        v = rows.get(item['id'])
        item.update(revision=0,analysis=None,approved=False,check=None)
        if v and v['raw_key']==item['raw_key']:
            item.update(json.loads(v['record']),revision=v['revision'],updated=v['created_at'])
    for i in paper['items']:
        match = re.match(r'^(?:第\s*)?(\d{1,4})(?!\d)',i['label'])
        i['num'] = int(match[1]) if match else None
    counts = Counter(i['num'] for i in paper['items'])
    for i in paper['items']:
        i['flags'] = [f for f in i['flags'] if '合并' in f]
        if not i['label']: i['flags'].append('题号缺失')
        if i['num'] and counts[i['num']]>1: i['flags'].append('题号重复')
        if i['score'] is None: i['flags'].append('分值待定')
        if 0<len(i['choices'])<4: i['flags'].append('选项少于四个，请核对')
        if '看不清' in i['stem'] or i['stem'].count('$')%2 or i['stem'].count(r'\begin{')!=i['stem'].count(r'\end{'):
            i['flags'].append('请核对公式或模糊处')
    nums = [i['num'] for i in paper['items'] if i['num']]
    last = max([paper['expected_count'],*nums])
    paper['gaps'] = sorted(set(range(1,min(500,last)+1))-set(nums))
    paper['total'] = sum(i['score'] or 0 for i in paper['items'])
    paper['unknown'] = sum(i['score'] is None for i in paper['items'])
    return paper


def locate(db,lid,pid,qid):
    paper = view(db,lid,pid)
    item = next((i for i in paper['items'] if i['id']==qid),None)
    if item is None:
        raise HTTPException(404,'题目不存在或已重新转录。')
    return item


VERSION_FIELDS = ('sources','stem','choices','figure','score','label','missing','analysis','approved',
                  'engine','model','references','check','origin','graph','subject')


def save(db,pid,item):
    record = {k:item.get(k) for k in VERSION_FIELDS}
    rev = db.execute('SELECT COALESCE(MAX(revision),0)+1 FROM exam_versions WHERE qid=?',(item['id'],)).fetchone()[0]
    ts = now()
    db.execute('INSERT INTO exam_versions VALUES(?,?,?,?,?,?,?)',
               (item['id'],pid,rev,item['raw_key'],fingerprint(item),json.dumps(record,ensure_ascii=False),ts))
    return dict(item,revision=rev,updated=ts)


def catalog(db,lid,subject):
    rows = db.execute("""SELECT v.record FROM exam_versions v JOIN exam_papers p ON p.id=v.pid
        WHERE p.library_id=? AND v.revision=(SELECT max(revision) FROM exam_versions WHERE qid=v.qid)
        AND json_extract(record,'$.approved')=1 AND json_extract(record,'$.subject')=?""",(lid,subject))
    return sorted({json.loads(r[0])['analysis']['kind'] for r in rows if json.loads(r[0]).get('analysis')})


def current(item,revision):
    if item['revision']!=revision:
        raise HTTPException(409,'题目已更新，请重新加载后再操作。')


def reusable(db,lid,item):
    row = db.execute("""SELECT v.record FROM exam_versions v JOIN exam_papers p ON p.id=v.pid
      WHERE p.library_id=? AND v.fingerprint=? AND v.revision=(SELECT MAX(revision) FROM exam_versions WHERE qid=v.qid)
      AND json_extract(v.record,'$.analysis') IS NOT NULL
      AND json_extract(v.record,'$.check.status') != 'conflict'
      AND (json_extract(v.record,'$.approved') OR json_extract(v.record,'$.analysis.confidence') != '低')
      ORDER BY json_extract(v.record,'$.approved') DESC,v.created_at DESC LIMIT 1""",
      (lid,fingerprint(item))).fetchone()
    if row:
        record = json.loads(row[0])
        if not record['analysis']['missing'] and (record.get('check') or {}).get('status')!='conflict':
            return {k:record[k] for k in ('analysis','engine','model','references')}


@router.post('/{pid}/questions/{qid}/analyze')
def analyze(pid:str,qid:str,revision:int,force:bool=False,lid=Depends(papers.private)):
    with LOCK,connect() as db:
        item = locate(db,lid,pid,qid)
        current(item,revision)
        if not force and item['analysis']:
            return item
        if item['missing']:
            raise HTTPException(422,'请先核对并补全缺失的题干或选项。')
        cached = None if force else reusable(db,lid,item)
        existing = catalog(db,lid,item['subject'])
        if qid in running or not slots.acquire(False):
            raise HTTPException(429,'正在处理其他题目，请稍后再试。')
        running.add(qid)
    try:
        with usage.scope(agent='exam_analysis',library_id=lid):
            result = cached or engine.analyze(item,existing)
        from .exam_check import verify
        check = verify(item,result['analysis'])
        with LOCK,connect() as db:
            latest = locate(db,lid,pid,qid)
            current(latest,revision)
            if latest['raw_key']!=item['raw_key']:
                raise HTTPException(409,'原卷已经变动，请重新整理。')
            latest.update(**result,check=check,approved=False,origin='复用' if cached else '模型')
            return save(db,pid,latest)
    except TeachingError as exc:
        raise HTTPException(502,exc.message) from None
    finally:
        with LOCK:
            running.discard(qid)
            slots.release()


class Edit(BaseModel):
    model_config = ConfigDict(extra='forbid',str_strip_whitespace=True)
    revision: int
    label: str = Field(min_length=1,max_length=40)
    score: float | None = Field(None,ge=0,le=1000)
    stem: str = Field(min_length=1,max_length=14000)
    choices: list[papers.vision.Choice] = Field(max_length=50)
    figure: str | None = Field(None,max_length=6000)
    analysis: engine.Analysis | None = None
    approved: bool = False


@router.patch('/{pid}/questions/{qid}')
def edit(pid:str,qid:str,body:Edit,lid=Depends(papers.private)):
    from .exam_check import verify
    with LOCK,connect() as db:
        item=locate(db,lid,pid,qid)
        current(item,body.revision)
        labels = [c.label.strip() for c in body.choices]
        if len(set(labels))!=len(labels) or any(not c.label.strip() or not c.text.strip() for c in body.choices):
            raise HTTPException(422,'选项标签不能重复，标签和内容都需要填写。')
        if '选择' in item['section'] and len(labels)<2:
            raise HTTPException(422,'选择题至少需要两个选项。')
        old=fingerprint(item)
        item.update(**body.model_dump(exclude={'revision','analysis','approved'}),missing=[],origin='人工修订')
        if body.approved and (old!=fingerprint(item) or not body.analysis):
            raise HTTPException(422,'题干有改动，请先保存修订并重新分析，然后审核。')
        if old!=fingerprint(item) or not body.analysis:
            item.update(analysis=None,approved=False,check=None,references=[],model=None,engine=None)
        else:
            try:
                a=engine.validate_links(body.analysis,item['graph']).model_dump()
            except ValueError as exc:
                raise HTTPException(422,str(exc)) from None
            check=verify(item,a)
            if body.approved and (check['status']=='conflict' or a['missing']):
                raise HTTPException(422,'请先解决答案冲突或补全题目。')
            item.update(analysis=a,check=check,approved=body.approved)
        return save(db,pid,item)


@router.get('/{pid}/questions/{qid}/versions')
def versions(pid:str,qid:str,lid=Depends(papers.private)):
    with connect() as db:
        item=locate(db,lid,pid,qid)
        return [dict(**json.loads(r['record']),revision=r['revision'],updated=r['created_at'])
                for r in db.execute('SELECT * FROM exam_versions WHERE qid=? AND raw_key=? ORDER BY revision DESC',
                                    (qid,item['raw_key']))]


def usable(item):
    a=item.get('analysis')
    return bool(a and a['steps'] and a['answer'] and not a['missing'] and not item['missing']
                and item['check']['status']!='conflict' and (a['confidence']!='低' or item['approved']))


@router.get('')
def library(lid=Depends(papers.private)):
    from . import learning_profile
    with LOCK,connect() as db:
        exams=[view(db,lid,r['id']) for r in db.execute(
            'SELECT id FROM exam_papers WHERE library_id=? ORDER BY created_at DESC',(lid,))]
        graphs={key:{pid:p['title'] for pid,p in kg.load(key)['points'].items()} for key in kg.TOPICS}
        mocks=[json.loads(r[0]) for r in db.execute('SELECT record FROM exam_mocks WHERE library_id=? ORDER BY created_at DESC',(lid,))]
        topics=learning_profile.for_library(db,lid)['topics']
        return dict(papers=exams,graphs=graphs,kinds=engine.TYPES,mocks=mocks,
                    profile=[{key:t.get(key) for key in ('graph_id','point_id','status','status_label','next_action')} for t in topics])


class MockRequest(BaseModel):
    ids:list[str]=Field(min_length=1,max_length=60)
    title:str=Field(min_length=1,max_length=120)
    variants:bool=False
    level:int|None=Field(default=None,ge=1,le=5)


@router.post('/{pid}/mocks')
def create_mock(pid:str,body:MockRequest,lid=Depends(papers.private)):
    from uuid import uuid4
    if len(set(body.ids))!=len(body.ids):raise HTTPException(422,'请勿重复选题。')
    with LOCK,connect() as db:
        paper=view(db,lid,pid)
        items={i['id']:i for i in paper['items']}
        if any(not usable(items.get(i,{})) for i in body.ids):
            raise HTTPException(422,'请选择已分析且无冲突的题目。')
        questions=[]
        for qid in body.ids:
            i=items[qid]
            a=i['analysis']
            questions.append(dict(qid=qid,revision=i['revision'],score=i['score'],stem=i['stem'],choices=i['choices'],
                figure=i['figure'],kind=a['kind'],focus=a['focus'],label=i['label'],chapter=a['chapter'],
                level=body.level if body.variants and body.level else a['difficulty'],answer=a['answer'],
                solution='\n'.join(s['action'] for s in a['steps']),check=i['check'],generated=False))
        mid=str(uuid4())
        record=dict(id=mid,pid=pid,title=body.title,questions=questions,variants=body.variants,created=now())
        db.execute('INSERT INTO exam_mocks VALUES(?,?,?,?,?)',(mid,lid,pid,json.dumps(record),record['created']))
        return record


def get_mock(db,lid,mid):
    row=db.execute('SELECT record FROM exam_mocks WHERE id=? AND library_id=?',(mid,lid)).fetchone()
    if not row:raise HTTPException(404,'找不到模拟卷。')
    return json.loads(row[0])


@router.post('/mocks/{mid}/generate/{qid}')
def generate_variant(mid:str,qid:str,lid=Depends(papers.private)):
    from .exam_check import verify
    with LOCK,connect() as db:
        mock=get_mock(db,lid,mid)
        selected=next((q for q in mock['questions'] if q['qid']==qid),None)
        if not selected or not mock['variants']:raise HTTPException(404,'本卷无此变式。')
        if selected['generated'] and selected['check']['status']!='conflict':return mock
        item=locate(db,lid,mock['pid'],qid)
        current(item,selected['revision'])
        if (mid,qid) in running or not slots.acquire(False):raise HTTPException(429,'正在生成，请稍后再试。')
        running.add((mid,qid))
    try:
        with usage.scope(agent='exam_analysis',library_id=lid):
            result=engine.variant(item,selected['level'])
        check=verify(dict(item,stem=result['stem'],choices=[]),result)
        with LOCK,connect() as db:
            mock=get_mock(db,lid,mid)
            current(locate(db,lid,mock['pid'],qid),selected['revision'])
            target=next(q for q in mock['questions'] if q['qid']==qid)
            target.update(**result,choices=[],figure=None,generated=True,check=check)
            db.execute('UPDATE exam_mocks SET record=? WHERE id=? AND library_id=?',(json.dumps(mock),mid,lid))
            return mock
    except TeachingError as exc:
        raise HTTPException(502,exc.message) from None
    finally:
        with LOCK:
            running.discard((mid,qid))
            slots.release()


@router.delete('/mocks/{mid}')
def delete_mock(mid:str,lid=Depends(papers.private)):
    with LOCK,connect() as db:
        get_mock(db,lid,mid)
        db.execute('DELETE FROM exam_mocks WHERE id=? AND library_id=?',(mid,lid))
        return {'deleted':True}
