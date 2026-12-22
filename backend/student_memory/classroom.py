"""Projection of classroom events into the independent learner engine."""
import json
import logging
import re

from .. import knowledge_graph, tutor
from .engine import Engine, digest, now
from .retrieval import clean, retrieve

log = logging.getLogger(__name__)
SIGNAL = re.compile(r'我(?:希望|更|喜欢|不喜欢|想要|习惯|总是|经常|一直|容易|老是)|以后|每次都|我的目标|备考')
BUTTONS = {'请结合当前讲解,举一个生动形象、容易理解的例子。','我明白了,继续下一个教学大纲节点。',
           '我还没想好学什么,请给我几个小课方向。','继续','好的','明白了','我懂了','知道了','谢谢'}


def focus(state, objective='', *, overview=False):
    node = next((n for n in (state.get('plan') or {}).get('nodes',[]) if n.get('status')=='current'),{})
    job = state.get('job') or {}
    message = '' if job.get('route')=='assessment_answer' else clean(job.get('text'),200)
    title = objective or (state.get('pending_question') or {}).get('objective') or node.get('title')
    goal = clean((state.get('profile') or {}).get('goal'),80)
    label = title or message or goal
    graph = knowledge_graph.find(state, label)
    topic = knowledge_graph.evidence_topic(state, label)
    data = scope(topic,state)
    data['query'] = ' '.join(filter(None,[clean(title), message, goal if not title or overview else '']))
    data['overview'] = overview
    if graph and data['point'] in graph['points']:
        data['requires'] = graph['points'][data['point']]['requires']
    return data


def scope(topic, state):
    school = state.get('school_context') or {}
    return dict(subject=clean(topic.get('subject'),50) or '自由学习',
                topic=clean(topic.get('point_title') or topic.get('objective'),64) or '未指定',
                graph=topic.get('graph_id'), point=topic.get('point_id'),
                stage=school.get('stage_id'), discipline=school.get('subject_id'))


def reference(state, objective='', *, overview=False):
    cards = state.get('_student_memory')
    if not cards:
        return {}
    try:
        return retrieve(cards, focus(state,objective,overview=overview))
    except Exception:
        log.warning('student_memory_recall_skipped')
        return {}


def read(db, owner):
    try:
        mode = db.execute('SELECT enabled FROM learner_memory WHERE owner=?',(owner,)).fetchone()
        if mode and mode[0]:
            return Engine(db,owner).cards()
    except Exception:
        log.warning('student_memory_load_skipped')
    return []


def owner_of(db, sid):
    # Standalone boards and legacy classrooms may have no learning library.
    if db.execute("SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('course_sessions','learner_memory')").fetchone()[0]!=2:
        return None
    return db.execute('SELECT library_id FROM course_sessions WHERE session_id=?',(sid,)).fetchone()


def for_session(db, sid):
    owner = owner_of(db, sid)
    return read(db,owner[0]) if owner else []


def episodes(sid, state, messages, attempts, stamp, *, history=False):
    nodes = {n['id']:n.get('title','') for n in (state.get('plan') or {}).get('nodes',[])}
    job = state.get('job') or {}
    target = focus(state)
    # A historical dialogue may span many nodes. Do not assign old statements
    # to the last node. Use the original message as the topic cue when available.
    for m in messages:
        if m.get('agent')!='student' or (not history and job.get('route')=='assessment_answer'):
            continue
        text = clean(m.get('text'),320)
        if len(text)<5 or text in BUTTONS:
            continue
        if m.get('kind')=='intake':
            text = text.split('请结合这些信息')[0].strip()
        if history:
            target = scope(knowledge_graph.evidence_topic(
                {k:state.get(k) for k in ('school_context','course')}, text), state)
        if not target.get('point') and target['topic']==text[:64]:
            target['topic'] = clean((state.get('profile') or {}).get('goal'),64) or '未指定'
        at = m.get('at') or (None if history else job.get('submitted_at')) or stamp
        yield {k:v for k,v in target.items() if k not in ('query','requires','overview')} | dict(
            type='statement', excerpt=text, uid=digest([sid,'m',m.get('id') or text]), at=at)
    for e in attempts:
        verdict = e.get('verdict')
        if verdict not in ('correct','incorrect','partial') or not str(e.get('answer') or '').strip():
            continue
        topic = e.get('topic') or knowledge_graph.evidence_topic(state,nodes.get(e.get('node_id'),''))
        data = scope(topic,state)
        if data['topic']=='未指定':
            continue
        question = clean(e.get('question'),90)
        observation = clean(e.get('observation'),130)
        label = {'correct':'答对','incorrect':'答错','partial':'部分正确'}[verdict]
        excerpt = ' · '.join(filter(None,[question, label, observation]))
        fingerprint = re.sub(r'[\s$，。？！?!]+','',str(e.get('question') or '')) or e.get('question_id')
        yield data | dict(type='attempt', uid=digest([sid,'e',e.get('id') or excerpt]),
            at=e.get('assessed_at') or stamp, excerpt=excerpt, verdict=verdict,
            question=digest(fingerprint) if fingerprint else None,
            helped=bool(e.get('assisted') or e.get('hint_used') or e.get('retry_count')))


def sync(db, sid, state):
    """Called before an updated session is persisted. Do not backfill old chats on upgrade."""
    if state.get('mode') != 'chat':
        return
    try:
        owner = owner_of(db, sid)
        if not owner:
            return
        engine = Engine(db,owner[0])
        offset = engine.run('SELECT messages,attempts FROM memory_offsets WHERE owner=? AND session=?',sid).fetchone()
        first = offset is None
        if first:
            offset = db.execute("""SELECT json_array_length(state,'$.messages'),json_array_length(state,'$.evidence')
                                  FROM sessions WHERE id=?""",(sid,)).fetchone() or (0,0)
        messages, attempts = state.get('messages') or [], state.get('evidence') or []
        if tuple(offset)==(len(messages),len(attempts)):
            return
        db.execute('SAVEPOINT student_projection')
        try:
            engine.run('INSERT OR REPLACE INTO memory_offsets VALUES(?,?,?,?)',sid,len(messages),len(attempts))
            settings = engine.status()
            if first and settings['history']:
                engine.run('INSERT OR IGNORE INTO memory_history VALUES(?,?,?,?)',sid,offset[0] or 0,offset[1] or 0)
            if settings['enabled']:
                items = list(episodes(sid,state,messages[offset[0] or 0:],attempts[offset[1] or 0:],now().isoformat()))
                urgent = state.get('completed') or any(
                    e['type']=='statement' and SIGNAL.search(e['excerpt']) for e in items)
                engine.observe(items, configured=tutor.configured(), urgent=urgent)
        except Exception:
            db.execute('ROLLBACK TO student_projection')
            raise
        finally:
            db.execute('RELEASE student_projection')
    except Exception:
        # An optional personalization failure must never discard a grade.
        log.warning('student_memory_projection_skipped')


def import_recent(engine):
    """Opt-in bounded backfill only. Replays use the same episode IDs as online writes."""
    if not engine.status()['history']:
        return
    sessions = engine.run("""SELECT s.id,s.state,s.created_at,c.title AS course_title
          FROM course_sessions cs JOIN sessions s ON s.id=cs.session_id
          LEFT JOIN courses c ON c.id=cs.course_id AND c.library_id=cs.library_id
          WHERE cs.library_id=? ORDER BY s.created_at DESC LIMIT 8""").fetchall()
    events = []
    for row in reversed(sessions):
        state = json.loads(row['state'])
        if state.get('mode')!='chat':
            continue
        if row['course_title']:
            state['course'] = {'title':row['course_title']}
        messages, attempts = state.get('messages') or [], state.get('evidence') or []
        previous = engine.run('SELECT 1 FROM memory_offsets WHERE owner=? AND session=?',row['id']).fetchone()
        if previous:
            prefix = engine.run('SELECT messages,attempts FROM memory_history WHERE owner=? AND session=?',row['id']).fetchone()
            if not prefix:
                continue
            messages, attempts = messages[:prefix[0]], attempts[:prefix[1]]
        events.extend(episodes(row['id'],state,messages[-36:],attempts[-10:],row['created_at'],history=True))
        engine.run('INSERT OR IGNORE INTO memory_offsets VALUES(?,?,?,?)',row['id'],len(messages),len(attempts))
    engine.observe(sorted(events,key=lambda e:e['at'])[-24:],configured=tutor.configured())
    engine.run('DELETE FROM memory_history WHERE owner=?')
    engine.change(history=0)
