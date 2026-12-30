"""Local B classroom estimates. Never persist prompts, transcripts, answers or keys."""
import json
import logging
import os
import re
import sqlite3
import time
from contextlib import closing, contextmanager
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

DB = Path(__file__).parent / 'data' / 'lesson_usage.sqlite3'
lesson = ContextVar('lesson_id', default=None)
BEIJING = timezone(timedelta(hours=8))
# CNY per million tokens (miss, hit, output), off-peak.
# https://api-docs.deepseek.com/zh-cn/quick_start/pricing
RATES = {'deepseek-flash': (1, .02, 4), 'deepseek-v4-pro': (4.5, .15, 13.5)}


def tokens(usage, model, at):
    usage = usage if isinstance(usage, dict) else {}
    incoming = usage.get('prompt_tokens', usage.get('input_tokens'))
    outgoing = usage.get('completion_tokens', usage.get('output_tokens'))
    if not all(type(n) is int and 0 <= n < 10**9 for n in (incoming, outgoing)):
        return {}
    details = usage.get('prompt_tokens_details') or usage.get('input_tokens_details')
    hit = usage.get('prompt_cache_hit_tokens')
    if hit is None and isinstance(details, dict):
        hit = details.get('cached_tokens')
    known = type(hit) is int and 0 <= hit <= incoming
    hit = hit if known else 0
    values = dict(incoming=incoming, outgoing=outgoing, hit=hit, cache_unknown=int(not known))
    if urlsplit(os.getenv('AI_API_URL', '')).hostname != 'api.deepseek.com' or model not in RATES:
        return values
    date = datetime.fromtimestamp(at, BEIJING)
    peak = (date.weekday() < 5 and (9 <= date.hour < 12 or 14 <= date.hour < 18)
            and date.date().isoformat() not in os.getenv('LIVE_HOLIDAYS','').split(','))
    miss_rate, hit_rate, output_rate = RATES[model]
    amount = (incoming-hit)*miss_rate + hit*hit_rate + outgoing*output_rate
    return dict(values, cost=amount*(2 if peak else 1)/1_000_000, peak=int(peak))


# https://docs.volcengine.com/docs/doubao-voice/billing-instructions?lang=zh
def synthesis(text, model):
    if model == 'doubao-seed-tts-3.0':
        units = len(text) + len(re.findall(r'[\u3400-\u4dbf\u4e00-\u9fff\U00020000-\U000323af]', text))
        return dict(chars=units, cost=units*1.5/10000)
    if model == 'doubao-seed-tts-2.0':
        return dict(chars=len(text), cost=len(text)*3/10000)
    return dict(chars=len(text))


def connect():
    DB.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(DB, timeout=.1, isolation_level=None)
    db.execute('CREATE TABLE IF NOT EXISTS calls (lesson TEXT, id TEXT, kind TEXT, model TEXT, '
               'started REAL, usage TEXT, PRIMARY KEY (lesson,id))')
    return db


@contextmanager
def call(kind, model=None, *, retry=False):
    """One row per actual upstream attempt, even if interrupted or later rejected."""
    key = lesson.get()
    result = {}
    if not key:
        yield result
        return
    model = model or os.getenv('AI_MODEL', '')
    ident, started = uuid4().hex, time.time()
    def write(usage):
        try:
            with closing(connect()) as db:
                db.execute('INSERT OR REPLACE INTO calls VALUES (?,?,?,?,?,?)',
                           (str(key),ident,kind,model,started,usage))
        except (OSError, sqlite3.Error):
            logging.getLogger('uvicorn.error').warning('Could not save classroom usage')
    write(None)
    try:
        yield result
    finally:
        if kind in ('lesson','review'):
            result = tokens(result.get('usage'), model, started)
        write(json.dumps(dict(result, retry=int(retry))))


def report(key):
    with closing(connect()) as db:
        rows = db.execute('SELECT kind,model,usage FROM calls WHERE lesson=?',(str(key),)).fetchall()
    totals = dict(calls=len(rows),pending=0,unpriced=0,cost=0,models=[],lesson=0,review=0,
                  retry=0,incoming=0,outgoing=0,hit=0,cache_unknown=0,chars=0,seconds=0,
                  lesson_cost=0,review_cost=0,tts_cost=0,asr_cost=0,priced=0)
    priced = set()
    for kind,model,raw in rows:
        if model not in totals['models']:
            totals['models'].append(model)
        if kind in ('lesson','review'):
            totals[kind] += 1
        if raw is None:
            totals['pending'] += 1
            continue
        usage = json.loads(raw)
        for name in ('retry','incoming','outgoing','hit','cache_unknown','chars','seconds'):
            totals[name] += usage.get(name,0)
        if 'cost' not in usage:
            totals['unpriced'] += 1
        else:
            priced.add(kind)
            totals['priced'] += 1
            totals['cost'] += usage['cost']
            totals[kind+'_cost'] += usage['cost']
    for kind in ('lesson','review','tts','asr'):
        if kind not in priced:
            totals[kind+'_cost'] = None
    if not totals['priced']:
        totals['cost'] = None
    return totals
