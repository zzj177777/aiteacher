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


def expansion(a,axis=None):
    """Expand along the requested row/column or a sparse column."""
    from sympy import latex
    if axis is not None and not -a.rows<=axis<a.rows:
        raise ValueError('展开位置超出矩阵范围。')
    by_row=axis is not None and axis<0
    pos=(-axis-1 if by_row else axis) if axis is not None else min(range(a.cols),key=lambda c:sum(bool(v) for v in a[:,c]))
    terms=[]
    for i in range(a.rows):
        row,col=(pos,i) if by_row else (i,pos)
        if a[row,col]:
            sub=a.minor_submatrix(row,col)
            value=(-1)**(row+col)*a[row,col]*sub.det()
            terms.append(dict(row=row,col=col,coefficient=latex(a[row,col]),minor=latex(sub.det()),value=latex(value)))
    return dict(col=pos,byRow=by_row,terms=terms,formula=latex(a.det()))


def preference(text):
    axis=re.search(r'第?\s*([一二三四1-4])\s*([行列])[^。；]{0,8}展开',text)
    if axis:
        n='一二三四'.find(axis[1])+1 or int(axis[1])
        return 'expand',-n if axis[2]=='行' else n-1
    if re.search('对角线法|萨鲁斯|沙路|Sarrus|二阶公式|交叉相乘',text,re.I): return 'diagonal',None
    if re.search('按行展开|沿行展开',text): return 'expand',-1
    if re.search('消元|阶梯形|行变换|三角化|上三角|高斯',text): return 'reduce',None
    if re.search('非零子式|子式法',text): return 'minor',None
    if re.search('展开|代数余子式',text): return 'expand',None
    return None,None


@lru_cache(maxsize=64)
def _compute(key,axis=None):
    from sympy import latex
    a,symbol=parse([list(row) for row in key])
    square=a.rows==a.cols
    expand=expansion(a,axis) if square else None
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
    diagonals=[]
    if square and a.rows in (2,3):
        from math import prod
        n=a.rows
        for sign in (1,-1):
            for start_col in ([0 if sign==1 else 1] if n==2 else range(n)):
                cols=[(start_col+sign*r)%n for r in range(n)]
                factors=[a[r,c] for r,c in enumerate(cols)]
                diagonals.append(dict(cols=cols,sign=sign,value=latex(sign*prod(factors))))
    return dict(diagonals=diagonals,parameter='λ' if symbol is not None and symbol.name=='lambda' else str(symbol or ''),
                original=[[latex(v) for v in row] for row in a.tolist()],expansion=expand,cases=cases,start=start)


def validate(spec):
    if set(spec)-{'matrix','title','caption','tool','method','axis'}:
        raise ValueError('演示参数无效。')
    rows=spec.get('matrix')
    parse(rows)
    key=tuple(tuple(str(cell).strip() for cell in row) for row in rows)
    inferred,position=preference(spec.get('title',''))
    method=spec.get('method') or inferred
    axis=spec.get('axis',position) if method=='expand' else None
    if (axis is not None and type(axis)!=int) or method not in (None,'reduce','expand','minor','diagonal'):
        raise ValueError('不支持的演示方法。')
    data=_compute(key,axis)
    if method=='diagonal' and not data['diagonals']:
        raise ValueError('对角线法仅适用于二、三阶方阵。')
    if method=='expand' and not data['expansion']:
        raise ValueError('非方阵不能展开行列式。')
    return {**spec,'demo':{**data,'method':method or ('expand' if data['expansion'] else 'reduce')}}


def request(rows):
    return dict(tool=TOOL,title='矩阵运算演示',matrix=rows,
                caption='切换参数值，比较矩阵的秩，再逐步查看行变换。' if any(
                    v in SYMBOLS for row in rows for v in row) else '观察非零子式，用行变换核对矩阵的秩。')
