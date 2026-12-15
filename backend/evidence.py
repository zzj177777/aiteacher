"""Append-only projection of graded turns, shared by all delivery channels."""
import hashlib
import json
import re
from datetime import datetime, timezone

from . import diagnosis, knowledge_graph


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS learning_attempts(
        session_id TEXT NOT NULL, item_id TEXT NOT NULL, assessed_at TEXT NOT NULL,
        record TEXT NOT NULL, PRIMARY KEY(session_id,item_id));
    CREATE TABLE IF NOT EXISTS attempt_offsets(session_id TEXT PRIMARY KEY, processed INTEGER NOT NULL);
    """)
    # One-time backfill. A crash can be retried without duplicating a learner's work.
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='sessions'").fetchone():
        return
    for row in db.execute('''SELECT s.id,s.state FROM sessions s LEFT JOIN attempt_offsets o
                             ON o.session_id=s.id WHERE o.session_id IS NULL'''):
        sync(db, row['id'], json.loads(row['state']))


def fingerprint(question):
    clean = re.sub(r'[\s$，。？！?!]+', '', question)
    return hashlib.sha256(clean.encode()).hexdigest() if clean else None


def metadata(state, objective, question, *, topic=None, question_id=None, assisted=False,
             asked_at=None, answered_at=None):
    elapsed = None
    try:
        end = datetime.fromisoformat(answered_at) if answered_at else datetime.now(timezone.utc)
        seconds = (end-datetime.fromisoformat(asked_at)).total_seconds()
        if 0 <= seconds <= 3600:
            elapsed = round(seconds)
    except (ValueError,TypeError):
        pass
    previous = [item for item in state.get('evidence', [])
                if (question_id and item.get('question_id') == question_id)
                or (question and fingerprint(item.get('question', '')) == fingerprint(question))]
    return dict(topic=topic or knowledge_graph.evidence_topic(state, objective, question),
                assessed_at=datetime.now(timezone.utc).isoformat(), question_id=question_id,
                elapsed_seconds=elapsed, assisted=bool(assisted or previous), retry_count=len(previous),
                dimension=diagnosis.dimension(question))


def sync(db, sid, state):
    items = state.get('evidence') or []
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='attempt_offsets'").fetchone():
        return
    start = db.execute('SELECT processed FROM attempt_offsets WHERE session_id=?', (sid,)).fetchone()
    start = start[0] if start else 0
    if start >= len(items) and items:
        return
    school = state.get('school_context') or {}
    nodes = {node['id']: node['title'] for node in (state.get('plan') or {}).get('nodes', [])}
    for i in range(start, len(items)):
        item = items[i]
        if item.get('verdict') not in ('correct', 'partial', 'incorrect', 'uncertain') or not str(item.get('answer') or '').strip():
            continue
        record = {**item, 'id': item.get('id') or f'{sid}:{i}', 'stage_id': school.get('stage_id'),
                  'subject_id': school.get('subject_id'), 'subject_label': school.get('subject_label'),
                  'objective': nodes.get(item.get('node_id'), '')}
        db.execute('INSERT OR IGNORE INTO learning_attempts VALUES(?,?,?,?)',
                   (sid, record['id'], item.get('assessed_at') or '', json.dumps(record, ensure_ascii=False)))
    db.execute('INSERT OR REPLACE INTO attempt_offsets VALUES(?,?)', (sid, len(items)))
