"""Bounded arithmetic on rational polynomials. Never execute student/model code."""
from fractions import Fraction
import re
import unicodedata

from .math_engine import number


def normalize(text):
    text = unicodedata.normalize('NFKC', text.replace('²','^2').replace('³','^3'))
    text = text.replace('−','-').replace('×','*').replace('÷','/').replace('·','*')
    text = re.sub(r'\\(?:left|right|[,;!])', '', text)
    text = re.sub(r'\\(?:times|cdot)', '*', text)
    text = re.sub(r'\\[dt]?frac\{([+-]?\d+)\}\{(\d+)\}',r'(\1/\2)',text)
    text = re.sub(r'\^\{(\d)\}', r'^\1',text)
    return re.sub(r'x_(?:\{([123])\}|([123]))',lambda m: 'xyz'[int(m[1] or m[2])-1],text)


def bounded(poly):
    if any(len(k)>4 or abs(v.numerator)>10**12 or v.denominator>10**9 for k,v in poly.items()):
        raise ValueError()
    return {k:v for k,v in poly.items() if v}


def multiply(left,right):
    out={}
    for k,a in left.items():
        for j,b in right.items():
            key=''.join(sorted(k+j))
            out[key]=out.get(key,0)+a*b
    return bounded(out)


class Parser:
    def __init__(self,text):
        text=normalize(text).strip('$ ')
        if len(text)>240 or re.search(r'\d\s+\d',text):
            raise ValueError()
        text=re.sub(r'\s+','',text)
        text=re.sub(r'(?<=[\dxyz)])(?=[(xyz])|(?<=\))(?=\d)', '*', text)
        self.parts=re.findall(r'\d+(?:\.\d+)?|[xyz()+*/^-]',text)
        if ''.join(self.parts)!=text or len(self.parts)>100:
            raise ValueError()
        self.at=0

    def take(self,values):
        if self.at<len(self.parts) and self.parts[self.at] in values:
            self.at+=1
            return self.parts[self.at-1]
        return None

    def factor(self):
        negative=self.take(('+','-'))=='-'
        if self.take(('(',)):
            base=self.expression()
            if not self.take((')',)):
                raise ValueError()
        elif self.at<len(self.parts):
            token=self.parts[self.at]
            self.at+=1
            base={token:Fraction(1)} if token in 'xyz' else {'':number(token)}
        else:
            raise ValueError()
        if self.take(('^',)):
            power=self.take(('1','2','3','4'))
            if not power:
                raise ValueError()
            value=base
            for _ in range(int(power)-1):
                value=multiply(value,base)
            base=value
        return bounded({k:-v if negative else v for k,v in base.items()})

    def term(self):
        value=self.factor()
        while op:=self.take(('*','/')):
            right=self.factor()
            if op=='/':
                if set(right)!={''}:
                    raise ValueError()
                right={'':1/right['']}
            value=multiply(value,right)
        return value

    def expression(self):
        value=self.term()
        while op:=self.take(('+','-')):
            for key,coef in self.term().items():
                value[key]=value.get(key,0)+(coef if op=='+' else -coef)
            value=bounded(value)
        return value


def polynomial(text):
    parser=Parser(text)
    result=parser.expression()
    if parser.at!=len(parser.parts):
        raise ValueError()
    return result


def scalar(text):
    result=polynomial(text)
    if set(result)-{''}:
        raise ValueError()
    return result.get('',Fraction(0))


def matrix(text):
    text=normalize(text).strip('$ ')
    tex=re.fullmatch(r'\\begin\{([bpv]?matrix)\}(.+)\\end\{\1\}',text,re.S)
    if tex:
        rows=[r.split('&') for r in tex[2].split('\\\\')]
    else:
        text=re.sub(r'[\])]\s*,?\s*[\[(]',';',text)
        rows=[re.split(r'\s*,\s*|\s+',r.strip(' []()')) for r in re.split(r'[;\n]',text)]
    if not 2<=len(rows)<=4 or not 2<=len(rows[0])<=4 or any(len(r)!=len(rows[0]) for r in rows):
        raise ValueError()
    return [[scalar(v) for v in r] for r in rows]


def matrix_result(op, matrices):
    a=matrices[0]
    n,m=len(a),len(a[0])
    if op=='transpose':
        return list(map(list,zip(*a)))
    if op=='product':
        if len(matrices)!=2 or m!=len(matrices[1]):
            raise ValueError()
        return [[sum(x*y for x,y in zip(row,col)) for col in zip(*matrices[1])] for row in a]
    if n!=m and op!='rank':
        raise ValueError()
    work=[row+[Fraction(i==j) for j in range(n)] for i,row in enumerate(a)]
    rank,det=0,Fraction(1)
    for c in range(m):
        pivot=next((r for r in range(rank,n) if work[r][c]),None)
        if pivot is None:
            continue
        if pivot!=rank:
            work[pivot],work[rank]=work[rank],work[pivot]
            det=-det
        scale=work[rank][c]
        det*=scale
        work[rank]=[v/scale for v in work[rank]]
        for r in range(n):
            if r!=rank:
                work[r]=[v-work[r][c]*x for v,x in zip(work[r],work[rank])]
        rank+=1
    if op=='rank':
        return Fraction(rank)
    if op=='determinant':
        return det if rank==n else Fraction(0)
    if op=='inverse' and rank==n:
        return [r[m:] for r in work]
    raise ValueError()
