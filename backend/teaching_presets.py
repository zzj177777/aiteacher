"""Small worked models. The lecturer can request one by name without emitting every coordinate."""
from copy import deepcopy

# These go through the same checks and renderer as models created for a particular lesson.
PRESETS = {
    'linear_transform': {
        'parameters': [
            dict(name=key, label=f'矩阵元素 {key}', min=-2, max=2, step=0.1, value=value)
            for key, value in zip('abcd', (1, 0.5, 0, 1))
        ],
        'objects': [
            dict(kind='polygon', coords=[0, 0, 1, 0, 1, 1, 0, 1], color='blue'),
            dict(kind='polygon', coords=[0, 0, 'a', 'c', 'a+b', 'c+d', 'b', 'd'], color='orange'),
            dict(kind='vector', coords=[0, 0, 'a', 'c'], label='第一列', color='green'),
            dict(kind='vector', coords=[0, 0, 'b', 'd'], label='第二列', color='purple'),
        ],
        'readouts': [
            dict(label='行列式 ad − bc', expression='a*d-b*c'),
            dict(label='面积倍率', expression='abs(a*d-b*c)'),
        ],
    },
    'parabola': {
        'x_min': -6, 'x_max': 6, 'y_min': -6, 'y_max': 6,
        'parameters': [
            dict(name='a', label='二次项系数 a', min=-3, max=3, step=0.1, value=1),
            dict(name='b', label='横向平移 b', min=-4, max=4, step=0.1, value=1),
            dict(name='c', label='纵向平移 c', min=-4, max=4, step=0.1, value=-1),
        ],
        'objects': [
            dict(kind='curve', coords=['a*(x-b)^2+c'], color='blue'),
            dict(kind='segment', coords=['b', -6, 'b', 6], color='green'),
            dict(kind='point', coords=['b', 'c'], label='(b, c)', color='orange'),
        ],
        'readouts': [dict(label='纵截距', expression='a*b^2+c')],
    },
    'traveling_wave': {
        'x_min': -8, 'x_max': 8, 'y_min': -4, 'y_max': 4, 'duration': 6,
        'parameters': [
            dict(name='a', label='振幅 a', min=0.1, max=3, step=0.1, value=2),
            dict(name='b', label='波数 b', min=0.5, max=3, step=0.1, value=1),
        ],
        'objects': [
            dict(kind='curve', coords=['a*sin(b*x-2*pi*t)'], color='blue'),
            dict(kind='point', coords=[0, 'a*sin(-2*pi*t)'], label='x = 0', color='orange'),
        ],
        'readouts': [
            dict(label='波长', expression='2*pi/b'),
            dict(label='原点处位移', expression='a*sin(-2*pi*t)'),
        ],
    },
}


def expand(spec):
    preset = spec.get('preset')
    if (spec['tool'] != 'model_lab' or not isinstance(preset, str) or preset not in PRESETS
            or set(spec) != {'title', 'caption', 'tool', 'preset'}):
        raise ValueError('预设实验仅需名称、标题与说明。')
    return {**spec, **deepcopy(PRESETS[preset])}
