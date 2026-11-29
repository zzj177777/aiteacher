"""Grounded, bounded plain-language explanations for individual lecture messages."""
from .prompt_store import text as prompt_text
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
from uuid import uuid4

from .errors import TeachingError,diagnostic
from .tutor import call_tool

LIMIT=30
FORMAT_VERSION=2


def connect():
    classroom=Path(os.getenv('AITEACHER_DB',str(Path(__file__).resolve().parents[1]/'data'/'classroom.sqlite3')))
    target=Path(os.getenv('AITEACHER_PLAIN_LANGUAGE_DB',str(classroom.parent/'plain_language.sqlite3')))
    target.parent.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(target,timeout=10);db.row_factory=sqlite3.Row
    db.execute('CREATE TABLE IF NOT EXISTS lecture_explanations(id TEXT PRIMARY KEY,session_id TEXT NOT NULL,source_id TEXT NOT NULL,created_at TEXT NOT NULL,record TEXT NOT NULL,UNIQUE(session_id,source_id))')
    db.execute('CREATE INDEX IF NOT EXISTS lecture_explanations_session ON lecture_explanations(session_id,created_at)')
    db.commit();return db


def enqueue(session_id,source,job_id=None):
    db=connect()
    try:
        with db:
            db.execute('BEGIN IMMEDIATE')
            row=db.execute('SELECT record FROM lecture_explanations WHERE session_id=? AND source_id=?',(session_id,source['id'])).fetchone()
            previous=json.loads(row['record']) if row else None
            if previous and (previous['status']=='pending' or previous['status']=='completed' and previous.get('format_version',1)>=FORMAT_VERSION):return previous,False
            record=dict(id=str(uuid4()),source_message_id=source['id'],source_title=(source.get('objective') or source['text'].splitlines()[0])[:100],
                        job_id=job_id,created_at=datetime.now(timezone.utc).isoformat(),format_version=FORMAT_VERSION,status='pending',result=None,error=None)
            db.execute('INSERT INTO lecture_explanations VALUES(?,?,?,?,?) ON CONFLICT(session_id,source_id) DO UPDATE SET id=excluded.id,created_at=excluded.created_at,record=excluded.record',
                       (record['id'],session_id,source['id'],record['created_at'],json.dumps(record,ensure_ascii=False)))
            db.execute('DELETE FROM lecture_explanations WHERE session_id=? AND id NOT IN (SELECT id FROM lecture_explanations WHERE session_id=? ORDER BY created_at DESC LIMIT ?)',(session_id,session_id,LIMIT))
            return record,True
    finally:db.close()


def recent(session_id):
    db=connect()
    try:records=[json.loads(row['record']) for row in db.execute('SELECT record FROM lecture_explanations WHERE session_id=? ORDER BY created_at DESC LIMIT ?',(session_id,LIMIT))]
    finally:db.close()
    return {'explanations':records,'limit':LIMIT}


def context(state,source):
    profile=state.get('profile',{});intake=profile.get('intake',{})
    pending=state.get('pending_question')
    return {'source_message_id':source['id'],'lecture':source['text'],'objective':source.get('objective','以授课原文为准'),
            'school_context':state.get('school_context'),
            'student_self_report':{'background':profile.get('background','尚未了解'),
                **{k:intake[k] for k in ('stage','grade','background') if k in intake}},
            'pending_question':{k:pending[k] for k in ('question','objective') if k in pending} if pending else None}


def generate(data):
    fields={key:{'type':'string','maxLength':limit} for key,limit in [('term',30),('quote',120),('why_difficult',50),('explanation',90),('example',80),('boundary',50)]}
    definition={'type':'function','function':{'name':'explain_lecture_plainly','description':'找出授课原文中的难点，用少量通俗卡片辅助理解。',
        'parameters':{'type':'object','additionalProperties':False,'properties':{
            'takeaway':{'type':'string','minLength':1,'maxLength':60},
            'concepts':{'type':'array','minItems':0,'maxItems':3,'items':{'type':'object','additionalProperties':False,'properties':fields,'required':list(fields)}}},'required':['takeaway','concepts']}}}
    instruction=(
        prompt_text('plain_language_generate_1'))
    response=call_tool(instruction,data,[definition])
    result=response.get('arguments')
    if response.get('tool')!='explain_lecture_plainly' or not isinstance(result,dict) or set(result)!={'takeaway','concepts'}:
        raise TeachingError('schema_validation','plain_language_fields','通俗讲解返回字段不符合约定。')
    def text(value,limit,empty=False):
        if not isinstance(value,str) or len(value)>limit or (not empty and not value.strip()):
            raise TeachingError('schema_validation','plain_language_length','通俗讲解超出长度或文本格式要求。')
        return value.strip()
    output={'takeaway':text(result['takeaway'],60),'concepts':[]}
    if not isinstance(result['concepts'],list) or len(result['concepts'])>3:
        raise TeachingError('schema_validation','plain_language_concepts','通俗讲解最多包含3个重点。')
    for item in result['concepts']:
        if not isinstance(item,dict) or set(item)!=set(fields):
            raise TeachingError('schema_validation','plain_language_fields','重点卡片字段不符合约定。')
        concept={key:text(item[key],fields[key]['maxLength'],key in ('example','boundary')) for key in fields}
        if concept['quote'] not in data['lecture']:
            raise TeachingError('schema_validation','plain_language_grounding','通俗讲解的原文依据无法在授课内容中找到。')
        output['concepts'].append(concept)
    if len(output['takeaway'])+sum(len(item['term'])+len(item['why_difficult'])+len(item['explanation'])+(len(item['boundary']) if not item['example'] else 0) for item in output['concepts'])>300:
        raise TeachingError('schema_validation','plain_language_length','通俗讲解首屏内容过长。')
    output['concepts'].sort(key=lambda item:data['lecture'].index(item['quote']))
    return output


def run(session_id,record_id,data):
    db=connect()
    try:
        row=db.execute('SELECT record FROM lecture_explanations WHERE session_id=? AND id=?',(session_id,record_id)).fetchone()
        if not row or json.loads(row['record'])['status']!='pending':return
    finally:db.close()
    result,error=None,None
    try:result=generate(data)
    except Exception as exc:error=diagnostic(exc,'plain_language',str(uuid4()))
    db=connect()
    try:
        with db:
            row=db.execute('SELECT record FROM lecture_explanations WHERE session_id=? AND id=?',(session_id,record_id)).fetchone()
            if not row:return
            record=json.loads(row['record'])
            if record['status']!='pending':return
            record.update(status='failed' if error else 'completed',result=result,error=error,finished_at=datetime.now(timezone.utc).isoformat())
            db.execute('UPDATE lecture_explanations SET record=? WHERE session_id=? AND id=?',(json.dumps(record,ensure_ascii=False),session_id,record_id))
    finally:db.close()


def recover():
    db=connect()
    try:
        with db:
            for row in db.execute('SELECT id,record FROM lecture_explanations').fetchall():
                record=json.loads(row['record'])
                if record['status']=='pending':
                    record.update(status='failed',error={'code':'plain_language_interrupted','message':'服务重启，辅助讲解未完成，可以重新生成。','stage':'workflow'})
                    db.execute('UPDATE lecture_explanations SET record=? WHERE id=?',(json.dumps(record,ensure_ascii=False),row['id']))
    finally:db.close()
