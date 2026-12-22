"""Bounded exact computations for common linear algebra exercise formats."""
import re

from .exam_check import MATRIX, scalar, matrix, result


def vectors(s):
    from sympy import Matrix
    raw = re.findall(r'\\alpha_?\{?\d\}?=\(([-+\d,，/]{3,80})\)',s)
    if not 1<=len(raw)<=6:
        raise ValueError
    values = [re.split('[,，]',x) for x in raw]
    if max(map(len,values))>6:raise ValueError
    return Matrix([[scalar(v) for v in row] for row in values]).T


def equations(s):
    from sympy import Matrix
    rows = []
    for row in s.split(r'\begin{cases}')[-1].split(r'\end{cases}')[0].split('\\\\'):
        if row.startswith(r'\left\{'):raise ValueError
        row=row.replace('&','').removeprefix(r'\begin{aligned}').removesuffix(r'\end{aligned}')
        lhs,rhs = row.split('=')
        terms = re.findall(r'([+-]?\d{0,5})x_([1-6])',lhs)
        if not terms or ''.join(c+'x_'+i for c,i in terms)!=lhs or len(terms)>10:raise ValueError
        line=[0]*6
        for c,j in terms:line[int(j)-1]+=scalar(c+'1' if c in ('','-','+') else c)
        rows.append((line,scalar(rhs)))
        if len(rows)>6:raise ValueError
    n=max(map(int,re.findall(r'x_([1-6])',s)))
    return Matrix([r[:n]+[b] for r,b in rows])


def answer_matrix(ans):
    found=MATRIX.findall(ans)
    if len(found)==1:return matrix(found[0][1])
    value=ans.split('=')[-1].replace('，',',')
    if re.fullmatch(r'\[[-+\d/,;]{1,500}\]',value):
        return matrix('\\\\'.join(row.replace(',','&') for row in value[1:-1].split(';')))
    if not re.fullmatch(r'\[\[[-+\d/,.\[\]]{1,500}\]\]',value):raise ValueError
    return matrix('\\\\'.join(row.replace(',','&') for row in value[2:-2].split('],[')))


def coordinate_vectors(ans):
    from sympy import Matrix
    for raw in re.findall(r'[(（\[]([-+\d/,，]{3,100})[）)\]]',ans):
        yield Matrix([scalar(v) for v in re.split('[,，]',raw)])


def derive(s,ans=None):
    """With no answer return an exact hint. Otherwise check only the indicated claim."""
    from sympy import Matrix, Symbol, eye, linsolve, zeros, latex, roots
    s=re.sub(r'[\s$]','',s)
    if r'\begin{aligned}' in s and r'\end{aligned}' in s:
        s=s.replace(r'\begin{aligned}',r'\begin{cases}').replace(r'\end{aligned}',r'\end{cases}')
    if ans is not None:
        ans=re.sub(r'[\s$。]','',ans).replace('−','-')
    def value(v,why):
        if ans is None:return why+'，结果 '+str(v)
        return result(v==scalar(ans.split('=')[-1]),why+'，结果 '+str(v))
    def mat(m,why):
        if ans is None:return why+'，结果 '+str(m.tolist())
        return result(m==answer_matrix(ans),why+'，与精确矩阵逐项比对')
    power=re.search(r'三阶方阵，且\|A\|=([+-]?\d+)。则\|-A\^2A\^\{(?:T|\\mathrm\{T\})\}\|=',s)
    if power:
        return value(-scalar(power[1])**3,'按矩阵阶数提出负号，再用乘法与转置性质')
    det=re.search(r'均为(\d)阶矩阵，\|A\|=([-\d]+)，\|B\|=([-\d]+)，求\|(-?\d+)\(A\^\{T\}B\^\{-1\}\)\^\{-1\}\|',s)
    if det:
        n,a,b,c=det.groups()
        return value(scalar(c)**int(n)*scalar(b)/scalar(a),'先对乘积取逆，数乘因子取矩阵阶数次幂')
    if '相似于' in s and '特征值为' in s and '|B|' in s:
        from sympy import prod
        vals=re.search(r'特征值为([0-9,-]+)，则\|B\|',s)
        if vals:return value(prod(scalar(v) for v in vals[1].split(',')),'相似矩阵行列式相同')
    found=MATRIX.findall(s)
    if len(found)==2 and 'AX+B=X' in s:
        a,b=[matrix(entries) for _,entries in found]
        return mat((eye(a.rows)-a).inv()*b,'解 (I−A)X=B')
    if len(found)==1:
        fmt,entries=found[0]
        if '相似' in s and '|2A-E|' in s and 'B=' in s:
            a=matrix(entries)
            return value((2*a-eye(a.rows)).det(),'相似不改变矩阵多项式的行列式')
        if 'A^2+3X=AX+9E' in s:
            a=matrix(entries)
            eye3=3*eye(a.rows)
            if (a-eye3).det()!=0:return mat(a+eye3,'移项后左乘 A−3I 的逆矩阵')
        if '伴随矩阵' in s and '可逆' in s:return None
        if ('r(A)=2' in s or '秩(A)=2' in s or '秩r(A)=2' in s) and re.search(r'\\lambda|k',entries):
            t=Symbol('t')
            rows=entries.replace(r'\lambda','k').split('\\\\')
            if len(rows)!=3 or any(row.count('&')!=2 for row in rows):raise ValueError
            a=Matrix([[t if c=='k' else scalar(c) for c in row.split('&')] for row in rows])
            det=a.det()
            candidates=roots(det,t)
            if sum(candidates.values())==det.as_poly(t).degree():
                valid=[u for u in candidates if a.subs(t,u).rank()==2]
                if len(valid)==1 and valid[0].is_rational:return value(valid[0],'令三阶行列式为零并验证秩恰为 2')
        if '余子式' not in s and fmt!='vmatrix' and not ('向量' in s or '特征值' in s):
            a=matrix(entries)
            if '伴随矩阵' in s:return mat(a.adjugate(),'由代数余子式转置')
            if 'AB=A+2B' in s:return mat((a-2*eye(a.rows)).inv()*a,'解 (A−2I)B=A')
            if '逆矩阵' in s or r'\end{pmatrix}^{-1}=' in s:return mat(a.inv(),'求逆并核对单位阵')
    if '实对称矩阵' in s and '特征向量' in s and r'\alpha' in s:
        v=vectors(s)
        if v.shape==(3,2) and v[:,0].dot(v[:,1])==0:
            w=v[:,0].cross(v[:,1])
            if w.is_zero_matrix:raise ValueError
            if ans is None:return '第三个方向是两个向量的叉积 '+str(list(w))+'，任意非零倍均可'
            candidate=next(coordinate_vectors(ans),None)
            if candidate is not None and len(candidate)==3:
                return result(not candidate.is_zero_matrix and (v.T*candidate).is_zero_matrix,'核对向量方向非零且与前两个向量正交')
    if '线性相关' in s and re.search(r'\\alpha_1=\(',s):
        rows=re.findall(r'\\alpha_\d=\(([-\d,akt]+)\)',s)
        if len(rows)==3 and all(r.count(',')==2 for r in rows):
            t=Symbol('t')
            a=Matrix([[t if x in ('k','t','a') else scalar(x) for x in r.split(',')] for r in rows])
            poly=a.det().as_poly(t)
            if poly.degree()==1:return value(-poly.nth(0)/poly.nth(1),'三向量构成的行列式为零')
    if '施密特' in s and '单位正交' in s and ans is not None:
        a=vectors(s)
        cols=list(coordinate_vectors(ans))
        roots=re.findall(r'/√(\d{1,8})',ans)
        if len(cols)==len(roots)==a.cols and all(len(x)==a.rows for x in cols):
            m=Matrix.hstack(*cols)
            d=Matrix.diag(*(scalar(x) for x in roots))
            return result(m.T*m==d and d.det()!=0 and m.rank()==a.rank()==a.row_join(m).rank(),
                          '核对各向量的长度、相互正交性以及张成的子空间')
    if re.search('极大(?:线性)?无关组',s) and ans is not None:
        a=vectors(s)
        normalized=ans.translate(str.maketrans('₁₂₃₄','1234')).replace('α','v')
        m=re.fullmatch(r'[^v]*v1[,、，]v2[,、，]v3[；;，,]v4=(.+)',normalized)
        if a.cols==4 and m:
            expr=m[1].rstrip('.')
            frac=re.fullmatch(r'\(([^()]+)\)/(\d{1,6})',expr)
            div=scalar(frac[2]) if frac else 1
            expr=frac[1] if frac else expr
            terms=re.findall(r'([+-]?\d{0,6})v([123])',expr)
            if terms and div and ''.join(x+'v'+j for x,j in terms)==expr:
                coeff=zeros(3,1)
                for x,j in terms:
                    coeff[int(j)-1]+=scalar(x+'1' if x in ('','-','+') else x)/div
                return result(a[:,:3].rank()==3 and a[:,:3]*coeff==a[:,3],
                              '验证前三列线性无关并将表示系数代回原向量')
    if re.search('极大(?:线性)?无关组',s) and ans is None:
        a=vectors(s)
        r,pivots=a.rref()
        return '原矩阵主列序号 '+str([x+1 for x in pivots])+'，行最简形 '+str(r.tolist())
    if r'\begin{cases}' in s and '通解' in s:
        aug=equations(s)
        a,b=aug[:,:-1],aug[:,-1]
        if ans is None:return '增广矩阵行最简形 '+str(aug.rref()[0].tolist())+'；通解 '+str(linsolve((a,b)))
        vs=[v for v in coordinate_vectors(ans) if len(v)==a.cols]
        if vs and any(a*v!=b and not (a*v).is_zero_matrix for v in vs):
            return result(False,'所给向量代回方程，既非特解也非齐次解')
        if len(vs)>1 and len(vs)==1+a.cols-a.rank() and a*vs[0]==b and all((a*v).is_zero_matrix for v in vs[1:]):
            return result(Matrix.hstack(*vs[1:]).rank()==len(vs)-1,'验证特解、齐次解向量与基础解系维数')
    if '二次型' in s and '正交' in s and '标准形' in s and 'x_3' in s and '化' in s:
        expr=re.split(r'化为|化成|为标准形|，',s.split('=')[1])[0]
        terms=re.findall(r'[+-]?[^+-]+',expr)
        if len(terms)>12 or ''.join(terms)!=expr:raise ValueError
        a=zeros(3)
        for term in terms:
            m=re.fullmatch(r'([+-]?\d{0,4})x_([123])(?:\^2|x_([123]))',term)
            if not m:raise ValueError
            v=scalar(m[1]+'1' if m[1] in ('','-','+') else m[1])
            i,j=int(m[2])-1,int(m[3] or m[2])-1
            a[i,j]+=v/2
            a[j,i]+=v/2
        if max(abs(x) for x in a)>100:return None
        if ans is None:
            return '对称矩阵 '+str(a.tolist())+'；特征值及特征向量基 '+str(a.eigenvects())[:800]
        cols=list(coordinate_vectors(ans))
        if len(cols)==3 and all(len(x)==3 for x in cols) and 'Q的列为' in ans and '，f=' in ans:
            q=Matrix.hstack(*cols)
            ds=[scalar(x or '1') for x in re.findall(r'\)ᵀ(?:/√(\d{1,8}))?(?=[、，])',ans)]
            expr=ans.split('，f=')[-1]
            terms=re.findall(r'([+-]?\d{0,5})y([₁₂₃])²',expr)
            if len(ds)==3 and terms and ''.join(x+'y'+j+'²' for x,j in terms)==expr:
                d=zeros(3)
                for x,j in terms:
                    idx='₁₂₃'.index(j)
                    d[idx,idx]+=scalar(x+'1' if x in ('','-','+') else x)
                return result(min(ds)>0 and q.T*q==Matrix.diag(*ds) and a*q==q*d,'核对单位正交性，以及特征向量和标准形系数逐列对应')
        return dict(status='review',detail='独立算得特征值及重数 '+str(a.eigenvals())+'，请核对变换矩阵与排列')
