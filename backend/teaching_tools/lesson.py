"""Shared presentation policy: match the current task, preserve operands and respect assessment boundaries."""
import re
from uuid import uuid4

from .. import interactive_scene, matrix_demo, matrix_steps
from . import catalog


def available():
    return catalog.select(catalog.visual_names())


def engines():
    return {name:t.renderer for name,t in available().tools.items()}


TOOLS = engines()


def schema():
    # Original lessons use a single array for calls to several visual tools.
    tools=available().tools
    props={k:v for t in tools.values() for k,v in t.parameters['properties'].items()}
    props['tool']={'type':'string','enum':list(tools)}
    return {'type':'array','maxItems':3,'items':{
        'type':'object','properties':props,'required':['tool','title','caption'],
        'additionalProperties':False}}


def validate(items, *, granted=None):
    if not isinstance(items,list) or len(items)>3:
        raise ValueError('每次最多三张教学图。')
    tools=granted if granted is not None else available()
    result=[]
    for item in items:
        if not isinstance(item,dict):
            raise ValueError('绘图工具无效。')
        args=dict(item)
        name=args.pop('tool',None)
        if not isinstance(name,str) or name not in tools.tools or not tools.tools[name].renderer:
            raise ValueError('绘图工具无效。')
        result.append(tools.run(name,args))
    return result


_REQUESTED = re.compile(r'演示|画|绘制|可视化|思维导图|动画|交互|互动|实验台|流程图|时序图|用图|配图|图解|滑[块杆]')
_TEXT_ONLY = re.compile(r'(?:别|不要|不用|无需|不需(?:要)?|不想)(?:再|给我|用|看|做|任何|配|绘制|加)*'
                        r'(?:演示|工具|画|图|动画|实验台|互动|交互|可视化)|(?:^|[，。\s]|请|我想|希望)(?:只用文字|纯文字|仅文字|只要文字)')


def guidance(state, objective):
    request = (state.get('job') or {}).get('text', '')
    if state.get('pending_question'):
        return {'mode': 'none', 'reason': '测评待答，保留文字提示，避免配图代答'}
    text_only = bool(_TEXT_ONLY.search(request))
    result = {'mode': 'requested' if _REQUESTED.search(request) else 'auto'}
    result.update(available().suggest(request,objective))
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
                result={'mode':'followup','reference':{k:visual[k] for k in ('title','matrix','tool') if k in visual}}
                break
            if visual.get('tool') in interactive_scene.TOOLS and f"在「{visual['title']}」中" in request:
                result = {'mode': 'followup', 'reference': experiment_reference(visual)}
                break
    if text_only:
        return {'mode': 'none', 'reason': '本轮尊重学生指定的文字讲解',
                **({'reference': result['reference']} if 'reference' in result else {})}
    if state.get('exam_lesson') and stem:
        result['exam_stem']=stem
        result['original_walkthrough']=bool(walkthrough)
    elif result.get('matrix'):
        for source in (request,objective):
            if matrix_demo.extract(source)==result['matrix'] and matrix_steps.plan(source):
                result['exam_stem']=source
                break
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


def prepare(items, guidance, *, granted=None):
    """Drop invalid tool calls independently so one bad diagram never hides a sound explanation."""
    if guidance['mode'] == 'none':
        return [], None
    granted = available() if granted is None else granted
    if matrix_demo.TOOL not in granted.tools:
        guidance = {'mode':guidance['mode']}
    error=None
    if not isinstance(items, list) or len(items) > 3:
        items=[]
        error='配图列表格式无效，已保留文字讲解。'
    stem=guidance.get('exam_stem')
    supplied=next((v for v in items if isinstance(v,dict) and v.get('tool')==matrix_demo.TOOL),{})
    if stem and (supplied or guidance.get('matrix') or guidance.get('original_walkthrough')):
        # The task is authoritative. An operand alone does not identify the operation.
        rows=matrix_demo.extract(stem)
        title=supplied.get('title','')
        inferred,axis=matrix_demo.preference(guidance.get('explanation','')+' '+(title if isinstance(title,str) else ''))
        method=guidance.get('method') or supplied.get('method') or inferred
        if method not in ('expand','reduce','minor','diagonal'): method=None
        if guidance.get('axis') is not None: axis=guidance['axis']
        steps=matrix_steps.plan(stem,method,axis)
        if steps is not None:
            others=[v for v in items if not isinstance(v,dict) or v.get('tool')!=matrix_demo.TOOL]
            rest,warning=prepare(others[:2] if steps else others,{'mode':'auto'},granted=granted)
            if not steps:
                return rest,warning or ('暂时无法根据原题验证演示步骤，已保留文字讲解。' if supplied else None)
            demo=dict(tool=matrix_demo.TOOL,id=str(uuid4()),engine=TOOLS[matrix_demo.TOOL],
                      status='validated',title='原题推导',caption='从题设出发，逐步推到所求结论。',
                      demo=dict(steps=steps,version=matrix_steps.VERSION,method=method or 'expand'))
            if rows:
                demo['matrix']=rows
                if len(rows)==len(rows[0]) and steps[0]['title']=='从秩的条件出发':
                    demo['demo']['expansion']=matrix_demo.expansion(matrix_demo.parse(rows)[0],axis)
            return [demo,*rest],warning
        guidance={**guidance,'matrix':rows}
    if guidance.get('matrix'):
        # Never let the generated values replace the question's operands.
        spec=matrix_demo.request(guidance['matrix'])
        title=supplied.get('title','')
        inferred,axis=matrix_demo.preference(guidance.get('explanation','')+' '+(title if isinstance(title,str) else ''))
        method=guidance.get('method') or supplied.get('method') or inferred
        if method in ('expand','reduce','minor','diagonal'):
            spec['method']=method
            if method=='expand':
                position=guidance.get('axis') if guidance.get('axis') is not None else axis
                if position is not None: spec['axis']=position
            spec['caption']='按上一步、下一步查看本轮计算。'
        items=[spec,*[v for v in items if not isinstance(v,dict) or v.get('tool')!=matrix_demo.TOOL][:2]]
    valid = []
    for item in items:
        try:
            valid.extend(validate([item],granted=granted))
        except (ValueError, ArithmeticError, TypeError, RecursionError):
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
