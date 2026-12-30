"""Build a reusable scoring rule from the question, independent of teaching history."""
from fractions import Fraction
import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from .exact_answers import matrix, matrix_result, polynomial, scalar


_DIGITS = str.maketrans('零〇一二两三四五六七八九负点−', '001223456789-.-')
_NUMBER = r'-?\d{1,5}(?:\.\d{1,5}|/[1-9]\d{0,4})?'
_SEP = r'[\s,、和与&;]+'


def parse_row(row):
    text = row.strip(' ,、;[]()').translate(_DIGITS)
    # ASR often transcribes "二三" as "23" in a labelled row.
    if re.fullmatch(r'\d\d', text):
        return tuple(map(Fraction, text))
    match = re.fullmatch(f'({_NUMBER}){_SEP}({_NUMBER})', text)
    return tuple(map(Fraction, match.groups())) if match else None


def parse_matrix(answer):
    text = unicodedata.normalize('NFKC', answer).strip().rstrip('。.!?')
    text = re.sub(r'^(?:我写的|我的)?(?:答案|矩阵|A)?(?:是|为|=|:)?\s*', '', text)
    text = re.sub(r'^(?:应该是|我觉得是|我写的是)', '', text)
    text = re.sub(r'(?:对吗|对不对|是吗)$', '', text).strip()
    labelled = re.fullmatch(r'第?[一1]行\s*[是为:]?\s*(.+?)第?[二2]行\s*[是为:]?\s*(.+)', text, re.S)
    if labelled:
        rows = labelled.groups()
    else:
        text = re.sub(r'[\])]\s*,?\s*[\[(]', ';', text.strip())
        rows = re.split(r'[;\n]+', text)
        if len(rows) == 1:
            entries = re.split(_SEP, text.strip(' []()'))
            if len(entries) == 4:
                rows = [' '.join(entries[:2]), ' '.join(entries[2:])]
            elif len(entries) == 2 and all(re.fullmatch(r'\d\d', e.translate(_DIGITS)) for e in entries):
                rows = entries
    if len(rows) != 2:
        return None
    first, second = map(parse_row, rows)
    return first + second if first and second else None


MATRIX_OPS={'transpose','inverse','product','rank','determinant'}
TYPES=MATRIX_OPS | {'form','entry','cross','equivalent','arithmetic','explain'}
HINTS={'form':'先看平方项，再把交叉项平分给两个对称位置。',
       'entry':'从交叉项的系数出发，想想两个对称位置合起来是多少。',
       'cross':'把两个对称位置对同一个交叉项的贡献加起来。',
       'product':'按左边的行与右边的列一一对应，相乘再相加。',
       'rank':'化成阶梯形，数一数有几个主元。',
       'transpose':'把每一行按原顺序放进对应的列。',
       'determinant':'可以先用倍加变换消元，留意换行会改变符号。',
       'inverse':'用原矩阵乘上你的答案，看结果是不是单位矩阵。',
       'equivalent':'试着把两边展开，逐项比较同类项的系数。',
       'arithmetic':'先算括号，再算乘除，最后算加减。'}


@dataclass(frozen=True)
class Rule:
    kind: str
    expected: object
    coefficients: tuple=()


@dataclass(frozen=True)
class Verdict:
    status: str
    detail: str
    source: str='exact'


def infer(prompt):
    q=re.split(r'[。！？]',prompt.rstrip('。？！'))[-1]
    if re.search('为什么|解释|原因|证明|思路|如何判断',q):
        return 'explain'
    if '对称矩阵' in q and re.search('写出|填写完整|独立写|给出',q) and not re.search('多少|填几|哪个位置',q):
        return 'form'
    if re.search('右上角|左下角|两个位置各|每个位置|各填|非对角|a_?12|a_?21',q):
        return 'entry'
    if re.search('交叉项.*系数.*(多少|几|是)',q):
        return 'cross'
    if '对称矩阵' in q and not re.search('是不是|是否|判断|行列式|转置|逆矩阵|秩',q):
        return 'form'
    for word,kind in [('行列式','determinant'),('转置','transpose'),('逆矩阵','inverse'),('秩','rank')]:
        if word in q:
            return kind
    return 'explain'


def expressions(board):
    for line in board:
        for expr in (re.findall(r'\$([^$]+)\$',line) or [line]):
            expr=expr.strip().rstrip('？?。').rstrip('=').strip()
            expr=re.sub(r'^(?:[A-Z]|[fy](?:\([^)]*\))?)\s*=\s*','',expr)
            if expr:
                yield expr


@lru_cache(maxsize=256)
def prepare(prompt,board,kind='auto'):
    """Only derive keys from visible operands. Ambiguous questions have no exact key."""
    inferred=infer(prompt)
    if kind not in TYPES:
        kind=inferred
    # A conflicting label cannot justify grading a scalar as a complete matrix.
    if kind in ('form','entry','cross') and inferred in ('entry','cross') and kind!=inferred:
        return None
    if kind in ('form','entry','cross') and re.search('为什么|解释一下|说明理由',prompt):
        return None
    if kind=='explain':
        return None
    formulas=list(expressions(board))
    try:
        if kind in MATRIX_OPS:
            # A compound determinant or matrix expression is not a single operand.
            operands=[]
            for expr in formulas:
                if 'matrix' in expr or '[[' in expr:
                    operands.append(matrix(expr))
            if len(operands)!=(2 if kind=='product' else 1):
                return None
            return Rule(kind,matrix_result(kind,operands))
        polys=[]
        for expr in formulas:
            try:
                p=polynomial(expr)
            except (ValueError,ArithmeticError):
                if any(op in expr for op in ('^','+','-','²','xy','=')):
                    return None
                continue
            if p not in polys:
                polys.append(p)
        if len(polys)!=1:
            return None
        p=polys[0]
        if kind=='arithmetic' and not set(p)-{''}:
            return Rule(kind,p.get('',Fraction(0)))
        if kind=='equivalent':
            return Rule(kind,p)
        if kind not in ('form','entry','cross') or not p or any(len(k)!=2 for k in p):
            return None
        variables='xyz' if any('z' in k for k in p) else 'xy'
        if kind!='form' and len(variables)!=2:
            return None
        coeffs=tuple(p.get(k,Fraction(0)) for k in ('xx','xy','yy'))
        if kind!='form':
            return Rule(kind,coeffs[1]/(2 if kind=='entry' else 1))
        result=[[p.get(''.join(sorted((i,j))),Fraction(0))/(1 if i==j else 2)
                 for j in variables] for i in variables]
        return Rule(kind,result,coeffs if len(variables)==2 else ())
    except (ValueError,ArithmeticError):
        return None


def spoken(text):
    text=unicodedata.normalize('NFKC',text.replace('²','^2').replace('³','^3')).strip(' 。!?！？$')
    text=re.sub(r'^(?:我的)?(?:答案|结果|我觉得|应该|等于|每个位置|两个位置|各)?(?:是|为|都填|各填|填|=|:)?\s*','',text)
    text=re.sub(r'(?:对吗|对不对|是吗)$','',text).strip()
    text=text.translate(_DIGITS)
    text=re.sub(r'(\d?)十(\d?)',lambda m:str(int(m[1] or 1)*10+int(m[2] or 0)),text)
    return re.sub(r'(\d+)分之(\d+)',r'\2/\1',text)


def read_matrix(text,rule):
    if rule.kind=='form' and rule.coefficients:
        values=parse_matrix(text)
        if values:
            return [list(values[:2]),list(values[2:])]
        desc=re.fullmatch(r'(?:主)?对角线(?:上)?(?:分别)?(?:是|为|填)?([\d./+-]+)[和,、]([\d./+-]+)[,。]?(?:另外两格|另外2格|非对角线|其他位置|另2个位置)(?:都是|都填|填|是|为)([\d./+-]+)',spoken(text))
        if desc:
            x,y,u=map(scalar,desc.groups())
            return [[x,u],[u,y]]
    return matrix(text)


def clarify(kind):
    if kind in ('form','transpose','inverse','product'):
        return Verdict('uncertain','我还没确认完整矩阵。请按行填写，再提交一次。')
    return Verdict('uncertain','我还没确认你的答案。可以单独说一下最后的结果吗？')


def grade(rule,text):
    if text.strip(' 。！') in ('提示','给点提示','给我提示','不会','我不会','不知道','不确定','没想好'):
        return Verdict('hint',HINTS[rule.kind])
    expected=rule.expected
    try:
        if isinstance(expected,list):
            actual=read_matrix(text,rule)
            if len(actual)!=len(expected) or any(len(r)!=len(expected[0]) for r in actual):
                return clarify(rule.kind)
            if actual==expected:
                if rule.coefficients:
                    b=rule.coefficients[1]
                    return Verdict('correct',f'答对了。两个对称位置都是{b/2}，相加得到{b}，平方项系数也都对。')
                return Verdict('correct','答对了，矩阵的每个位置都核对一致。')
            if rule.coefficients:
                (x,u),(v,y)=actual
                a,b,c=rule.coefficients
                if x!=a or y!=c:
                    corner='左上角' if x!=a else '右下角'
                    hint=f'{corner}的数和对应的平方项系数不一致。'
                elif u!=v:
                    hint=f'右上角是{u}，左下角是{v}，这两个位置应该相等。'
                else:
                    hint=f'两个对称位置相加得到{u+v}，题里的交叉项系数是{b}。'
                return Verdict('incorrect',hint+'请再写一次完整的对称矩阵。')
            i,j=next((i,j) for i,r in enumerate(actual) for j,v in enumerate(r) if v!=expected[i][j])
            return Verdict('incorrect',f'第{i+1}行第{j+1}列的{actual[i][j]}与验算不符。'+HINTS[rule.kind])
        if rule.kind=='equivalent':
            actual=polynomial(spoken(text))
            if actual==expected:
                return Verdict('correct','答对了。合并同类项后，两式的系数完全相同。')
            key=next(k for k in sorted(set(actual)|set(expected)) if actual.get(k,0)!=expected.get(k,0))
            term=(key+' 项') if key else '常数项'
            return Verdict('incorrect',f'请核对{term}，你给出的系数是{actual.get(key,0)}，与原式不同。')
        value=spoken(text)
        if rule.kind=='entry':
            value=re.sub(r'^(?:右上角|左下角|非对角线|两个位置|2个位置|两边|2边)(?:都|各)?(?:填|是|为|等于)?','',value)
        actual=scalar(value)
        if actual==expected:
            extra=f'两个位置各填{actual}，相加正好是{2*actual}。' if rule.kind=='entry' else f'验算结果也是{actual}。'
            return Verdict('correct','答对了。'+extra)
        return Verdict('incorrect',f'我读到的结果是{actual}，和验算结果不同。'+HINTS[rule.kind])
    except (ValueError,ArithmeticError):
        return clarify(rule.kind)
