"""Shared visual contracts. Only validated declarative data reaches the renderer."""
import re
from uuid import uuid4

from .. import interactive_scene, matrix_demo
from .registry import Tool, parameters


_SUGGESTIONS = (
    (r'思维导图|知识(?:框架|梳理|脉络)|概念树|mind ?map', 'draw_mindmap', '梳理层次与分支'),
    (r'黎曼和|矩形(?:和|逼近)|积分.*细分', 'draw_riemann_sum', '调整分割，比较近似值'),
    (r'流程图|时序图|调用链|状态转移图|步骤关系', 'draw_diagram', '表示过程、顺序或依赖'),
    (matrix_demo.RELEVANT.pattern+r'|逆矩阵|求逆|极大无关组|二次型.*矩阵', matrix_demo.TOOL, '按原矩阵精确计算行列式、非零子式与逐步消元'),
    (r'互动|交互|滑[杆块]|实验台|调参|改变参数|参数.*影响', 'model_lab', '改变单个参数，对比图形和数值'),
    (r'动画|动起来|运动轨迹|随时间|动态演示|动点|行波', 'animate_scene', '通过播放和暂停观察连续变化'),
    (r'线性变换|面积倍率', 'model_lab', '观察单位正方形变换前后的面积与方向'),
    (r'三角形|几何|向量|投影|四边形|圆心|点与直线|坐标变换', 'draw_geometry', '呈现位置与方向关系'),
    (r'函数图[象像]|曲线|抛物线|单调性|函数.*零点|画.*函数|正弦|余弦', 'draw_function', '对照解析式和图像'),
)


def mindmap(spec):
    markdown=spec.get('markdown')
    if not isinstance(markdown,str) or not 1<=len(markdown)<=6000: raise ValueError('思维导图内容无效。')
    if len(markdown.splitlines())>100: raise ValueError('思维导图节点过多。')
    if not re.match(r'^\s*# ',markdown): raise ValueError('思维导图需以一级标题开始。')
    if re.search(r'<|>|!\[|\]\s*\(|\]\s*\[|^\s*\[[^\]]+\]:|https?\s*:|javascript\s*:|data\s*:|<!--|^\s*---|```',markdown,re.I|re.M): raise ValueError('思维导图仅支持标题和列表，不支持HTML、链接、图片或配置。')
    return spec


def diagram(spec):
    code=spec.get('diagram')
    if not isinstance(code,str) or not 1<=len(code)<=3500: raise ValueError('流程图内容无效。')
    if not re.match(r'^\s*(flowchart\s+(?:TD|TB|BT|LR|RL)|graph\s+(?:TD|TB|BT|LR|RL)|sequenceDiagram|mindmap)\b',code): raise ValueError('暂支持流程图、时序图和思维导图。')
    if re.search(r'%%\{|^\s*---|\bclick\b|https?\s*:|javascript\s*:|data\s*:|<\s*[a-z!/]|\b(?:href|src)\s*=|\b(?:init|config)\s*:',code,re.I|re.M): raise ValueError('流程图不能包含外链、HTML或配置指令。')
    return spec


def plot(spec):
    name=spec['tool']
    clean=dict(spec)
    clean['expression'] = interactive_scene.expression(spec.get('expression'), {'x'}, 200)
    clean.update(interactive_scene.bounds(spec, y_min=-2))
    if name=='draw_riemann_sum':
        for key in ('a','b'):
            interactive_scene.number(spec.get(key))
        if not clean['x_min']<=spec['a']<spec['b']<=clean['x_max']: raise ValueError('积分区间需递增并位于显示范围内。')
        count=spec.get('rectangles',8);sampling=spec.get('sampling','right')
        if type(count) is not int or not 2<=count<=200 or sampling not in ('left','right','middle'): raise ValueError('黎曼和参数无效。')
        clean.update(rectangles=count,sampling=sampling)
    return clean


def install(registry):
    def add(name,engine,fields,required,validator,description):
        def handle(args,service):
            data=validator(dict(args,tool=name))
            return dict(data,id=str(uuid4()),engine=engine,status='validated')
        props=dict(title=dict(type='string',maxLength=120),caption=dict(type='string',maxLength=500),**fields)
        rules=tuple((i,pattern,reason) for i,(pattern,k,reason) in enumerate(_SUGGESTIONS) if k==name)
        registry.register(Tool(name,description,parameters(props,['title','caption',*required]),
                               handle,renderer=engine,rules=rules))

    bounds={k:{'type':'number'} for k in interactive_scene.BOUNDS}
    curve=dict(bounds,expression=dict(type='string',maxLength=200))
    add(matrix_demo.TOOL,'SymPy',dict(matrix=matrix_demo.SCHEMA,
        method=dict(type='string',enum=['expand','reduce','minor','diagonal']),
        axis=dict(type='integer')),['matrix'],matrix_demo.validate,
        '矩阵原题分步推导，可指定 method 为 expand、reduce、minor 或 diagonal')
    add('draw_function','JSXGraph',curve,['expression'],plot,'函数图像，expression 如 x^2-1，乘号写 *')
    add('draw_riemann_sum','JSXGraph',dict(curve,a=dict(type='number'),b=dict(type='number'),
        rectangles=dict(type='integer',minimum=2,maximum=200),
        sampling=dict(type='string',enum=['left','right','middle'])),
        ['expression','a','b'],plot,'黎曼和，用 expression、a、b 指定函数和区间')
    add('draw_diagram','Mermaid',dict(diagram=dict(type='string',maxLength=3500)),
        ['diagram'],diagram,'流程与依赖，diagram 为 Mermaid flowchart TD 等')
    add('draw_mindmap','Markmap',dict(markdown=dict(type='string',maxLength=6000)),
        ['markdown'],mindmap,'总结知识层次，markdown 用 # 标题和列表')
    descriptions={
        'model_lab':'可调参实验，preset 可选 linear_transform、parabola、traveling_wave',
        'animate_scene':'运动演示，objects 的 coords 用 t 表示时间',
        'draw_geometry':'几何关系，objects 如 [{"kind":"vector","coords":["0","0","2","1"]}]'}
    for name,engine in interactive_scene.TOOLS.items():
        add(name,engine,dict(bounds,**interactive_scene.fields()),[],interactive_scene.validate,descriptions[name])
