"""Bind a numeric playground to a visible formula. Never execute model text."""
import re
from fractions import Fraction
from .registry import Tool, parameters


class CalculationMismatch(ValueError):
    """A numerical identity on the board failed verification."""


def coefficient(term):
    return int(term or 1) if term not in ('+', '-') else int(term+'1')


def candidates(kind, board):
    # Intentionally narrow grammar. Unsupported notation stays on the regular board.
    parts = re.findall(r'\$([^$]+)\$', ' '.join(board))
    for part in reversed(parts):
        expr = re.sub(r'\s+|\\(?:left|right|,|;|quad)', '', part)
        expr = expr.replace('^{2}','^2').replace('−','-').replace('x_1','x').replace('x_2','y')
        if kind == 'det':
            match = re.search(r'\\begin\{vmatrix\}(-?\d+)&(-?\d+)\\\\(-?\d+)&(-?\d+)\\end\{vmatrix\}', expr)
            if match:
                values = list(map(int, match.groups()))
                a,b,c,d = values
                tail = expr[match.end():]
                final = re.fullmatch(r'(?:=.*)?=(-?\d+)', tail)
                if final and int(final[1]) != a*d-b*c:
                    raise CalculationMismatch('inconsistent determinant')
                yield values
        for term in reversed(re.split(r'=|\\(?:Rightarrow|implies|to)', expr)):
            if kind == 'form':
                match = re.fullmatch(r'([+-]?\d*)x\^2([+-]\d*)xy([+-]\d*)y\^2', term)
                if match:
                    yield [coefficient(x) for x in match.groups()]
            if kind == 'vertex':
                match = re.fullmatch(r'([+-]?\d*)(?:\(x([+-]\d+)\)|x)\^2([+-]\d+)?', term)
                if match:
                    yield [coefficient(match[1]),-int(match[2] or 0),int(match[3] or 0)]


def extract(kind, board, preferred=None):
    matches = list(candidates(kind, board))
    if preferred in matches:
        return preferred
    if matches and all(m == matches[0] for m in matches):
        return matches[0]
    return None


def bind(args, board_provider):
    board = board_provider()
    kind = args["kind"]
    if not all(type(x) is int and abs(x)<=12 for x in args["values"]):
        raise ValueError("实验参数无效")
    values = extract(kind, board, args['values'])
    if values is None or max(map(abs,values)) > 12:
        return None
    if kind == 'vertex' and not values[0]:
        return None
    if kind == 'form':
        a,b,c = values
        for match in re.finditer(r'\\begin\{[pb]matrix\}(-?\d+)&(-?\d+)\\\\(-?\d+)&(-?\d+)\\end\{[pb]matrix\}',re.sub(r'\s+', '',' '.join(board))):
            if list(map(int,match.groups())) != [a,Fraction(b,2),Fraction(b,2),c]:
                raise CalculationMismatch('inconsistent matrix')
    return dict(kind=kind, values=values)


def install(registry):
    # Bind to a caller-supplied board, never to an invented board from the model.
    registry.register(Tool('bind_lab','从当前板书提取二次型、二阶行列式或抛物线的实验参数',
        parameters(dict(kind=dict(type='string',enum=['form','det','vertex']),
                        values=dict(type='array',minItems=3,maxItems=4,
                                    items=dict(type='integer',minimum=-12,maximum=12))),
                   ['kind','values']),bind,service='board'))
