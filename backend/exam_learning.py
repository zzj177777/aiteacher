"""Launch one targeted classroom and collect evidence for the actual step being tested."""
from uuid import uuid4

from . import courses, exam_bank, knowledge_graph as kg, practice, quality


def plan(db, lid, goal, profile):
    item=exam_bank.locate(db,lid,goal.paper_id,goal.item_id)
    exam_bank.current(item,goal.item_revision)
    if not exam_bank.usable(item):
        raise ValueError('此题需要先核对答案或补全信息。')
    a=item['analysis']
    graph=kg.load(item['graph'])
    def topic(point):
        value=dict(subject=item['subject'], objective=a['focus'],graph_id=None,point_id=None,point_title=None)
        if graph and point in graph['points']:
            value.update(graph_id=item['graph'],point_id=point,point_title=graph['points'][point]['title'])
            quality.require_available(db,value)
        return value
    target=topic(a['main'])
    history={t['point_id']:t['status'] for t in profile if t['graph_id']==item['graph'] and t['point_id']}
    queue=[]
    for step in a['steps']:
        point=step['point'] or a['main']
        queue.append(dict(topic=topic(point),probe=step['probe'],criterion=step['criterion'],
                          status=history.get(point,'')))
    # Review past problems first, but keep order within each tier.
    queue.sort(key=lambda s:0 if s['status'] in ('needs_practice','uncertain') else 2 if s['status']=='stable' else 1)
    brief=dict(mode='exam', self_report=item['mark'],source=dict(number=item['label'],stem=item['stem'],
        figure=item['figure'],choices=item['choices']),planning=dict(objective=a['focus'],prerequisites=a['prerequisites']),
        lesson=dict(outline=[s['action'] for s in a['steps']],common_pitfalls=[s['pitfall'] for s in a['steps']]),
        assessment=dict(variation=a['variation'],rubric=a['rubric']),references=item.get('references',[]),
        bank=dict(paper_id=goal.paper_id,item_id=item['id'],revision=item['revision']))
    if goal.mode=='exam_lesson':
        brief['mode']='exam_lesson'
        brief['source'].update(approved=item['approved'],checked=item['check']['status']=='pass')
        brief['lesson'].update(kind=a['kind'], signals=a['signals'], key=a['key'],
                               methods=a['methods'], answer=a['answer'])
    return target,brief,queue


def ask(state):
    from .chat_classroom import message, current_node
    route=state['exam_route']
    if not route['queue']:
        state['study_target']=route['target']
        state['active_agent']='lecturer'
        observations=[e for e in state['evidence'] if e.get('exam_item')==state['study_brief']['bank']['item_id']]
        revisit=list(dict.fromkeys(e['topic'].get('point_title') or e['topic']['objective']
                    for e in observations if e['verdict']!='correct' or e.get('assisted')))
        conclusion='建议再练习'+'、'.join(revisit)+'。' if revisit else '本轮独立作答的步骤均通过。'
        message(state,'lecturer','分步检查结束。'+conclusion+'可以换一道变式验证迁移，或告诉我还想复习哪一步。',status='local')
        return
    step=route['queue'].pop(0)
    topic=step['topic']
    state['study_target']=topic
    qid=str(uuid4())
    title=topic.get('point_title') or topic['objective']
    text=step['probe']
    state['pending_question']=dict(id=qid,question=text,objective=title,topic=topic,
        node_id=current_node(state)['id'],asked_at=courses.now(),rubric=step['criterion'],exam_probe=True)
    state['active_agent']='assessment'
    message(state,'assessment',f"分步诊断 {route['total']-len(route['queue'])}/{route['total']} · {title}\n\n"+text,
            status='local',question_id=qid)


def advance(state, verdict):
    from .chat_classroom import message
    state['evidence'][-1]['exam_item']=state['study_brief']['bank']['item_id']
    if verdict=='correct':
        ask(state)
    elif verdict in ('incorrect','partial') and state['study_target'].get('point_id'):
        message(state,'lecturer','先补这一小步，再用一道新题验证。',status='local')
        practice.teach(state)
        practice.ask(state,True)
        state['pending_question']['exam_retry']=True
    else:
        return False
    return True
