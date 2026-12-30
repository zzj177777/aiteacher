"""Derive worked steps from the printed question, never from model-selected samples."""
from functools import lru_cache
import re

from . import matrix_demo as mx
from .exam_check import scalar

VERSION = 2


def frame(title, note, *formulas):
    return dict(title=title, note=note, formulas=list(formulas))


def tex(a, split=None):
    from sympy import latex
    body=r'\\'.join('&'.join(latex(x) for x in row) for row in a.tolist())
    if split:
        return r'\left(\begin{array}{'+'c'*split+'|'+'c'*(a.cols-split)+'}'+body+r'\end{array}\right)'
    return r'\begin{pmatrix}'+body+r'\end{pmatrix}'


def determinant(a, method=None, axis=None):
    from sympy import latex, factor, expand
    final=latex(factor(a.det()))
    steps=[]
    if method=='reduce':
        m=a.copy()
        swaps=0
        for col in range(a.cols-1):
            pivot=next((r for r in range(col,a.rows) if m[r,col] and not m[r,col].free_symbols),None)
            if pivot is None:
                if any(m[r,col] for r in range(col+1,a.rows)):
                    steps.append(frame('改用展开避免漏解','主元可能为零，不能直接除以含参式。回到原行列式展开。',tex(a)))
                    return steps+determinant(a)
                continue
            if pivot!=col:
                m.row_swap(pivot,col)
                swaps+=1
                steps.append(frame('交换两行','每交换一次，行列式变号。',fr'R_{col+1}\leftrightarrow R_{pivot+1}',tex(m)))
            for r in range(col+1,a.rows):
                k=-m[r,col]/m[col,col]
                if not k: continue
                m[r,:]=(m[r,:]+k*m[col,:]).applyfunc(expand)
                steps.append(frame('消去主元下方的元素','倍加变换不改变行列式。',fr'R_{r+1}\gets R_{r+1}+({latex(k)})R_{col+1}',tex(m)))
        expr=r'\cdot'.join('('+latex(m[i,i])+')' for i in range(a.rows))
        return steps+[frame('计算对角线乘积',f'共换行 {swaps} 次，计入符号后得到原行列式。',fr'(-1)^{{{swaps}}}\cdot {expr}={final}')]
    if method=='diagonal' and a.rows in (2,3):
        for sign in (1,-1):
            for start in ([0 if sign==1 else 1] if a.rows==2 else range(a.rows)):
                expr=r'\cdot'.join('('+latex(a[i,(start+i*sign)%a.cols])+')' for i in range(a.rows))
                steps.append(frame('累加正项' if sign==1 else '扣除反向乘积','沿对应对角线取数，每行每列各取一个。',tex(a),('+' if sign==1 else '-')+expr))
        return steps+[frame('合并各项','把正向乘积之和减去反向乘积之和。',final)]
    info=mx.expansion(a,axis)
    steps.append(frame('按第 '+str(info['col']+1)+(' 行' if info['byRow'] else ' 列')+'展开',
                       '只计算非零项。每一项都要乘上对应的代数余子式。',tex(a)))
    terms=[]
    for term in info['terms']:
        r,c=term['row'],term['col']
        sub=a.minor_submatrix(r,c)
        calc=''
        if sub.rows==2:
            x,y,z,w=map(latex,list(sub))
            calc=fr'({x})({w})-({y})({z})='
        steps.append(frame(f'计算第 {r+1} 行、第 {c+1} 列对应的项','划掉这一行和这一列，先求剩下的行列式，再带上符号和系数。',
            r'\det '+tex(sub)+'='+calc+term['minor'],
            fr"({term['coefficient']})(-1)^{{{r+1}+{c+1}}}({term['minor']})={term['value']}"))
        terms.append('('+term['value']+')')
    steps.append(frame('合并展开式','将每项相加，保留题目中的参数。' if a.free_symbols else '将所有带符号的项相加。',
                       ('+'.join(terms) or '0')+'='+final))
    return steps


def gauss(a, b=None):
    """Exact numerical row operations. Keep both sides of the augmented matrix visible."""
    from sympy import latex
    m=a.row_join(b) if b is not None else a.copy()
    split=a.cols if b is not None else None
    steps=[frame('写出增广矩阵' if split else '将向量按列排好',
                 '左右两侧必须同步做行变换。' if split else '行变换保持列向量间的线性关系。',tex(m,split))]
    row=0
    pivots=[]
    for c in range(a.cols):
        p=next((r for r in range(row,a.rows) if m[r,c]),None)
        if p is None: continue
        if row!=p:
            m.row_swap(row,p)
            steps.append(frame('交换两行','将非零主元移到当前位置。',fr'R_{row+1}\leftrightarrow R_{p+1}',tex(m,split)))
        v=m[row,c]
        if v!=1:
            m[row,:]=m[row,:]/v
            steps.append(frame('主元化为 1','整行同时除以主元。',fr'R_{row+1}\gets R_{row+1}/({latex(v)})',tex(m,split)))
        for r in range(a.rows):
            k=-m[r,c]
            if r==row or not k: continue
            m[r,:]=m[r,:]+k*m[row,:]
            steps.append(frame('消去同列其他元素','用主元所在行消掉目标位置的数。',fr'R_{r+1}\gets R_{r+1}+({latex(k)})R_{row+1}',tex(m,split)))
        row+=1
        pivots.append(c)
    return steps,m,pivots


def rank_steps(a,s,wanted,method,axis):
    from sympy import latex,factor
    d=a.det()
    if not d.has(s) or wanted>=a.rows: return None
    poly=d.as_poly(s)
    roots=poly.ground_roots()
    if sum(roots.values())!=poly.degree(): return None
    steps=[frame('从秩的条件出发',f'题目要求秩为 {wanted}，小于矩阵阶数。因此行列式必须为零，但这还不够。',r'A='+tex(a),r'\det A=0')]
    steps.extend(determinant(a,method,axis))
    steps.append(frame('求出所有候选值','只在这一步之后代入具体数值，逐一验证秩。',latex(factor(d))+'=0',
                       latex(s)+r'\in\{'+','.join(map(latex,sorted(roots)))+r'\}'))
    valid=[]
    for value in sorted(roots):
        m=a.subs(s,value)
        rank=m.rank()
        if rank==wanted: valid.append(value)
        proof=mx.minor(m,a,rank)
        if rank==a.rows-1 and proof:
            sub=m.extract(proof['rows'],proof['cols'])
            note=f'行列式为零，秩至多为 {rank}。下面的 {rank} 阶子式非零，秩至少为 {rank}。'
            calc=r'\det '+tex(sub)+'='+proof['value']+r'\ne 0'
        else:
            note=f'行最简形有 {rank} 个非零行，秩为 {rank}。'
            calc=r'\mathrm{rref}(A)='+tex(m.rref()[0])
        steps.append(frame('验证候选值',note+('符合要求。' if rank==wanted else '排除这个值。'),
                           latex(s)+'='+latex(value)+r',\quad A='+tex(m),calc))
    answer=latex(s)+'='+latex(valid[0]) if len(valid)==1 else latex(s)+r'\in '+(r'\{'+','.join(map(latex,valid))+r'\}' if valid else r'\varnothing')
    return steps+[frame('回到题目','只保留秩恰好满足题设的值。',fr'\operatorname{{rank}}(A)={wanted}\iff '+answer)]


def poly(text):
    """Small allowlisted polynomial grammar for a coefficient or a right-hand side."""
    from sympy import Symbol
    value=0
    terms=re.findall(r'[+-]?[^+-]+',text)
    if not terms or ''.join(terms)!=text or len(text)>32: raise ValueError
    for part in terms:
        match=re.fullmatch(r'([+-]?\d{0,5})([aktx]|\\lambda|λ)(?:\^([12]))?',part)
        if not match:
            value+=scalar(part)
            continue
        k=match[1]
        value+=int(k+'1' if k in ('','+','-') else k)*Symbol(mx.SYMBOLS[match[2]])**int(match[3] or 1)
    return value


def system_steps(text,method,axis):
    from sympy import Matrix,latex
    equations=text.split(r'\begin{cases}')[1].split(r'\end{cases}')[0].split('\\\\')
    n=len(equations)
    if n not in (2,3,4):return None
    rows=[]
    for equation in equations:
        lhs,rhs=equation.replace('&','').split('=')
        parts=re.findall(r'([+-]?(?:\d{0,5}(?:[akt]|\\lambda|λ)?))x_([1-4])',lhs)
        if ''.join(k+'x_'+i for k,i in parts)!=lhs: return None
        row=[0]*n
        for k,i in parts:
            if int(i)>n: return None
            row[int(i)-1]+=poly(k+'1' if k in ('','+','-') else k)
        rows.append(row+[poly(rhs)])
    m=Matrix(rows)
    if len(m.free_symbols)!=1: return None
    s=next(iter(m.free_symbols))
    a=m[:,:n]
    d=a.det()
    if not d.has(s):return None
    roots=d.as_poly(s).ground_roots()
    if sum(roots.values())!=d.as_poly(s).degree(): return None
    steps=[frame('保留右端常数列','无解需要比较系数矩阵和增广矩阵的秩。先找系数矩阵不可逆的参数。',tex(m,n))]
    steps.extend(determinant(a,method,axis))
    valid=[]
    for v in sorted(roots):
        aug=m.subs(s,v)
        r,rr=aug[:,:n].rank(),aug.rank()
        if r<rr:valid.append(v)
        steps.append(frame('代回原方程组','出现了矛盾行，方程组无解。' if r<rr else '两个秩相同，方程组有解，排除。',
            latex(s)+'='+latex(v)+r',\quad '+tex(aug,n)+r'\sim '+tex(aug.rref()[0],n),
            fr'r(A)={r},\quad r(A|b)={rr}'))
    return steps+[frame('确定无解条件','其余参数使系数矩阵可逆，方程组有唯一解。',latex(s)+r'\in\{'+','.join(map(latex,valid))+r'\}')]

def binary_form(stem):
    """An exact two-variable example, independent of the worked three-variable cases."""
    from .answer_engine import prepare
    from sympy import Rational, Matrix, latex
    if re.search('正定|惯性|标准形|正交|特征值|最值|极值|三元|化简',stem):
        return None
    formulas=re.findall(r'\$([^$]+)\$',stem)
    if not formulas:
        formulas=re.findall(r'[-+0-9*x_y^²{} /]+',stem)
    candidates=[value.strip() for value in formulas if re.search(r'x(?:_\{?1\}?)?(?:\^|²)|xy',value)]
    if len(candidates)!=1:
        return None
    rule=prepare('写出对称矩阵',(candidates[0],),'form')
    if not rule or len(rule.coefficients)!=3:
        return None
    a,b,c=map(Rational,rule.coefficients)
    value=tex(Matrix([[a,b/2],[b/2,c]]))
    return [
        frame('识别三个系数','按两个平方项和一个交叉项读取系数。',candidates[0]),
        frame('填入主对角线','两个平方项的系数分别放在左上和右下。',
              fr'a_{{11}}={latex(a)},\quad a_{{22}}={latex(c)}'),
        frame('平分交叉项系数','两个对称位置的贡献相等，相加才是交叉项系数。',
              fr'a_{{12}}+a_{{21}}={latex(b)},\quad a_{{12}}=a_{{21}}={latex(b/2)}'),
        frame('写出对称矩阵','把两个非对角元素加起来，再核对一次交叉项系数。',
              'A='+value,fr'2\cdot({latex(b/2)})={latex(b)}')]


def quadratic(text):
    from sympy import zeros, latex, factor, reduce_inequalities, eye, ones
    match=re.search(r'f\(x_1,x_2,x_3\)=([^，。；为的]+)',text)
    if not match:return None
    raw=match[1]
    raw=re.sub(r'([akt])\(x_1\^2\+x_2\^2\+x_3\^2\)',r'\1x_1^2+\1x_2^2+\1x_3^2',raw)
    a=zeros(3)
    terms=re.findall(r'([+-]?)([^+-]+)',raw)
    if ''.join(op+term for op,term in terms)!=raw:return None
    for op,term in terms:
        m=re.fullmatch(r'(.*?)x_([123])(?:\^2|x_([123]))',term)
        if not m:return None
        i=int(m[2])-1
        j=int(m[3] or m[2])-1
        value=poly(op+(m[1] or '1'))
        a[i,j]+=value/2
        a[j,i]+=value/2
    if len(a.free_symbols)!=1:return None
    s=next(iter(a.free_symbols))
    steps=[frame('二次型写成对称矩阵','平方项系数填在对角线上，交叉项系数平分到两个对称位置。',r'f=x^TAx,\quad A='+tex(a))]
    if '正定' in text and '非正定' not in text and '半正定' not in text:
        conditions=[]
        for i in range(1,4):
            sub=a[:i,:i]
            d=factor(sub.det())
            steps.append(frame(f'检查 {i} 阶顺序主子式','正定要求左上角各阶主子式同时为正。',fr'D_{i}=\det '+tex(sub)+'='+latex(d),fr'D_{i}>0'))
            conditions.append(d>0)
        steps.append(frame('求不等式的交集','三个条件同时满足才是正定二次型。',latex(reduce_inequalities(conditions,s))))
    elif '惯性指数' in text and a==(s-1)*eye(3)+ones(3) and '分别为1和2' in text:
        steps.extend([frame('拆出全 1 矩阵','全 1 矩阵沿全 1 向量的特征值为 3，在正交方向上为 0。',r'A=('+latex(s)+r'-1)I+J,\quad J='+tex(ones(3))),
                      frame('平移特征值','对角部分使三个特征值同时平移。',latex(s+2)+', '+latex(s-1)+', '+latex(s-1)),
                      frame('落实正负惯性指数','一正两负，重复的特征值必须为负，另一个为正。',latex(s+2)+'>0,'+latex(s-1)+'<0', '-2<'+latex(s)+'<1')])
    else:return None
    return steps


@lru_cache(maxsize=64)
def plan(stem,method=None,axis=None):
    """None means no special workflow. An empty list forbids a generic substitution."""
    from sympy import eye,latex, factor
    from .exam_algebra import vectors
    text=re.sub(r'[\s$]','',stem).replace('−','-').replace(r'\left','').replace(r'\right','')
    if len(text)>3000:return []
    try:
        if '二次型' in text:return quadratic(text) or binary_form(stem) or []
        if r'\begin{cases}' in text:
            return (system_steps(text,method,axis) if '无解' in text else None) or []
        if '极大无关组' in text or '极大线性无关组' in text:
            a=vectors(text)
            if max(a.shape)>5:return []
            steps,m,pivots=gauss(a)
            labels=[fr'\alpha_{{{i+1}}}' for i in pivots]
            steps.append(frame('确定极大无关组','主元列指向原矩阵中对应的向量。',r',\quad '.join(labels)))
            for i in range(a.cols):
                if i in pivots:continue
                expr='+'.join('('+latex(m[r,i])+')'+label for r,label in enumerate(labels) if m[r,i])
                steps.append(frame('读出其余向量的系数','在行最简形的对应列中读取系数。',fr'\alpha_{{{i+1}}}='+(expr or '0')))
            return steps
        rows=mx.extract(stem)
        if not rows:return []
        a,s=mx.parse(rows)
        square=a.rows==a.cols
        if '相似' in text:
            match=re.search(r'\|([+-]?\d{0,4})A([+-]\d{0,4})[EI]\|',text)
            if not square or 'B='+r'\begin' not in text or not match:return []
            x,y=[int(v+'1' if v in ('','+','-') else v) for v in match.groups()]
            target=x*a+y*eye(a.rows)
            expr=match[0]
            other=expr.replace('A','B')
            return [
                frame('确认所求行列式','题目给的是 B，要求的是 A 的矩阵多项式的行列式。',r'B='+tex(a),expr),
                frame('利用相似关系','相似变换保持单位矩阵不变，左右两端的变换矩阵在取行列式后抵消。',
                      r'A=PBP^{-1}',expr[1:-1]+'=P('+other[1:-1]+r')P^{-1}',expr+'='+other),
                frame('先做数乘','每个元素都乘以同一个系数。',expr[1:expr.index('A')+1].replace('A','B')+'='+tex(x*a)),
                frame('再加上单位矩阵的倍数','只调整主对角线，非对角元素保持不变。',other[1:-1]+'='+tex(target)),
                *determinant(target,method,axis),
                frame('回到原题','现在计算的是题目所求的行列式。',expr+'='+other+'='+latex(factor(target.det())))]
        if square and s:
            rank=re.search(r'(?:秩|r|rank)(?:\(A\)|为)?[=为]?([0-4])',text,re.I)
            if rank:return rank_steps(a,s,int(rank[1]),method,axis) or []
            if '行列式' in text or 'vmatrix' in text:return determinant(a,method,axis)
            return []
        if s:return []
        eq=re.search(r'AB=A\+(\d{1,4})B',text)
        if square and (eq or '逆矩阵' in text or 'A^{-1}' in text):
            if eq:
                k=int(eq[1])
                left,b=a-k*eye(a.rows),a
                steps=[frame('先把含 B 的项移到左边','从右侧提取公因子 B，注意乘法顺序。',fr'AB=A+{k}B\quad\Rightarrow\quad(A-{k}I)B=A',fr'A-{k}I='+tex(left))]
            else:
                left,b=a,eye(a.rows)
                steps=[frame('把求逆写成矩阵方程','右侧拼接单位阵，左侧化为单位阵时右侧就是逆矩阵。',r'AX=I,\quad A='+tex(a))]
            if left.det()==0:return [] if eq else [*steps,frame('矩阵不可逆','行列式为零，不能化成单位阵。',r'\det A=0')]
            ops,m,_=gauss(left,b)
            result=m[:,a.cols:]
            return steps+ops+[frame('读出右半部分','将结果乘回原式验证。',('B=' if eq else 'A^{-1}=')+tex(result),
                               (fr'(A-{k}I)B=A' if eq else 'AA^{-1}=I'))]
        if 'vmatrix' in text or ('行列式' in text and not re.search(r'\|[^|]*[+\-^][^|]*\|',text)) or re.search('秩|消元|行变换|阶梯形',text):
            return None
        return []
    except (ValueError, TypeError, ArithmeticError, IndexError, NotImplementedError):
        return []

