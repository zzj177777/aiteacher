"""Local teaching review, scoped to the current learning library."""
import hashlib
import json
from typing import Literal

from fastapi import Depends, HTTPException
from pydantic import BaseModel, Field

from . import courses, knowledge_graph as kg, learning_profile, usage, practice
from .prompt_editor import local_editor


class Review(BaseModel):
    key: str = Field(min_length=1,max_length=220)
    kind: Literal['content','grade','diagnosis']
    result: Literal['agree','disagree','pending']


def resources():
    for gid in kg.TOPICS:
        graph=kg.load(gid)
        for pid,point in graph['points'].items():
            question,answer,method,dimension=practice.exercise(pid,5,3)
            variant,transfer_value,transfer_method,_=practice.exercise(pid,5,3,True)
            content=dict(**point,question=question,value=str(answer),method=method,dimension=dimension,
                         variant=variant,transfer_value=str(transfer_value),transfer_method=transfer_method)
            version=hashlib.sha256(json.dumps(content,sort_keys=True).encode()).hexdigest()[:16]
            yield dict(**content,graph_id=gid,point_id=pid,key=f'{gid}/{pid}/{version}')


def initialize(db):
    db.execute('''CREATE TABLE IF NOT EXISTS teacher_reviews(
        library_id TEXT, kind TEXT, item TEXT, result TEXT, reviewed_at TEXT,
        PRIMARY KEY(library_id,kind,item))''')


def register(app,connect,lock,token_value):
    @app.get('/api/learning-library/usage')
    def costs(token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            sessions=[r[0] for r in db.execute('SELECT session_id FROM course_sessions WHERE library_id=?',(lid,))]
            course_ids=[r[0] for r in db.execute('SELECT id FROM courses WHERE library_id=?',(lid,))]
        return usage.for_library(lid,sessions,course_ids)

    @app.get('/api/learning-library/quality',dependencies=[Depends(local_editor)])
    def quality(token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            profile=learning_profile.for_library(db,lid)
            reviews={k:{} for k in ['content','grade','diagnosis']}
            for r in db.execute("SELECT * FROM teacher_reviews WHERE library_id IN (?, '')",(lid,)):
                reviews[r['kind']][r['item']]=r['result']
        return dict(resources=list(resources()),reviews=reviews,**profile)

    @app.post('/api/learning-library/quality',dependencies=[Depends(local_editor)])
    def review(body:Review,token=Depends(token_value)):
        with lock,connect() as db:
            lid=courses.library(db,token)
            if body.kind=='content':
                if not any(r['key']==body.key for r in resources()):
                    raise HTTPException(409,'教学内容已更新，请重新审核。')
                lid=''
            elif not db.execute('''SELECT 1 FROM learning_attempts a JOIN course_sessions cs ON cs.session_id=a.session_id
                                   WHERE cs.library_id=? AND a.item_id=?''',(lid,body.key)).fetchone():
                raise HTTPException(404,'未找到作答。')
            db.execute('INSERT OR REPLACE INTO teacher_reviews VALUES(?,?,?,?,?)',
                       (lid,body.kind,body.key,body.result,courses.now()))
        return {'ok':True}


def require_available(db, topic):
    if not topic.get('point_id'):
        return
    prefix = topic['graph_id']+'/'+topic['point_id']+'/'
    rejected = db.execute("""SELECT item FROM teacher_reviews WHERE library_id='' AND kind='content'
        AND result='disagree' AND item LIKE ?""",(prefix+'%',)).fetchall()
    if rejected and any(r['key'] in {row[0] for row in rejected} for r in resources()):
        raise HTTPException(409,'此资源正在修订，请先选择其他节点。')
