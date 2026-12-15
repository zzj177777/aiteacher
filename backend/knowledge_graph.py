"""Read the same subject graphs that the frontend renders."""
from functools import lru_cache
import json
from pathlib import Path
import re

DIRECTORY = Path(__file__).with_name('resources') / 'knowledge_graphs'
TOPICS = {
    'linear-algebra': ('线性代数', '行列式', '矩阵与', '逆矩阵', '伴随矩阵', '高斯消元', '化上三角', '线性方程组',
                       '线性无关', '向量组', '基础解系', '特征值', '特征向量', '二次型', '正交对角化'),
    'quadratic-function': ('二次函数', '抛物线', '顶点式', '韦达定理'),
}
ALIASES = {
    'linear-algebra': {
        'determinantTriangular': ('化上三角', '化为上三角', '三角化', '上三角行列式'),
        'determinantProperties': ('换行变号', '行列式的行变换', '行列式的性质'),
        'determinant2x2': ('二阶行列式',),
        'cofactor': ('余子式', '按行展开', '按列展开'),
        'inverse': ('求逆矩阵', '行变换求逆'),
        'adjugateInverse': ('伴随矩阵求逆', '伴随矩阵法'),
        'eigen': ('特征值和特征向量',),
        'characteristic': ('特征方程', '特征多项式'),
        'homogeneous': ('基础解系',),
        'rankConsistency': ('增广矩阵的秩',),
    },
    'quadratic-function': {
        'definition': ('二次函数定义',), 'vertex': ('顶点式', '抛物线平移'),
        'parabola': ('抛物线开口', '基本抛物线'), 'properties': ('二次函数增减性',),
        'zeros': ('抛物线与横轴交点', '二次函数零点'),
    },
}

ALIASES['linear-algebra'].update({
    'determinantProperties': (*ALIASES['linear-algebra']['determinantProperties'], '交换两行', '交换两列', '行列式变号', '倍加变换', '提取公因子'),
    'rank': ('矩阵的秩', '矩阵秩', '求秩'),
    'matrix': ('矩阵相乘', '矩阵的乘法'),
    'independence': ('线性相关与无关', '线性相关性'),
    'elimination': ('高斯消元', '初等行变换'),
    'eigenspace': ('求特征向量',),
    'characteristic': ('特征方程', '特征多项式', '求特征值'),
})
ALIASES['quadratic-function'].update({
    'vertex': ('顶点式', '抛物线平移', '抛物线对称轴', '抛物线的对称轴', '求对称轴', '顶点坐标'),
    'sign': ('判断abc的符号','判断系数符号','图象判断系数','图像判断系数','从图像判断正负'),
    'zeros': ('抛物线与横轴交点', '二次函数零点', '抛物线与x轴交点', '抛物线与x轴的交点', '抛物线的零点'),
})

GUIDANCE = (
    '知识图谱是教研参考资料，优先参考相关节点、目标和先修，再遵守学生选择的范围。'
    '仅在目标需要时纳入先修，覆盖不完整时可使用课内常规知识。'
    '资料本身与学生学习证据分开，不能用它判定掌握。'
)
PROFILE_GUIDANCE = '学习档案来自过去的作答，仅作安排参考。单题结果不代表长期掌握，历史证据不足时先测再安排。'


@lru_cache
def load(graph_id):
    if graph_id not in TOPICS:
        return None
    with (DIRECTORY / (graph_id + '.json')).open(encoding='utf-8') as stream:
        return json.load(stream)


def _text(value):
    return value if isinstance(value, str) else ''


def _normalize(value):
    value = re.sub(r'按第[一二三四五六七八九十0-9]+([行列])展开', r'按\1展开', _text(value))
    return re.sub(r'[\s，、。·：:（）()]+', '', _text(value).lower())


def match_point(graph, *phrases):
    points = graph['points']
    aliases = ALIASES.get(graph['id'], {})
    for phrase in phrases:
        query = _normalize(phrase)
        scores = []
        for point_id, item in points.items():
            terms = (item['title'], *aliases.get(point_id, ()))
            score = max((len(term) + (100 if term == query else 0)
                         for term in map(_normalize, terms) if len(term) >= 2 and term in query), default=0)
            if score:
                scores.append((score, point_id))
        scores.sort(reverse=True)
        if scores and (len(scores) == 1 or scores[0][0] > scores[1][0]):
            return scores[0][1]
    return None


def find(state, objective=''):
    school = state.get('school_context') or {}
    if school.get('subject_id') not in (None, '', 'math'):
        return None
    stage = school.get('stage_id')
    course = state.get('course') or {}
    section = state.get('section') or {}
    profile = state.get('profile') or {}
    profile_intake = profile.get('intake') or {}
    pending = state.get('pending_question') or {}
    job = state.get('job') or {}
    node = next((item for item in (state.get('plan') or {}).get('nodes', []) if item.get('status') == 'current'), {})
    # Anchor explicitly named courses first. For an open subject use the current
    # task and learning goal. A student's answer cannot switch the graph.
    scopes = [
        course.get('title'),
        ' '.join(map(_text, (objective, pending.get('objective'), section.get('title'), node.get('title')))),
        ' '.join(map(_text, (profile.get('goal'), profile_intake.get('topic'),
                            job.get('text') if job.get('route') != 'assessment_answer' else ''))),
    ]
    allowed = ('quadratic-function',) if stage in ('junior', 'senior') else (
        () if stage == 'primary' else tuple(TOPICS))
    for assigned in (pending.get('topic'), state.get('study_target'), node.get('topic'), section.get('topic')):
        if assigned and assigned.get('graph_id') in allowed:
            return load(assigned['graph_id'])
    for scope in scopes:
        scope = _normalize(scope)
        matches = [key for key in allowed if any(_normalize(term) in scope for term in TOPICS[key])
                   or match_point(load(key), scope)]
        if len(matches) == 1:
            return load(matches[0])
    return None


def binding(state, graph):
    node = next((n for n in (state.get('plan') or {}).get('nodes', []) if n.get('status') == 'current'), {})
    for topic in ((state.get('pending_question') or {}).get('topic'), state.get('study_target'),
                  node.get('topic'), (state.get('section') or {}).get('topic')):
        if topic and topic.get('graph_id') == graph['id'] and topic.get('point_id') in graph['points']:
            return topic['point_id']


def reference(state, objective='', *, overview=False):
    graph = find(state, objective)
    if not graph:
        return {}
    points = graph['points']
    focus_id = binding(state, graph) or match_point(graph, objective, (state.get('pending_question') or {}).get('objective'),
                           (state.get('section') or {}).get('title'), (state.get('profile') or {}).get('goal'),
                           (state.get('job') or {}).get('text') if (state.get('job') or {}).get('route') != 'assessment_answer' else '')
    focus_ids = [focus_id, *points[focus_id]['requires']] if focus_id else []
    suggested = candidates(graph,objective) if not focus_id and not overview else []
    include = set(points) if overview else set(focus_ids or suggested)
    return {'knowledge_graph': {
        'id': graph['id'], 'title': graph['title'], 'usage': GUIDANCE,
        'candidates':suggested,
        'chapters':[group['label'] for group in graph['groups']] if not include else [],
        'groups': [{'title': group['label'], 'points': [
            {'id': item_id, 'title': point['title'], 'requires': point['requires']}
            for item_id, point in points.items() if item_id in include and point['group'] == group['id']
        ]} for group in graph['groups'] if any(points[k]['group'] == group['id'] for k in include)],
        'focus': [{'id': item_id, 'title': points[item_id]['title'],
                   'concept': points[item_id]['concept'], 'common_mistake': points[item_id]['mistake']}
                  for item_id in focus_ids],
    }}


def evidence_topic(state, objective, question='', *, allow_question=True, selected=None):
    graph = find(state, objective)
    school = state.get('school_context') or {}
    course = state.get('course') or {}
    topic = {'objective': _text(objective)[:250],
             'subject': graph['title'] if graph else (school.get('subject_label') or course.get('title') or '自由学习')}
    if graph:
        topic['graph_id'] = graph['id']
        point_id = binding(state, graph) or match_point(graph, objective, question if allow_question else '')
        if not point_id and selected in graph['points']:
            point_id = selected
        if point_id:
            topic['point_id'] = point_id
            topic['point_title'] = graph['points'][point_id]['title']
    return topic


def candidates(graph, text, limit=5):
    """Retrieve a bounded list from labels, explanations and prerequisite neighbours."""
    query = _normalize(text)
    if not query:
        return []
    def tokens(s):
        s = _normalize(s)
        return {s[i:i+2] for i in range(len(s)-1)}
    terms = tokens(query)
    ranked = {}
    for pid,point in graph['points'].items():
        label = tokens(point['title'] + point['subtitle'])
        score = 4*len(terms & label) + len(terms & tokens(point['concept']))
        if score:
            ranked[pid] = score
    for pid,score in list(ranked.items()):
        for requires in graph['points'][pid]['requires']:
            ranked[requires] = max(ranked.get(requires,0),score/4)
    return sorted(ranked,key=ranked.get,reverse=True)[:limit]
