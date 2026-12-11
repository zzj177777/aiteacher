"""Build a learner's profile from persisted classroom and whiteboard assessments."""

from collections import defaultdict
from datetime import datetime, timezone
import json

from . import knowledge_graph

STATUSES = {
    'needs_practice': '有困难',
    'assisted': '提示后能完成',
    'independent': '能独立完成',
    'uncertain': '待复测',
}


def assessment_metadata(state, objective, question):
    return {'topic': knowledge_graph.evidence_topic(state, objective, question),
            'assessed_at': datetime.now(timezone.utc).isoformat()}


def _status(evidence):
    verdict = evidence.get('verdict')
    if verdict == 'correct':
        return 'assisted' if evidence.get('assisted') else 'independent'
    if verdict in ('partial', 'incorrect'):
        return 'needs_practice'
    if verdict == 'uncertain':
        return 'uncertain'
    return None


def for_library(db, library_id):
    rows = db.execute('''SELECT s.id, s.state, s.created_at, cs.course_id, c.title AS course_title
        FROM course_sessions cs JOIN sessions s ON s.id=cs.session_id
        LEFT JOIN courses c ON c.id=cs.course_id AND c.library_id=cs.library_id
        WHERE cs.library_id=?''', (library_id,))
    groups = defaultdict(list)
    for row in rows:
        state = json.loads(row['state'])
        if row['course_title']:
            state['course'] = {'title': row['course_title'], 'id': row['course_id']}
        school = state.get('school_context') or {}
        plan_nodes = {item['id']: item['title'] for item in (state.get('plan') or {}).get('nodes', [])
                      if item.get('id') and item.get('title')}
        for index, item in enumerate(state.get('evidence', [])):
            status = _status(item)
            if not status or not str(item.get('answer') or '').strip():
                continue
            objective = plan_nodes.get(item.get('node_id'), '')
            historical_scope = {'course': state.get('course'), 'school_context': school}
            topic = item.get('topic') or knowledge_graph.evidence_topic(
                historical_scope, objective, allow_question=False)
            title = topic.get('point_title') or topic.get('objective') or '未分类测评'
            key = (topic['graph_id'], topic['point_id']) if topic.get('point_id') else (
                topic.get('subject') or '自由学习', school.get('stage_id'), row['course_id'], title)
            groups[key].append({
                'id': item.get('id') or f"{row['id']}:{index}", 'session_id': row['id'], 'course_id': row['course_id'],
                'subject': topic.get('subject') or '自由学习', 'stage_id': school.get('stage_id'),
                'subject_id': school.get('subject_id'), 'title': title, 'graph_id': topic.get('graph_id'),
                'point_id': topic.get('point_id'), 'status': status, 'assessed_at': item.get('assessed_at'),
                'question': item.get('question', ''), 'answer': item['answer'],
                'observation': item.get('observation', ''), 'delivery': item.get('delivery', 'chat'),
                '_order': (item.get('assessed_at') or row['created_at'], row['id'], index),
            })

    topics = []
    for records in groups.values():
        records.sort(key=lambda item: item.pop('_order'), reverse=True)
        latest = records[0]
        topics.append({
            **{key: latest[key] for key in ('subject', 'title', 'graph_id', 'point_id', 'status', 'course_id',
                                           'stage_id', 'subject_id', 'assessed_at')},
            'status_label': STATUSES[latest['status']], 'attempt_count': len(records), 'recent_evidence': records[:5],
        })
    topics.sort(key=lambda item: (item['assessed_at'] or '', item['title']), reverse=True)
    return {'topics': topics}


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
        'topics': [{**{key: item[key] for key in ('title', 'point_id', 'status_label', 'assessed_at', 'attempt_count')},
                    'observation': item['recent_evidence'][0]['observation'][:220]} for item in topics[:10]],
    }}
