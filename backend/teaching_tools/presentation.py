"""A single teaching turn. All caller-supplied permissions are kept outside model data."""
import re
from . import catalog, lesson
from .. import matrix_demo as mx
from ..exam_check import MATRIX as MATRIX_PATTERN

CHANGE = re.compile(r'换.{0,5}(?:解法|方法|思路|讲法)|另一种|别的解法')
MATRIX = re.compile(r'行列式|矩阵|消元|求秩|秩为|行变换|子式|vmatrix|二次型|求逆')
OPERATION = re.compile(r'逆矩阵|求逆|消元|求秩|秩为|行变换|子式|行列式|vmatrix|阶梯形|二次型')
BRACKETS = re.compile(r'\[\s*\[[\d\s,，\[\]+./λaktx-]{3,240}\]\s*\]')
EXERCISE = re.compile(r'请我|考考我|我自己|让我做|我要做|只给提示|别告诉我答案|不要给答案|不要解答')


def canonical(text):
    """Accept the bracket notation used by the speech classroom as well as LaTeX."""
    def convert(match):
        rows = re.split(r'\]\s*[,，]\s*\[',match[0][2:-2])
        data = [re.split(r'[,，]\s*',line.strip()) for line in rows]
        mx.parse(data)
        return r'\begin{pmatrix}'+r'\\'.join('&'.join(row) for row in data)+r'\end{pmatrix}'
    return re.sub('求逆(?!矩阵)','求逆矩阵',BRACKETS.sub(convert,text))


def has_operand(text):
    return bool(re.search(r'\\begin\{[bpv]?matrix\}|\[\s*\[|[xy](?:_\{?1\}?)?(?:²|\^\{?2)',text))


class Presentation:
    """Host supplies the lesson, not a model-selected student's identity or a raw result."""
    def __init__(self, *, objective, request='', board=(), previous=None, pending=False, names=None):
        self.objective = objective
        self.request = request
        self.board = board
        self.previous = previous or {}
        self.blocked = bool(pending or lesson._TEXT_ONLY.search(request)
                            or lesson._TEXT_ONLY.search(objective) or EXERCISE.search(request))
        allowed = catalog.visual_names() if names is None else names
        self.tools = catalog.select(() if self.blocked else allowed)
        self.method,self.axis = mx.preference(request)
        self.change = bool(CHANGE.search(request))
        self.explicit = bool(lesson._REQUESTED.search(request) or self.change or self.method)
        self.recommendation = self.tools.suggest(request,objective)
        if self.change and self.previous.get('stem') and not self.method:
            self.method = 'expand' if self.previous.get('method')=='reduce' else 'reduce'

    def brief(self):
        if self.blocked:
            return {'mode':'none'}
        return dict(mode='requested' if self.explicit else 'auto',method=self.method,axis=self.axis,
                    tools={k:t.description for k,t in self.tools.tools.items()},
                    **self.recommendation)

    def source(self, board, title):
        # Never switch to a generated example when the student supplied operands.
        previous = self.previous.get('stem','')
        focus = self.request+' '+title
        if has_operand(self.request):
            source = self.request
        elif previous and (self.explicit or '这一步' in self.request):
            source = previous
        elif self.request and has_operand(' '.join(self.board)) and re.search('这道|这个|刚才|上面|这题|这一步',self.request):
            source = ' '.join(self.board)
        elif has_operand(self.objective):
            source = self.objective
        else:
            source = next((line for line in board if has_operand(line)), '')
        if not source:
            return ''
        if not OPERATION.search(source):
            hint = next((s for s in (self.request,title,self.objective) if OPERATION.search(s)),focus)
            source = re.split(r'\$|\\begin|\[\s*\[',hint)[0]+' '+source
        return canonical(source)[:1400]

    def render(self, spec, *, action, board, title, speech=''):
        """One optional visual. Return a warning instead of invalidating the lesson."""
        if self.blocked or action not in ('讲解','举例','补讲','答疑','小结'):
            return None,None
        if spec is False and not self.explicit:
            return None,None
        spec = spec if isinstance(spec,dict) else {}
        name = spec.get('tool')
        relevant = MATRIX.search(self.request+' '+self.objective+' '+title)
        # The teacher can opt out of automatic demonstrations via visual=false.
        auto = (not self.previous and action in ('举例','补讲')
                and self.recommendation.get('suggestion')==mx.TOOL
                and any(has_operand(s) for s in board))
        if not name and relevant and (self.explicit or auto) and self.recommendation.get('suggestion') in (None,mx.TOOL):
            name = mx.TOOL
        if not name:
            return None,None
        if not isinstance(name,str) or name not in self.tools.tools or not self.tools.tools[name].renderer:
            return None,'当前课堂未开放这个演示。'
        item = dict(title=title,caption='观察这一段的关键变化。') | spec
        hint = dict(mode='auto')
        try:
            if name==mx.TOOL:
                stem = self.source(board,title)
                if not stem:
                    return None,'需要完整的原题数据才能逐步演示。'
                rows = mx.extract(stem)
                if '二次型' in stem and not rows:
                    from ..matrix_steps import binary_form
                    example=binary_form(stem)
                    if example:
                        for line in board:
                            candidate=binary_form(line)
                            if candidate and candidate[-1]!=example[-1]:
                                return None,'板书和原题二次型不一致，已跳过演示。'
                if rows:
                    # A model may omit a matrix on the board, but cannot replace it.
                    for line in board:
                        normalized = canonical(line)
                        if has_operand(normalized) and mx.extract(normalized) not in (None,rows):
                            return None,'板书和原题矩阵不一致，已跳过演示。'
                        if len(MATRIX_PATTERN.findall(normalized))>1:
                            return None,'板书包含多个矩阵，请指定要演示的矩阵。'
                method = self.method or spec.get('method') or mx.preference(speech+title)[0]
                if not method and re.search('求秩|矩阵的秩|阶梯形',stem):
                    method='reduce'
                if method=='expand' and rows and len(rows)!=len(rows[0]):
                    method='minor'
                if method=='diagonal' and rows and len(rows)>3:
                    return None,'对角线法只适用于二、三阶行列式。'
                hint.update(exam_stem=stem,method=method,axis=self.axis)
                item={'tool':name}
            visuals,warning = lesson.prepare([item],hint,granted=self.tools)
            visual = visuals[0] if visuals else None
            if visual and name==mx.TOOL:
                visual['stem']=stem
            return visual,warning
        except (ValueError,TypeError,ArithmeticError,IndexError,KeyError,RecursionError):
            return None,'演示未通过校验，可以继续看板书。'
