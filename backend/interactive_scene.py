"""Validate a bounded, declarative math scene. No generated code runs on the server."""
import ast
import math
import re
from . import teaching_presets

TOOLS = {'draw_geometry': 'SVG', 'animate_scene': 'SVG', 'model_lab': 'SVG'}
COLORS = ('blue', 'green', 'orange', 'purple', 'red')
ARITY = {'point': 2, 'segment': 4, 'vector': 4, 'circle': 3, 'polygon': None, 'curve': 1}
PARAMETERS = ('a', 'b', 'c', 'd')
FUNCTIONS = {'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'exp', 'log', 'sqrt', 'abs'}
BOUNDS = ('x_min', 'x_max', 'y_min', 'y_max')


def fields():
    def array(count, props, required):
        return {'type': 'array', 'maxItems': count, 'items': {
            'type': 'object', 'properties': props, 'required': required, 'additionalProperties': False}}

    label = {'type': 'string', 'maxLength': 32}
    expression = {'type': 'string', 'maxLength': 120}
    return {
        'preset': {'type': 'string', 'enum': list(teaching_presets.PRESETS)},
        'duration': {'type': 'number', 'minimum': 1, 'maximum': 30},
        'parameters': array(4, {
            'name': {'type': 'string', 'enum': list(PARAMETERS)}, 'label': label,
            **{k: {'type': 'number'} for k in ('min', 'max', 'step', 'value')},
        }, ['name', 'min', 'max', 'value']),
        'objects': array(20, {
            'kind': {'type': 'string', 'enum': list(ARITY)},
            'coords': {'type': 'array', 'minItems': 1, 'maxItems': 24, 'items': expression},
            'color': {'type': 'string', 'enum': list(COLORS)}, 'label': label,
        }, ['kind', 'coords']),
        'readouts': array(6, {'label': label, 'expression': expression}, ['label', 'expression']),
    }


def number(value):
    if type(value) not in (int, float) or not -10000 <= value <= 10000:
        raise ValueError('数值须在 -10000 至 10000 之间。')
    return value


def check_span(low, high):
    if not 0.000001 < high - low <= 10000:
        raise ValueError('数值范围过小、过大或顺序无效。')


def bounds(spec, y_min=-5):
    limits = {key: number(spec.get(key, default)) for key, default in zip(BOUNDS, (-5, 5, y_min, 5))}
    for axis in 'xy':
        check_span(limits[axis + '_min'], limits[axis + '_max'])
    return limits


def expression(value, symbols, limit=120):
    """Parse syntax only. Restrict variable binding, operators and function arity before storage."""
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError('表达式格式或长度无效。')
    value = value.strip()
    if (not re.fullmatch(r'[a-z0-9 .+*/^(),-]+', value)
            or '**' in value or re.search(r'\b0[box]|, *\)', value)):
        raise ValueError('请用 * 表示乘法、^ 表示乘方。')
    try:
        tree = ast.parse(value.replace('^', '**'), mode='eval')
    except (SyntaxError, ValueError, RecursionError):
        raise ValueError('表达式语法无效。') from None

    def check(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float) and math.isfinite(node.value):
            return
        if isinstance(node, ast.Name) and node.id in symbols | {'pi', 'e'}:
            return
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            return check(node.operand)
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow)):
            check(node.left)
            return check(node.right)
        if (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in FUNCTIONS
                and not node.keywords and len(node.args) in ((1, 2) if node.func.id == 'log' else (1,))):
            for arg in node.args:
                check(arg)
            return
        raise ValueError('表达式含未声明的变量或不支持的运算。')

    if sum(1 for _ in ast.walk(tree)) > 120:
        raise ValueError('表达式过于复杂。')
    check(tree.body)
    return value


def records(raw, limit, allowed):
    if (not isinstance(raw, list) or len(raw) > limit
            or any(not isinstance(item, dict) or set(item) - allowed for item in raw)):
        raise ValueError('实验元素格式、数量或字段无效。')
    return raw


def label(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 32:
        raise ValueError('标签应为不超过 32 字的简短文字。')
    return value.strip()


def parameters(raw):
    result = []
    used = set()
    for item in records(raw, 4, {'name', 'label', 'min', 'max', 'step', 'value'}):
        key = item.get('name')
        if key not in PARAMETERS or key in used:
            raise ValueError('滑杆名称须为互不重复的 a、b、c、d。')
        used.add(key)
        low, high, value = (number(item.get(k)) for k in ('min', 'max', 'value'))
        check_span(low, high)
        span = high - low
        step = number(item.get('step', max(span / 100, 0.000001)))
        if not low <= value <= high or not max(span / 10000, 0.000001) <= step <= span:
            raise ValueError('滑杆初值或步长超出范围。')
        result.append(dict(item, step=step, label=label(item.get('label', key))))
    return result


def objects(raw, symbols):
    items = records(raw, 20, {'kind', 'coords', 'label', 'color'})
    if not items or sum(i.get('kind') == 'curve' for i in items) > 4:
        raise ValueError('请提供图形，曲线最多 4 条。')
    result = []
    for item in items:
        kind, coords = item.get('kind'), item.get('coords')
        if (not isinstance(kind, str) or kind not in ARITY or not isinstance(coords, list)
                or (kind == 'polygon' and len(coords) not in range(6, 25, 2))
                or (kind != 'polygon' and len(coords) != ARITY[kind])):
            raise ValueError('图形种类或坐标数量无效。')
        if 'color' in item and item['color'] not in COLORS:
            raise ValueError('图形颜色无效。')
        if 'label' in item:
            label(item['label'])
        variables = symbols | {'x'} if kind == 'curve' else symbols
        clean = [expression(v if isinstance(v, str) else str(number(v)), variables) for v in coords]
        result.append(dict(item, coords=clean))
    return result


def validate(spec):
    if 'preset' in spec:
        spec = teaching_presets.expand(spec)
    elif set(spec) - {'title', 'caption', 'tool', 'duration', 'parameters', 'objects', 'readouts', *BOUNDS}:
        raise ValueError('实验参数包含未知字段。')
    tool = spec['tool']
    controls = parameters(spec.get('parameters', []))
    if tool == 'model_lab' and not controls:
        raise ValueError('交互实验需要至少一个滑杆。')
    symbols = {p['name'] for p in controls}
    result = {**spec, **bounds(spec), 'parameters': controls}
    if tool == 'animate_scene' or 'duration' in spec:
        duration = number(spec.get('duration', 6))
        if tool == 'draw_geometry' or not 1 <= duration <= 30:
            raise ValueError('动画时长应在 1 至 30 秒之间。')
        result['duration'] = duration
        symbols.add('t')
    result['objects'] = objects(spec.get('objects'), symbols)
    result['readouts'] = [
        dict(label=label(item.get('label')), expression=expression(item.get('expression'), symbols))
        for item in records(spec.get('readouts', []), 6, {'label', 'expression'})
    ]
    # Prevent sliders or a playback bar that cannot affect anything in the scene.
    coords = ' '.join(value for obj in result['objects'] for value in obj['coords'])
    if 't' in symbols and not re.search(r'\bt\b', coords):
        raise ValueError('动画图形必须随时间变化。')
    expressions = coords + ' ' + ' '.join(row['expression'] for row in result['readouts'])
    if symbols - set(re.findall(r'\b[abcdt]\b', expressions)):
        raise ValueError('每个滑杆都要用于图形或观测值。')
    return result
