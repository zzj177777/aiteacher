"""Derive learning recommendations from distinct, dated assessment evidence."""
from collections import defaultdict
from datetime import datetime, timezone, timedelta
import json

from . import diagnosis, evidence, knowledge_graph

STATUSES = {
    'needs_practice': '有困难', 'assisted': '提示或重试后完成', 'independent': '多题独立完成',
    'uncertain': '待复测', 'initial': '初次独立答对', 'stable': '延迟复测通过',
}
INTERVALS = (1, 2, 4, 7, 14, 30)
assessment_metadata = evidence.metadata


def instant(value):
    try:
        stamp = datetime.fromisoformat(value)
        return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)
    except (ValueError, TypeError):
        return None


def summarize(records, now):
    seen, dimensions, mistakes = set(), defaultdict(list), []
    seen_ids = set()
    streak = 0
    interval = 0
    anchor = due = None
    retained = False
    previous_failure = False
    for r in records:
        stamp = instant(r.get('assessed_at'))
        key = evidence.fingerprint(r.get('question', '')) or r.get('question_id') or r['id']
        r['repeat'] = key in seen or bool(r.get('question_id') and r['question_id'] in seen_ids)
        seen_ids.add(r.get('question_id'))
        if not r['repeat']:
            seen.add(key)
        r['assisted'] = bool(r.get('assisted') or r['repeat'])
        passed = r['verdict'] == 'correct'
        r['independent'] = bool(not r['assisted'] and r['verdict'] != 'uncertain'
                                and (r.get('question') or r.get('question_id')))
        r['delayed'] = bool(r['independent'] and stamp and due and stamp >= due and streak)
        r['seven_day'] = bool(r['delayed'] and anchor and stamp - anchor >= timedelta(days=7))
        r['after_error'] = previous_failure and r['independent']
        if not passed and r['verdict']!='uncertain':
            previous_failure = True
        if r['independent']:
            dimensions[r.get('dimension') or diagnosis.dimension(r.get('question', ''))].append(passed)
            if r['delayed']:
                dimensions['retention'].append(passed)
            previous_failure = not passed
        if r['verdict'] in ('incorrect', 'partial', 'uncertain'):
            r['diagnosis'] = r.get('analysis') or diagnosis.diagnose(r, r['topic'])
            if r['verdict'] != 'uncertain':
                mistakes.append(r['diagnosis']['error_type'])
            status = 'uncertain' if r['verdict'] == 'uncertain' else 'needs_practice'
            interval = 0
            anchor, streak, retained, due = None, 0, False, stamp
        elif not r['independent']:
            interval = 0
            status, anchor, streak, retained = ('assisted' if r['assisted'] else 'uncertain'), None, 0, False
            due = stamp + timedelta(days=1) if stamp else None
        else:
            if not streak:
                anchor = stamp
            streak += 1
            if r['seven_day'] and streak >= 3 and any(dimensions['transfer']):
                retained = True
            status = 'stable' if retained else 'independent' if streak >= 2 else 'initial'
            if stamp and (streak == 1 or r['delayed'] or due is None):
                interval = min(interval+int(r['delayed']), len(INTERVALS)-1)
                due = stamp + timedelta(days=INTERVALS[interval])
        r['status'] = status
        r['transfer'] = r['independent'] and r.get('dimension') == 'transfer'
    latest = records[-1]
    failures = [r for r in records if r['verdict'] in ('incorrect','partial')]
    elapsed = [r['elapsed_seconds'] for r in records if r.get('elapsed_seconds') is not None]
    verified = [r for r in failures if r['diagnosis']['error_type']!='待确认']
    repeated = len(verified)-len({r['diagnosis']['error_type'] for r in verified})
    actions = {'needs_practice':'诊断与补讲', 'assisted':'独立变式练习', 'uncertain':'澄清与复测'}
    return {
        **{key: latest.get(key) for key in ('subject','title','graph_id','point_id','status','course_id',
                                           'stage_id','subject_id','assessed_at')},
        'elapsed_seconds':sum(elapsed) if elapsed else None,
        'repeated_error_count':repeated, 'classified_errors':len(verified),
        'status_label': STATUSES[status], 'attempt_count': len(records), 'recent_evidence': records[-5:][::-1],
        'distinct_count': len(seen), 'independent_count': sum(r['independent'] for r in records),
        'hint_count': sum(bool(r.get('hint_used')) for r in records),
        'assisted_count': sum(r['assisted'] for r in records), 'mistakes': mistakes[-5:],
        'confidence': '高' if retained else '中' if streak >= 2 else '低',
        'next_action': actions.get(status, '延迟复测'), 'next_review_at': due.isoformat() if due else None,
        'due': due is None or due <= now,
        'dimensions': {key: dict(label=label, correct=sum(dimensions[key]), total=len(dimensions[key]))
                       for key, label in diagnosis.DIMENSIONS.items()},
    }


def for_library(db, library_id, *, now=None):
    rows = db.execute('''SELECT a.*,s.created_at,cs.course_id,c.title AS course_title
        FROM course_sessions cs JOIN learning_attempts a ON a.session_id=cs.session_id
        JOIN sessions s ON s.id=a.session_id
        LEFT JOIN courses c ON c.id=cs.course_id AND c.library_id=cs.library_id
        WHERE cs.library_id=? ORDER BY COALESCE(NULLIF(a.assessed_at,''),s.created_at),a.rowid''', (library_id,))
    groups = defaultdict(list)
    for row in rows:
        item = json.loads(row['record'])
        scope = {'course': {'title': row['course_title']},
                 'school_context': {k:item.get(k) for k in ('stage_id','subject_id','subject_label')}}
        topic = item.get('topic') or knowledge_graph.evidence_topic(scope, item.get('objective'), allow_question=False)
        title = topic.get('point_title') or topic.get('objective') or '未分类测评'
        key = (topic['graph_id'], topic['point_id']) if topic.get('point_id') else (
            topic.get('subject'), item.get('stage_id'), row['course_id'], title)
        groups[key].append({**item, 'topic':topic, 'session_id':row['session_id'], 'course_id':row['course_id'],
                            'subject':topic.get('subject') or '自由学习', 'title':title,
                            'graph_id':topic.get('graph_id'), 'point_id':topic.get('point_id'),
                            'observation':item.get('observation',''), 'delivery':item.get('delivery','chat')})
    now = now or datetime.now(timezone.utc)
    topics = [summarize(records, now) for records in groups.values()]
    topics.sort(key=lambda item: (item.get('assessed_at') or '', item['title']), reverse=True)
    all_items = [r for group in groups.values() for r in group]
    def rate(key):
        trials = [r for r in all_items if r.get(key)]
        return {'correct': sum(r['verdict']=='correct' for r in trials), 'total':len(trials)}
    return {'topics':topics,'metrics':{k:rate(k) for k in ('independent','after_error','delayed','seven_day','transfer')}}


def learner_context(db, sid):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='course_sessions'").fetchone():
        return []
    owner = db.execute('SELECT library_id FROM course_sessions WHERE session_id=?', (sid,)).fetchone()
    return for_library(db, owner['library_id'])['topics'] if owner else []


def reference(state, objective=''):
    topics = state.get('_learning_profile') or []
    if not topics:
        return {}
    graph = knowledge_graph.find(state, objective)
    course = state.get('course') or {}
    school = state.get('school_context') or {}
    if graph:
        topics = [item for item in topics if item['graph_id'] == graph['id']]
        focus = knowledge_graph.binding(state, graph) or knowledge_graph.match_point(graph, objective)
        related = graph['points'][focus]['requires'] if focus else []
        topics.sort(key=lambda t: (t['point_id'] != focus, t['point_id'] not in related, not t['due']))
    elif course.get('id'):
        topics = [item for item in topics if item['course_id'] == course['id']]
    elif school.get('subject_id'):
        topics = [item for item in topics if item['subject_id'] == school['subject_id']
                  and item['stage_id'] == school.get('stage_id')]
    else:
        return {}
    if not topics:
        return {}
    return {'learning_profile': {
        'usage': knowledge_graph.PROFILE_GUIDANCE,
        'topics': [{**{key: item[key] for key in ('title', 'point_id', 'status_label', 'assessed_at', 'attempt_count', 'next_action', 'confidence', 'next_review_at', 'mistakes')},
                    'observation': item['recent_evidence'][0]['observation'][:220]} for item in topics[:10]],
    }}
