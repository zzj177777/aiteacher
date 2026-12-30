"""SQLite session storage shared by HTTP handlers and classroom workers."""

import hashlib
import json
import os
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException

from . import chat_classroom, courses, curriculum, teacher_styles
from .student_memory import classroom as memory
from .student_memory.engine import initialize as initialize_memory
from .teaching_session import upgrade_legacy
from .tutor import ROOT

DB_PATH = Path(os.environ.get("AITEACHER_DB", str(ROOT / "data" / "classroom.sqlite3")))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
LOCK = threading.RLock()


@contextmanager
def connect():
    db = sqlite3.connect(DB_PATH, timeout=10)
    db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    finally:
        db.close()


def initialize():
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS events(session_id TEXT NOT NULL, event_key TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, response TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(session_id,event_key));
        """)
        courses.initialize(db)
        from . import exam_papers
        exam_papers.initialize(db)
        from . import exam_bank
        exam_bank.initialize(db)
        initialize_memory(db)
        from . import quality
        quality.initialize(db)
        from . import content_library
        content_library.initialize(db)
        teacher_styles.initialize(db)


def now():
    return datetime.now(timezone.utc).isoformat()


def load_state(db, sid):
    row = db.execute("SELECT state FROM sessions WHERE id=?", (sid,)).fetchone()
    return json.loads(row["state"]) if row else None


def save_state(db, sid, state):
    from . import evidence
    evidence.sync(db, sid, state)
    memory.sync(db, sid, state)
    db.execute("UPDATE sessions SET state=? WHERE id=?", (json.dumps(state, ensure_ascii=False), sid))


def read_session(db, sid, token):
    row = db.execute("SELECT * FROM sessions WHERE id=?", (sid,)).fetchone()
    session_access = (row and secrets.compare_digest(row['token_hash'], hashlib.sha256(token.encode()).hexdigest())
                      and not courses.registered_session(db, sid))
    if not row or not (session_access or courses.can_access_session(db, sid, token)):
        raise HTTPException(404, "课堂不存在或恢复凭据无效。")
    state = json.loads(row["state"])
    if state.get('exam_lesson'):
        from .exam_lesson import attach_demo
        attach_demo(state)
    state['course'] = courses.session_course(db, sid)
    state['section'] = curriculum.section_context(db, sid)
    if (chat_classroom.ensure_outline(state) if state.get('mode')=='chat' else upgrade_legacy(state)):
        save_state(db, sid, state)
    return state
