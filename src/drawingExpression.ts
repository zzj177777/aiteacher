import {parse, type MathNode, type FunctionNode, type OperatorNode, type SymbolNode, type ConstantNode, type ParenthesisNode} from 'mathjs';

export type Scope = Readonly<Record<string,number>>;
export type Scalar = (scope:Scope, x?:number)=>number;

const unary = new Map<string,(x:number)=>number>([
  ['sin',Math.sin],['cos',Math.cos],['tan',Math.tan],['asin',Math.asin],['acos',Math.acos],
  ['atan',Math.atan],['sinh',Math.sinh],['cosh',Math.cosh],['tanh',Math.tanh],
  ['exp',Math.exp],['log',Math.log],['sqrt',Math.sqrt],['abs',Math.abs],
]);

// Convert only the numeric grammar into closures. Rendering a frame never runs model code,
// resolves object properties, or recompiles a formula at each sample.
export function buildScalar(expression:string, variables:ReadonlySet<string>, legacy=false):Scalar {
  if(typeof expression!=='string'||!expression.trim()||expression.length>(legacy?200:120))throw new Error('表达式长度无效');
  let count=0;
  function read(node:MathNode):Scalar {
    if(++count>120)throw new Error('表达式过于复杂');
    switch(node.type){
      case 'ConstantNode': {
        const value=(node as ConstantNode).value;
        if(typeof value==='number'&&Number.isFinite(value))return ()=>value;
        break;
      }
      case 'SymbolNode': {
        const name=(node as SymbolNode).name;
        if(name==='pi')return ()=>Math.PI;
        if(name==='e')return ()=>Math.E;
        if(variables.has(name)&&/^[abcdtx]$/.test(name))return name==='x'?(_,x)=>x??NaN:scope=>scope[name];
        break;
      }
      case 'ParenthesisNode':return read((node as ParenthesisNode).content);
      case 'FunctionNode': {
        const {fn,args}=node as FunctionNode;
        if(fn.type!=='SymbolNode')break;
        const name=(fn as SymbolNode).name;
        const fn1=unary.get(name);
        if(!fn1)break;
        const [a,b]=args.map(read);
        if(args.length===1)return (s,x)=>fn1(a(s,x));
        if(args.length===2&&name==='log')return (s,x)=>{
          const base=b(s,x);
          return base>0&&base!==1?Math.log(a(s,x))/Math.log(base):NaN;
        };
        break;
      }
      case 'OperatorNode': {
        const {op,args,implicit}=node as OperatorNode;
        if(implicit&&!legacy)break;
        const [a,b]=args.map(read);
        if(args.length===1&&op==='-')return (s,x)=>-a(s,x);
        if(args.length===1&&op==='+')return a;
        if(args.length!==2)break;
        switch(op){
          case '+':return (s,x)=>a(s,x)+b(s,x);
          case '-':return (s,x)=>a(s,x)-b(s,x);
          case '*':return (s,x)=>a(s,x)*b(s,x);
          case '/':return (s,x)=>a(s,x)/b(s,x);
          case '^':return (s,x)=>a(s,x)**b(s,x);
        }
      }
    }
    throw new Error('不支持的函数、变量或运算');
  }
  const evaluate=read(parse(expression));
  return (scope,x)=>{
    const value=evaluate(scope,x);
    return Number.isFinite(value)?value:NaN;
  };
}

export function buildFunction(expression:string):(x:number)=>number {
  const fn=buildScalar(expression,new Set(['x']),true);
  return x=>fn({},x);
}
