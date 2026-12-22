"""Independent checks on strictly parsed numeric exercises. Never evaluate model expressions."""
import re
from functools import lru_cache

MATRIX = re.compile(r'\\begin\{([bpv]?matrix)\}(.{1,650}?)\\end\{\1\}',re.S)


def scalar(text):
    from sympy import Rational
    text = re.sub(r'\\(?:d|t)?frac\{(-?\d+)\}\{(\d+)\}',r'\1/\2',text.strip().replace('−','-'))
    if not re.fullmatch(r'[+-]?\d{1,8}(?:/\d{1,8})?',text) or re.search(r'/0+$',text):
        raise ValueError
    sign = -1 if text.startswith('-') else 1
    return sign*Rational(text.lstrip('+-'))


def matrix(text):
    from sympy import Matrix
    rows = text.strip().split('\\\\')
    if not 1<=len(rows)<=6 or any(r.count('&')>=6 for r in rows):
        raise ValueError
    return Matrix([[scalar(v) for v in row.split('&')] for row in rows])


def result(equal, message):
    return dict(status='pass' if equal else 'conflict',detail=message)


def reference(stem):
    from sympy import latex
    try:
        from .exam_algebra import derive
        hint = derive(stem)
        if hint:return hint
        found = MATRIX.findall(stem)
        if len(found)==1 and '逆矩阵' in stem and '伴随' not in stem:
            return '逆矩阵为 '+latex(matrix(found[0][1]).inv())
        r=numeric(stem,r'\lambda>0' if '正定' in stem else '0')
        return r['detail'] if r else None
    except (ValueError,TypeError,IndexError,ArithmeticError):
        return None


def check(stem,answer):
    from sympy import latex, prod
    # Plain-text variants often delimit rows with semicolons. Keep column spaces until parsed.
    plain = re.fullmatch(r'\s*(?:计算|求)(?:下列)?(?:[二三四五六]阶)?行列式\s*(?:D\s*=\s*)?\|'
                         r'([0-9+\-,，/;；\s−]{3,600})\|\s*(?:的值)?[。．.]?\s*',stem.replace('$',''))
    if plain:
        rows = [re.split(r'(?:\s*[,，]\s*|\s+)', row.strip())
                for row in re.split(r'[;；]',plain[1])]
        if 2<=len(rows)<=6 and all(len(row)==len(rows) for row in rows):
            d=matrix('\\\\'.join('&'.join(row) for row in rows)).det()
            return result(d==scalar(answer.strip(' $。').split('=')[-1]),f'按题中各行独立计算，行列式为 {d}')
    s = re.sub(r'[\s$]','',stem)
    ans = re.sub(r'[\s$。]','',answer).replace(r'\left','').replace(r'\right','')
    found = MATRIX.findall(s)
    if len(found)==1:
        fmt, entries = found[0]
        a = matrix(entries)
        if fmt=='vmatrix' and re.match('^(?:计算|求)(?:下列)?(?:[二三四五六]阶)?行列式',s) and not re.search('余子式|之和|方程',s):
            d = a.det()
            return result(d==scalar(ans.split('=')[-1]),f'原题矩阵精确计算，行列式为 {d}')
        if fmt=='vmatrix' and '余子式之和' in s and '第四行' in s and a.shape==(4,4):
            v = sum((a.cofactor(3,j) if '代数余子式' in s else a.minor(3,j)) for j in range(4))
            return result(v==scalar(ans.split('=')[-1]),f'逐项计算第四行，和为 {v}')
        if re.search(r'逆矩阵|逆阵',s) and '伴随' not in s and a.is_square:
            matches=MATRIX.findall(ans)
            if len(matches)==1:
                inv=matrix(matches[0][1])
                if inv.shape==a.shape:
                    return result((a*inv).is_Identity,'核对原矩阵与所给逆矩阵的乘积是否为单位阵')
        if re.search(r'求矩阵.*的秩[.．。]?$',s):
            return result(a.rank()==scalar(ans.split('=')[-1]),f'独立消元得到秩 {a.rank()}')
        if '特征值' in s and '特征向量' not in s and a.is_square and a.rows<=4:
            vals = ans.split('=')[-1].strip('{}').replace('，',',').split(',')
            if len(vals)==a.rows:
                roots = sorted(scalar(x) for x in vals)
                actual = a.charpoly().all_coeffs()
                from sympy import Poly,Symbol
                x=Symbol('x')
                return result(Poly(prod(x-r for r in roots),x).all_coeffs()==actual,'用特征多项式核对特征值及重数')
    match = re.search(r'三个特征值为([-0-9,，、]+)[，,]矩阵B=A\^2-A\+I[，,]求行列式',s)
    if match:
        roots=[scalar(x) for x in re.split('[,，、]',match[1])]
        if len(roots)==3:
            v=prod(x*x-x+1 for x in roots)
            return result(v==scalar(ans.split('=')[-1]),f'由三个特征值独立计算多项式特征值之积为 {v}')
    if '正定' in s and '取值范围' in s and r'\lambda' in s:
        from sympy import zeros
        expr=s.split('=')[-1].split('为正定')[0].replace('{','').replace('}','')
        if not expr.endswith(r'\lambdax_3^2'):raise ValueError
        a=zeros(3)
        terms=re.findall(r'[+-]?[^+-]+',expr)
        if ''.join(terms)!=expr:raise ValueError
        for term in terms[:-1]:
            m=re.fullmatch(r'([+-]?\d{0,5})x_([123])(?:\^2|x_([123]))',term)
            if not m:raise ValueError
            c=scalar(m[1]+'1' if m[1] in ('','+','-') else m[1])
            i,j=int(m[2])-1,int(m[3] or m[2])-1
            a[i,j]+=c/2
            a[j,i]+=c/2
        if a[0,0]>0 and a[:2,:2].det()>0:
            bound=-a.det()/a[:2,:2].det()
            m=re.fullmatch(r'\\lambda>(-?\d+(?:/\d+)?)',ans)
            if m:return result(scalar(m[1])==bound,f'顺序主子式判定下界为 {bound}，不含端点')


@lru_cache(maxsize=256)
def numeric(stem,answer):
    try:
        from .exam_algebra import derive
        return derive(stem,answer) or check(stem,answer.replace('λ',r'\lambda'))
    except (ValueError,TypeError,IndexError,ZeroDivisionError,ArithmeticError):
        return None


def verify(item,a):
    if not a['answer'] or a.get('missing'):
        return dict(status='review',detail='题面或条件仍需核对')
    if item['graph']=='linear-algebra' and not item.get('choices') and '证明' not in item['stem']:
        checked=numeric(item['stem'],a['answer'])
        if checked:
            return checked
    return dict(status='review',detail='未做独立数学校验，请核对推导')
