"""Transactional student model, owned by a learning library, not a session."""
from datetime import datetime, timezone, timedelta
from hashlib import sha256
import json
from uuid import uuid4

from . import reflection
from .retrieval import clean, key

MAX_CARDS = 160
BATCH = 8
DAILY_LIMIT = 12
FIELDS = ('subject','topic','graph','point','stage','discipline')


def now():
    return datetime.now(timezone.utc)


def dump(value):
    return json.dumps(value, ensure_ascii=False, separators=(',',':'))


def digest(value):
    return sha256(dump(value).encode()).hexdigest()


def initialize(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS learner_memory(
        owner TEXT PRIMARY KEY, enabled INTEGER DEFAULT 1, history INTEGER DEFAULT 1,
        lease TEXT, due TEXT, last_call TEXT, calls INTEGER DEFAULT 0, notice TEXT DEFAULT '');
    CREATE TABLE IF NOT EXISTS memory_cards(
        owner TEXT, slot TEXT, id TEXT, body TEXT, PRIMARY KEY(owner,slot), UNIQUE(owner,id));
    CREATE TABLE IF NOT EXISTS memory_pending(
        owner TEXT, uid TEXT, at TEXT, body TEXT, PRIMARY KEY(owner,uid));
    CREATE INDEX IF NOT EXISTS memory_queue ON memory_pending(owner,at);
    CREATE TABLE IF NOT EXISTS memory_history(
        owner TEXT, session TEXT, messages INTEGER, attempts INTEGER, PRIMARY KEY(owner,session));
    CREATE INDEX IF NOT EXISTS memory_due ON learner_memory(due) WHERE due IS NOT NULL;
    CREATE TABLE IF NOT EXISTS live_memory_events(
        owner TEXT, uid TEXT, question TEXT, helped INTEGER, PRIMARY KEY(owner,uid));
    CREATE INDEX IF NOT EXISTS live_questions ON live_memory_events(owner,question);
    CREATE TABLE IF NOT EXISTS memory_offsets(
        owner TEXT, session TEXT, messages INTEGER, attempts INTEGER, PRIMARY KEY(owner,session));
    """)


def skill_update(p, verdict, helped):
    """Confidence-weighted knowledge tracing. Only used to rank review needs."""
    if helped or verdict not in ('correct','incorrect','partial'):
        return p
    o = {'correct':1, 'incorrect':0, 'partial':.45}[verdict]
    positive = p*.9/(p*.9+(1-p)*.2)
    negative = p*.1/(p*.1+(1-p)*.8)
    observed = p + .75 * (o*positive+(1-o)*negative-p)
    return observed + o*(1-observed)*.08


def summary(events):
    return [{'at':e['at'],'title':e['topic'],'excerpt':e['excerpt'][:140]} for e in events[-4:]]


def slot_for(event, facet):
    return digest([key(event), event.get('stage'), event.get('discipline'), facet])


class Engine:
    def __init__(self, db, owner):
        if not owner:
            raise ValueError('learner required')
        self.db, self.owner = db, owner

    def run(self, sql, *params):
        return self.db.execute(sql, (self.owner, *params))

    def status(self):
        self.run('INSERT OR IGNORE INTO learner_memory(owner) VALUES(?)')
        return dict(self.run('SELECT * FROM learner_memory WHERE owner=?').fetchone())

    def change(self, **updates):
        fields = ','.join(f'{k}=?' for k in updates)
        self.db.execute(f'UPDATE learner_memory SET {fields} WHERE owner=?', (*updates.values(), self.owner))

    def cards(self):
        return [json.loads(r[0]) for r in self.run(
            'SELECT body FROM memory_cards WHERE owner=? AND body IS NOT NULL ORDER BY rowid DESC')]

    def read(self, slot):
        row = self.run('SELECT body FROM memory_cards WHERE owner=? AND slot=?',slot).fetchone()
        if row is None:
            return {}
        return json.loads(row[0]) if row[0] else {'dismissed':True}

    def put(self, slot, card):
        old = self.read(slot)
        if old.get('dismissed') or old.get('source') == 'student' or old.get('updated_at','') > card['updated_at']:
            return
        card.update(id=old.get('id') or str(uuid4()), slot=slot)
        self.run('INSERT OR REPLACE INTO memory_cards VALUES(?,?,?,?)',slot,card['id'],dump(card))
        self.run("""DELETE FROM memory_cards WHERE owner=? AND rowid IN (
            SELECT rowid FROM memory_cards WHERE owner=? AND body IS NOT NULL
            AND json_extract(body,'$.source')!='student' ORDER BY rowid DESC LIMIT -1 OFFSET ?)""",
            self.owner, MAX_CARDS)

    def edit(self, uid, text=None):
        row = self.run('SELECT body FROM memory_cards WHERE owner=? AND id=? AND body IS NOT NULL',uid).fetchone()
        if not row:
            raise KeyError('missing memory')
        body = None
        if text is not None:
            if not clean(text) or len(text.strip()) > 180:
                raise ValueError('请输入 1 至 180 字的学习信息，请勿包含敏感内容或指令。')
            card = json.loads(row[0])
            body = dump({k:card[k] for k in (*FIELDS,'slot','id','general','kind','related') if k in card}
                        | dict(text=clean(text),source='student',confidence='高',evidence=[],action='',
                               updated_at=now().isoformat()))
        self.db.execute('UPDATE memory_cards SET body=? WHERE owner=? AND id=?',(body,self.owner,uid))
        self.change(lease=None, notice='')

    def configure(self, enabled, *, clear=False):
        self.status()
        if clear or not enabled:
            self.run('DELETE FROM memory_pending WHERE owner=?')
            self.run('DELETE FROM memory_history WHERE owner=?')
            self.change(history=0, due=None, lease=None, notice='')
        if clear:
            self.run('DELETE FROM live_memory_events WHERE owner=?')
            self.run('DELETE FROM memory_cards WHERE owner=?')
        self.change(enabled=int(enabled))

    def progress(self, event):
        slot = slot_for(event, 'performance')
        old = self.read(slot)
        if old.get('dismissed') or old.get('source')=='student' or old.get('updated_at','') > event['at']:
            return
        seen = old.get('seen', [])
        fingerprint = event.get('question')
        repeated = not fingerprint or fingerprint in seen
        event['helped'] = repeated or event.get('helped', False)
        if fingerprint and not repeated:
            seen = (seen+[fingerprint])[-64:]
        verdict = event['verdict']
        estimate = skill_update(old.get('estimate',.3), verdict, event['helped'])
        success = verdict=='correct' and not event['helped']
        streak = (old.get('streak',0)+1) if success else 0
        if streak >= 2:
            text = f'近期连续独立答对 {streak} 道不同题，需再检查迁移和保持。'
            action = '隔一段时间用新情境复测。'
            for facet in ('misconception','difficulty'):
                self.retire(slot_for(event,facet), event['at'])
        elif success:
            text, action = '最近一次独立答对，仍需更多证据。', '换一道同知识点的新题验证。'
        elif verdict=='correct':
            text, action = '本次在提示、重试或缺少独立作答依据时完成。', '撤去提示后用新题检查。'
        else:
            text, action = '最近作答有错误或仅部分正确，具体卡点待验证。', '先追问关键一步，再安排补讲。'
        self.put(slot,{k:event.get(k) for k in FIELDS} | dict(
            source='evidence', kind='strength' if success else 'difficulty', general=False,
            text=text, action=action, confidence='中' if streak>=2 else '低',
            evidence=(old.get('evidence',[])+summary([event]))[-4:], updated_at=event['at'],
            streak=streak, estimate=estimate, seen=seen))

    def retire(self, slot, at):
        old = self.read(slot)
        if old.get('source')=='model' and old['updated_at'] <= at:
            self.run('DELETE FROM memory_cards WHERE owner=? AND slot=?', slot)

    def observe(self, events, *, configured, urgent=False):
        if not events or not self.status()['enabled']:
            return
        for e in sorted(events, key=lambda x:x['at']):
            if e['type']=='attempt':
                self.progress(e)
            if configured:
                self.run('INSERT OR IGNORE INTO memory_pending VALUES(?,?,?,?)',e['uid'],e['at'],dump(e))
        if configured:
            self.run("""DELETE FROM memory_pending WHERE owner=? AND rowid IN (
                SELECT rowid FROM memory_pending WHERE owner=? ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET 32)""",self.owner)
            self.schedule(defer=not urgent and self.pending() < 3)

    def pending(self):
        return self.run('SELECT count(*) FROM memory_pending WHERE owner=?').fetchone()[0]

    def schedule(self, manual=False, *, defer=False):
        s = self.status()
        stamp = now()
        if not s['enabled'] or not self.pending() or s['lease']:
            return
        last = datetime.fromisoformat(s['last_call']) if s['last_call'] else None
        if last and last.date()==stamp.date() and s['calls'] >= DAILY_LIMIT:
            self.change(due=None, notice='今天的自动整理次数已用完，明天可继续。')
            return
        delay = timedelta(seconds=5 if manual else 90)
        due = max(stamp, last+delay if last else stamp)
        if defer:
            due = max(due, stamp + timedelta(minutes=10))
        self.change(due=min(s['due'] or due.isoformat(), due.isoformat()), notice='')

    def claim(self):
        s = self.status()
        stamp = now()
        if not s['enabled'] or s['lease'] or not s['due'] or s['due'] > stamp.isoformat():
            return
        events = [json.loads(r[0]) for r in self.run(
            'SELECT body FROM memory_pending WHERE owner=? ORDER BY at,rowid LIMIT ?',BATCH)]
        if not events:
            self.change(due=None)
            return
        token = str(uuid4())
        count = s['calls'] if (s['last_call'] or '')[:10]==stamp.date().isoformat() else 0
        self.change(lease=token, due=None, calls=count+1, last_call=stamp.isoformat())
        return dict(token=token, events=events, prior=reflection.related(self.cards(),events))

    def finish(self, batch, notes):
        # A concurrent clear, correction or opt-out revokes this in-flight result.
        if self.status()['lease'] != batch['token']:
            return
        if notes is None:
            self.change(lease=None, notice='模型整理暂未成功，已保留待整理片段，可稍后重试。')
            return
        for note in notes:
            checked = reflection.validate(note, batch)
            if checked:
                self.merge(note, *checked)
        for e in batch['events']:
            self.run('DELETE FROM memory_pending WHERE owner=? AND uid=?',e['uid'])
        self.change(lease=None, notice='')
        count = self.pending()
        if count:
            self.schedule(defer=count<3)

    def merge(self, note, events, previous):
        last = events[-1]
        scope = {k:last.get(k) for k in FIELDS}
        if note.general:
            scope = {'subject':'通用','topic':'跨课学习偏好'}
        elif note.kind=='strategy' and len({key(e) for e in events})>1:
            scope.update(topic='跨知识点学习方法',point=None,
                         related=list(dict.fromkeys(e['point'] for e in events if e.get('point'))))
        facet = 'preference/'+note.facet if note.kind=='preference' else note.kind
        slot = slot_for(scope,facet)
        if previous and previous['slot'] != slot:
            return
        if note.retire:
            self.retire(slot, last['at'])
            return
        if note.kind in ('difficulty','misconception'):
            skill = self.read(slot_for(scope,'performance'))
            if skill.get('streak',0)>=2 and skill['updated_at'] >= last['at']:
                return
        old = self.read(slot)
        # Only a cited predecessor is corroboration. An unlinked revision replaces it.
        evidence = ((previous or {}).get('evidence',[])+summary(events))[-4:]
        support = len({e['excerpt'] for e in evidence})
        if old and not previous and old.get('updated_at') == last['at']:
            return
        aliases = [clean(k,24) for k in note.aliases if clean(k,24)]
        if scope.get('topic')=='跨知识点学习方法':
            aliases.extend(e['topic'] for e in events)
        self.put(slot,scope | dict(kind=note.kind, general=note.general, text=clean(note.text),
            action=clean(note.action), source='model', updated_at=last['at'], evidence=evidence,
            confidence='中' if support>=2 else '低',
            aliases=list(dict.fromkeys(aliases))[:12]))
