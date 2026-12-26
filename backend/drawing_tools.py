"""Validated calls to the lecturer’s client-side visualization tools."""
import re
from uuid import uuid4

from . import interactive_scene, matrix_demo

TOOLS = {matrix_demo.TOOL:'SymPy','draw_function': 'JSXGraph', 'draw_riemann_sum': 'JSXGraph', 'draw_diagram': 'Mermaid',
         'draw_mindmap': 'Markmap', **interactive_scene.TOOLS}


_PLOT_FIELDS = {'expression', *interactive_scene.BOUNDS}
_SPECIFIC_FIELDS = {
    'draw_function': _PLOT_FIELDS,
    'draw_riemann_sum': _PLOT_FIELDS | {'rectangles', 'sampling', 'a', 'b'},
    'draw_diagram': {'diagram'},
    'draw_mindmap': {'markdown'},
}


def schema():
    limits = {'title': 120, 'caption': 500, 'expression': 200, 'diagram': 3500, 'markdown': 6000}
    props = {k: {'type': 'string', 'maxLength': n} for k, n in limits.items()}
    props.update(interactive_scene.fields())
    props['matrix']=matrix_demo.SCHEMA
    props['method']={'type':'string','enum':['expand','reduce','minor','diagonal']}
    props['tool'] = {'type': 'string', 'enum': list(TOOLS)}
    for key in (*interactive_scene.BOUNDS, 'a', 'b'):
        props[key] = {'type': 'number'}
    props['rectangles'] = {'type': 'integer', 'minimum': 2, 'maximum': 200}
    props['sampling'] = {'type': 'string', 'enum': ['left', 'right', 'middle']}
    return {'type': 'array', 'maxItems': 3, 'items': {
        'type': 'object', 'properties': props, 'required': ['tool', 'title', 'caption'],
        'additionalProperties': False,
    }}


def validate(items):
    if not isinstance(items,list) or len(items)>3: raise ValueError('每次最多三张教学图。')
    result=[]
    for spec in items:
        if not isinstance(spec,dict) or not isinstance(spec.get('tool'),str) or spec['tool'] not in TOOLS: raise ValueError('绘图工具无效。')
        name=spec['tool']
        if name in _SPECIFIC_FIELDS and set(spec) - {'tool', 'title', 'caption'} - _SPECIFIC_FIELDS[name]:
            raise ValueError('绘图参数包含未知字段。')
        for key,limit in [('title',120),('caption',500)]:
            if not isinstance(spec.get(key),str) or not spec[key].strip() or len(spec[key])>limit: raise ValueError('绘图说明格式无效。')
        clean=dict(spec)
        if name == matrix_demo.TOOL:
            clean = matrix_demo.validate(spec)
        elif name in interactive_scene.TOOLS:
            clean = interactive_scene.validate(spec)
        elif name=='draw_mindmap':
            markdown=spec.get('markdown')
            if not isinstance(markdown,str) or not 1<=len(markdown)<=6000: raise ValueError('思维导图内容无效。')
            if len(markdown.splitlines())>100: raise ValueError('思维导图节点过多。')
            if not re.match(r'^\s*# ',markdown): raise ValueError('思维导图需以一级标题开始。')
            if re.search(r'<|>|!\[|\]\s*\(|\]\s*\[|^\s*\[[^\]]+\]:|https?\s*:|javascript\s*:|data\s*:|<!--|^\s*---|```',markdown,re.I|re.M): raise ValueError('思维导图仅支持标题和列表，不支持HTML、链接、图片或配置。')
        elif name=='draw_diagram':
            code=spec.get('diagram')
            if not isinstance(code,str) or not 1<=len(code)<=3500: raise ValueError('流程图内容无效。')
            if not re.match(r'^\s*(flowchart\s+(?:TD|TB|BT|LR|RL)|graph\s+(?:TD|TB|BT|LR|RL)|sequenceDiagram|mindmap)\b',code): raise ValueError('暂支持流程图、时序图和思维导图。')
            if re.search(r'%%\{|^\s*---|\bclick\b|https?\s*:|javascript\s*:|data\s*:|<\s*[a-z!/]|\b(?:href|src)\s*=|\b(?:init|config)\s*:',code,re.I|re.M): raise ValueError('流程图不能包含外链、HTML或配置指令。')
        else:
            clean['expression'] = interactive_scene.expression(spec.get('expression'), {'x'}, 200)
            clean.update(interactive_scene.bounds(spec, y_min=-2))
            if name=='draw_riemann_sum':
                for key in ('a','b'):
                    interactive_scene.number(spec.get(key))
                if not clean['x_min']<=spec['a']<spec['b']<=clean['x_max']: raise ValueError('积分区间需递增并位于显示范围内。')
                count=spec.get('rectangles',8);sampling=spec.get('sampling','right')
                if type(count) is not int or not 2<=count<=200 or sampling not in ('left','right','middle'): raise ValueError('黎曼和参数无效。')
                clean.update(rectangles=count,sampling=sampling)
        clean.update(id=str(uuid4()),engine=TOOLS[name],status='validated')
        result.append(clean)
    return result


# Suggest a medium for the current learning problem. The lecturer still decides what to show.
_SUGGESTIONS = (
    (r'思维导图|知识(?:框架|梳理|脉络)|概念树|mind ?map', 'draw_mindmap', '梳理层次与分支'),
    (r'黎曼和|矩形(?:和|逼近)|积分.*细分', 'draw_riemann_sum', '调整分割，比较近似值'),
    (r'流程图|时序图|调用链|状态转移图|步骤关系', 'draw_diagram', '表示过程、顺序或依赖'),
    (matrix_demo.RELEVANT.pattern, matrix_demo.TOOL, '按原矩阵精确计算行列式、非零子式与逐步消元'),
    (r'互动|交互|滑[杆块]|实验台|调参|改变参数|参数.*影响', 'model_lab', '改变单个参数，对比图形和数值'),
    (r'动画|动起来|运动轨迹|随时间|动态演示|动点|行波', 'animate_scene', '通过播放和暂停观察连续变化'),
    (r'线性变换|面积倍率', 'model_lab', '观察单位正方形变换前后的面积与方向'),
    (r'三角形|几何|向量|投影|四边形|圆心|点与直线|坐标变换', 'draw_geometry', '呈现位置与方向关系'),
    (r'函数图[象像]|曲线|抛物线|单调性|函数.*零点|画.*函数|正弦|余弦', 'draw_function', '对照解析式和图像'),
)
_REQUESTED = re.compile(r'演示|画|绘制|可视化|思维导图|动画|交互|互动|实验台|流程图|时序图|用图|配图|图解|滑[块杆]')
_TEXT_ONLY = re.compile(r'(?:别|不要|不用|无需|不需(?:要)?|不想)(?:再|给我|用|看|做|任何|配|绘制|加)*'
                        r'(?:演示|工具|画|图|动画|实验台|互动|交互|可视化)|(?:^|[，。\s]|请|我想|希望)(?:只用文字|纯文字|仅文字|只要文字)')


def guidance(state, objective):
    request = (state.get('job') or {}).get('text', '')
    if state.get('pending_question'):
        return {'mode': 'none', 'reason': '测评待答，保留文字提示，避免配图代答'}
    text_only = bool(_TEXT_ONLY.search(request))
    result = {'mode': 'requested' if _REQUESTED.search(request) else 'auto'}
    for text in (request, objective):
        for pattern, name, reason in _SUGGESTIONS:
            if re.search(pattern, text, re.I):
                result.update(suggestion=name, reason=reason)
                break
        if 'suggestion' in result:
            break
    if not text_only:
        brief=state.get('study_brief') or {}
        stem=(brief.get('source') or {}).get('stem','')
        walkthrough=state.get('exam_lesson') and (state.get('job') or {}).get('intent')=='explain_exam'
        if walkthrough and matrix_demo.RELEVANT.search(stem+' '+objective):
            rows=matrix_demo.extract(stem)
        elif result.get('suggestion')==matrix_demo.TOOL or re.search('矩阵|消元|行变换',request):
            rows=matrix_demo.extract(request) or matrix_demo.extract(objective)
            if not rows and state.get('exam_lesson') and re.search('演示|原题|这道题|这个矩阵',request):
                rows=matrix_demo.extract(stem)
        else:
            rows=None
        if rows:
            result.update(suggestion=matrix_demo.TOOL,matrix=rows,reason='已绑定题面矩阵，展示精确计算结果，讲清如何操作。')
    recent = [v for message in state.get('messages', [])[-24:] if message.get('agent') == 'lecturer'
              for v in (message.get('visuals') or []) if isinstance(v, dict) and v.get('title')]
    if not text_only:
        last=next((m for m in reversed(state.get('messages',[])) if m.get('agent')=='lecturer'
                   and m.get('status') not in ('pending','cancelled') and m.get('kind')!='handoff'),{})
        previous=next((v for v in last.get('visuals') or [] if v.get('tool')==matrix_demo.TOOL),None)
        change=re.search(r'换.{0,6}(?:法|思路|方式|解|做)|另.{0,5}(?:法|思路|解)|其他解法|别的解法|不同方法|换一种$',request)
        method,axis=matrix_demo.preference(request)
        if change or method:
            rows=matrix_demo.extract(request) or result.get('matrix') or matrix_demo.extract(stem)
            if not rows and previous and (change or re.search('矩阵|行列式|消元|展开|子式',request)):
                rows=previous.get('matrix')
            if rows:
                if not method and change:
                    old=((previous or {}).get('demo') or {}).get('method') or matrix_demo.preference(last.get('text',''))[0] or 'expand'
                    method='reduce' if old!='reduce' else ('expand' if len(rows)==len(rows[0]) else 'minor')
                result.update(matrix=rows,suggestion=matrix_demo.TOOL,method=method,axis=axis,
                              reason='本轮必须使用指定解法，文字和演示一致。expand 为行列式展开，reduce 为行消元，minor 为非零子式，diagonal 为二阶或三阶对角线法。')
    if recent:
        result['recent_titles'] = [v['title'] for v in recent[-2:]]
    # The student's explicit “带入提问” draft supplies measurements, never raw UI telemetry.
    # Restore only the matching model so the lecturer can interpret its variables and units.
    if '当前数据为' in request:
        for visual in reversed(recent):
            if visual.get('tool')==matrix_demo.TOOL and f"在「{visual['title']}」中" in request:
                result={'mode':'followup','reference':{k:visual[k] for k in ('title','matrix','tool')}}
                break
            if visual.get('tool') in interactive_scene.TOOLS and f"在「{visual['title']}」中" in request:
                result = {'mode': 'followup', 'reference': experiment_reference(visual)}
                break
    if text_only:
        return {'mode': 'none', 'reason': '本轮尊重学生指定的文字讲解',
                **({'reference': result['reference']} if 'reference' in result else {})}
    return result


def experiment_reference(visual):
    reference = {key: visual[key] for key in ('title', 'preset', 'tool', 'duration') if key in visual}
    reference['parameters'] = {p['name']: p['label'] for p in visual.get('parameters', [])}
    reference['readouts'] = visual.get('readouts', [])
    reference['objects'] = []
    budget = 900
    for obj in visual.get('objects', []):
        budget -= sum(map(len, obj['coords']))
        if budget < 0:
            reference['partial'] = True
            break
        reference['objects'].append({k: obj[k] for k in ('kind', 'coords', 'label') if k in obj})
    return reference


def prepare(items, guidance):
    """Drop invalid tool calls independently so one bad diagram never hides a sound explanation."""
    if guidance['mode'] == 'none':
        return [], None
    error=None
    if not isinstance(items, list) or len(items) > 3:
        items=[]
        error='配图列表格式无效，已保留文字讲解。'
    if guidance.get('matrix'):
        # Never let the generated values replace the question's operands.
        supplied=next((v for v in items if isinstance(v,dict) and v.get('tool')==matrix_demo.TOOL),{})
        spec=matrix_demo.request(guidance['matrix'])
        title=supplied.get('title','')
        inferred,axis=matrix_demo.preference(guidance.get('explanation','')+' '+(title if isinstance(title,str) else ''))
        method=guidance.get('method') or supplied.get('method') or inferred
        if method in ('expand','reduce','minor','diagonal'):
            spec['method']=method
            if method=='expand':
                spec['axis']=guidance.get('axis') if guidance.get('axis') is not None else axis
            spec['caption']='按上一步、下一步查看本轮计算。'
        items=[spec,*[v for v in items if not isinstance(v,dict) or v.get('tool')!=matrix_demo.TOOL][:2]]
    valid = []
    for item in items:
        try:
            valid.extend(validate([item]))
        except ValueError:
            continue
    if len(valid) != len(items):
        return valid, '部分配图未通过校验，已保留文字讲解和可用的图。可以请老师简化或重画。'
    return valid, error


def public_text(visuals):
    """Include learner-facing labels in the course scope check alongside the explanation."""
    for visual in visuals:
        for field in ('title', 'caption', 'diagram', 'markdown'):
            if field in visual:
                yield visual[field]
        for field in ('parameters', 'objects', 'readouts'):
            for item in visual.get(field, []):
                if item.get('label'):
                    yield item['label']
