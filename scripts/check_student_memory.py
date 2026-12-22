"""Synthetic evaluation. Run from the project root. Network access only with --live."""
import argparse
from datetime import timedelta
from pathlib import Path
import sqlite3
import statistics
import sys
from time import perf_counter

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import chat_classroom as chat, drawing_tools, knowledge_graph, tutor, usage
from backend.student_memory import classroom, engine, reflection, retrieve


def sample():
    stamp = engine.now()
    state = chat.new_state()
    state['course'] = {'title':'线性代数','description':''}
    state['plan'] = {'nodes':[{'id':'n','status':'current','title':'行列式的性质'}]}
    statement = {'agent':'student','text':'我以后每门课都希望先看图，再自己推公式。'}
    trials = [dict(id=str(i), node_id='n',question=q,answer='不变',verdict='incorrect',
                   observation='交换两行后认为行列式的值不变。',assessed_at=(stamp+timedelta(seconds=i)).isoformat())
              for i,q in enumerate(['交换两行后，值从 2 变成几？','交换第三行和第一行，值从 5 变成几？'],1)]
    db = sqlite3.connect(':memory:')
    db.row_factory = sqlite3.Row
    engine.initialize(db)
    memory = engine.Engine(db,'synthetic')
    memory.observe(list(classroom.episodes('one',state,[statement],trials,stamp.isoformat())),configured=True)
    return memory


def live():
    if not tutor.configured():
        sys.exit('模型未配置。')
    memory = sample()
    batch = memory.claim()
    with usage.scope(agent='student_memory'):
        notes = reflection.reflect(tutor.call_tool,batch)
    memory.finish(batch,notes)
    state = chat.new_state()
    goal = '行列式的行变换与面积倍率'
    chat.event(state,'chat_message',{'text':'能给我一个可拖动的实验台看矩阵的行列式怎么影响面积吗？','recipient':'lecturer'})
    state['_student_memory'] = memory.cards()
    print('generated', [(c['kind'],c['text']) for c in memory.cards()])
    print('recalled', [n['kind'] for n in classroom.reference(state,goal).get('student_memory',{}).get('notes',[])])
    with usage.scope(agent='lecturer'):
        answer = chat.specialist(state,'lecturer',goal)
    visuals, warning = drawing_tools.prepare(answer['visuals'],drawing_tools.guidance(state,goal))
    print('lecture',answer['message'][:220])
    print('tools',[(v['tool'], v['title'],len(v.get('parameters',[]))) for v in visuals],warning)
    if not any(c['source']=='model' for c in memory.cards()) or not any(v['tool']=='model_lab' for v in visuals):
        sys.exit('未得到预期的归纳与可交互模型。')


def benchmark():
    cards = sample().cards()
    stamp = engine.now().isoformat()
    # Neighbouring topics, lexically similar distractors, and an English alias.
    for gid in knowledge_graph.TOPICS:
        graph=knowledge_graph.load(gid)
        for pid, point in graph['points'].items():
            if pid in ('determinantProperties','determinantTriangular'):
                continue
            for kind, text in [('difficulty','曾有困难'),('strategy','试过画图比较'),('strength','独立完成过一道题')]:
                cards.append(dict(kind=kind,source='model',confidence='低',subject=graph['title'],
                    topic=point['title'],text=point['title']+text,action='请先提问核实。',
                    graph=gid,point=pid,updated_at=stamp))
    for name, aliases in [('牛顿第二定律',['F=ma']),('哈希表',['HashMap']),('动量守恒',['碰撞问题'])]:
        cards.append(dict(kind='difficulty',source='model',confidence='低',subject='自由学习',
            topic=name,aliases=aliases,text=name+'的适用条件不熟悉',action='先问边界。',updated_at=stamp))
    target = '行列式的性质'
    scenarios = [('交换两行',target),('行变换化上三角',target),('行列式的行变换',target),
                 ('交换两列',target),('用行变换求逆矩阵','用行变换求逆矩阵'),
                 ('顶点式','顶点式与平移'),('抛物线的对称轴','顶点式与平移'),
                 ('按列展开','余子式与按行列展开'),('求特征向量','用零空间求特征向量'),
                 ('碰撞问题','动量守恒'),('Java HashMap','哈希表'),('F=ma','牛顿第二定律'),
                 ('天气现象',None),('如何写英文信',None),('宋词鉴赏',None),
                 ('细胞结构',None),('数据库事务',None),('你好',None)]
    times, passed = [], 0
    for query, expect in scenarios:
        focus = classroom.focus({},query)
        for _ in range(20):
            start = perf_counter()
            result = retrieve(cards,focus)
            times.append((perf_counter()-start)*1000)
        selected = result.get('student_memory',{}).get('notes',[])
        ok = (selected[0]['topic'] if selected else None)==expect
        if not ok:
            print('expected',expect,'got',[c['topic'] for c in selected])
        passed += int(ok)
        print(query,'PASS' if ok else 'FAIL',len(selected))
    print(f'{passed}/{len(scenarios)} cases. {len(cards)} cards, {len(times)} local retrievals, '
          f'median {statistics.median(times):.2f}ms, p95 {statistics.quantiles(times,n=100)[94]:.2f}ms')
    if passed!=len(scenarios):
        sys.exit(1)


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--live',action='store_true',help='使用已配置的模型发起两次请求，可能计费。')
    if parser.parse_args().live:
        live()
    else:
        benchmark()
