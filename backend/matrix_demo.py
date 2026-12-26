"""Exact matrix demonstrations. Model inputs are data, never expressions to evaluate."""
from functools import lru_cache
from itertools import combinations
import re

from .exam_check import MATRIX, scalar

TOOL = 'matrix_demo'
SCHEMA = {'type':'array', 'minItems':2, 'maxItems':4, 'items':{
    'type':'array', 'minItems':2, 'maxItems':4, 'items':{'type':'string','maxLength':32}}}
SYMBOLS = {'λ':'lambda', r'\lambda':'lambda','lambda':'lambda','k':'k','x':'x','a':'a','t':'t'}
RELEVANT = re.compile(r'行列式|子式|消元|阶梯形|行变换|求秩|矩阵的?秩|秩为|余子式|初等变换|rank\b|r\(A\)', re.I)


def parse(rows):
    if not isinstance(rows,list) or not 2<=len(rows)<=4 or not all(
            isinstance(row,list) and 2<=len(row)<=4 and len(row)==len(rows[0]) for row in rows):
        raise ValueError('仅支持 2 至 4 行、2 至 4 列。')
    from sympy import Matrix, Symbol
    symbol=None
    data=[]
    for row in rows:
        values=[]
        for raw in row:
            if type(raw) not in (str,int) or len(str(raw))>32:
                raise ValueError('矩阵元素无效。')
            value=str(raw).strip()
            if value in SYMBOLS:
                current=Symbol(SYMBOLS[value])
                if symbol is not None and current!=symbol:
                    raise ValueError('一次演示一个参数。')
                symbol=current
                values.append(current)
            else:
                values.append(scalar(value))
        data.append(values)
    return Matrix(data),symbol


def extract(stem):
    found=MATRIX.findall(stem)
    if len(found)!=1:
        return None
    rows=[line.split('&') for line in found[0][1].strip().split('\\\\')]
    try:
        parse(rows)
    except ValueError:
        return None
    return [[cell.strip() for cell in row] for row in rows]


def elimination(a):
    """Record exact elementary operations and the affected rows, including zero pivots."""
    from sympy import latex
    m=a.copy()
    frames=[]
    def record(label,target=None,source=None):
        frames.append(dict(label=label,values=[[str(v) for v in row] for row in m.tolist()],
                           target=target,source=source))
    record('原矩阵')
    pivot=0
    for col in range(m.cols):
        nonzero=[i for i in range(pivot,m.rows) if m[i,col]]
        if not nonzero:
            continue
        best=min(nonzero,key=lambda i:abs(m[i,col])!=1)
        if best!=pivot:
            m.row_swap(pivot,best)
            record(fr'$R_{{{pivot+1}}}\leftrightarrow R_{{{best+1}}}$',pivot,best)
        for i in range(pivot+1,m.rows):
            if not m[i,col]:
                continue
            k=-m[i,col]/m[pivot,col]
            m[i,:]=m[i,:]+k*m[pivot,:]
            sign='+' if k>0 else '-'
            factor='' if abs(k)==1 else latex(abs(k))
            record(fr'$R_{{{i+1}}}\leftarrow R_{{{i+1}}}{sign}{factor}R_{{{pivot+1}}}$',i,pivot)
        pivot+=1
    return frames,pivot


def minor(a,original,rank):
    if not rank:
        return None
    # Prefer a constant unit minor: it also explains why the lower bound holds for every parameter.
    best=None
    for rows in combinations(range(a.rows),rank):
        for cols in combinations(range(a.cols),rank):
            det=a.extract(rows,cols).det()
            if not det:
                continue
            score=(bool(original.extract(rows,cols).free_symbols),abs(det)!=1)
            if best is None or score<best[0]:
                best=(score,dict(rows=list(rows),cols=list(cols),value=str(det)))
            if score==(False,False):
                return best[1]
    return best[1]


def expansion(a):
    from sympy import latex
    col=min(range(a.cols),key=lambda c:sum(bool(v) for v in a[:,c]))
    terms=[]
    for row in range(a.rows):
        if a[row,col]:
            sub=a.minor_submatrix(row,col)
            terms.append(dict(row=row,coefficient=latex(a[row,col]),minor=latex(sub.det())))
    return dict(col=col,terms=terms,formula=latex(a.det()))


@lru_cache(maxsize=64)
def _compute(key):
    from sympy import latex
    a,symbol=parse([list(row) for row in key])
    square=a.rows==a.cols
    expand=expansion(a) if square else None
    samples=[None]
    start=0
    if symbol is not None:
        det=a.det() if square else None
        roots=sorted(det.as_poly(symbol).ground_roots()) if det is not None and symbol in det.free_symbols else []
        center=roots[0] if roots else 0
        samples=sorted(set([center-1,center,center+1,0,*roots]))
        start=samples.index(center)
    cases=[]
    for value in samples:
        numeric=a.subs(symbol,value) if symbol is not None else a
        frames,rank=elimination(numeric)
        cases.append(dict(value=str(value) if value is not None else None,rank=rank,
                          det=str(numeric.det()) if square else None,frames=frames,minor=minor(numeric,a,rank)))
    return dict(parameter='λ' if symbol is not None and symbol.name=='lambda' else str(symbol or ''),
                original=[[latex(v) for v in row] for row in a.tolist()],expansion=expand,cases=cases,start=start)


def validate(spec):
    if set(spec)-{'matrix','title','caption','tool'}:
        raise ValueError('演示参数无效。')
    rows=spec.get('matrix')
    parse(rows)
    key=tuple(tuple(str(cell).strip() for cell in row) for row in rows)
    return {**spec,'demo':_compute(key)}


def request(rows):
    return dict(tool=TOOL,title='矩阵运算演示',matrix=rows,
                caption='切换参数值，比较矩阵的秩，再逐步查看行变换。' if any(
                    v in SYMBOLS for row in rows for v in row) else '观察非零子式，用行变换核对矩阵的秩。')
