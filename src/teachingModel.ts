import {buildScalar, type Scalar, type Scope} from './drawingExpression';

export const inks = {blue:'#305fcc',green:'#087c69',orange:'#c16117',purple:'#7351b7',red:'#c63353'};
type ObjectKind = 'point'|'vector'|'segment'|'polygon'|'circle'|'curve';
export type ModelParameter = {name:string;label:string;min:number;max:number;step:number;value:number};
type ModelObject = {kind:ObjectKind;coords:string[];color?:keyof typeof inks;label?:string};
export type ModelFields = {
  preset?:string;
  parameters?:ModelParameter[];
  duration?:number;
  objects?:ModelObject[];
  readouts?:{label:string;expression:string}[];
  x_min?:number;x_max?:number;y_min?:number;y_max?:number;
};


const colors=Object.values(inks);
const arity={point:2,vector:4,segment:4,circle:3,curve:1};
const validLabel=(label:string)=>typeof label==='string'&&label.length<=32;
function check(valid:boolean){
  if(!valid)throw new Error('模型数据无效');
}

// Recheck persisted lesson data as well as freshly validated server responses.
export function prepareModel(spec:ModelFields){
  const {parameters=[],duration,objects=[],readouts=[],x_min=-5,x_max=5,y_min=-5,y_max=5}=spec;
  const variables=new Set<string>();
  const initial:Record<string,number>={};
  check(parameters.length<=4&&readouts.length<=6&&objects.length>0&&objects.length<=20);
  if(duration!==undefined){
    check(Number.isFinite(duration)&&duration>=1&&duration<=30);
    variables.add('t');
  }
  for(const {name,label,min,max,step,value} of parameters){
    check(/^[abcd]$/.test(name)&&!variables.has(name)&&validLabel(label));
    check([min,max,step,value].every(Number.isFinite)&&min<max&&step>0&&min<=value&&value<=max);
    initial[name]=value;
    variables.add(name);
  }
  const coords=[x_min,x_max,y_min,y_max];
  check(coords.every(n=>Number.isFinite(n)&&Math.abs(n)<=10000)&&x_max-x_min>1e-6&&y_max-y_min>1e-6);
  const withX=new Set([...variables,'x']);
  let curves=0;
  const items=objects.map(({kind,coords,label='',color},i)=>{
    const n=coords.length;
    check(kind==='polygon'?n%2===0&&n>=6&&n<=24:Object.hasOwn(arity,kind)&&n===arity[kind]);
    check((color===undefined||Object.hasOwn(inks,color))&&validLabel(label));
    if(kind==='curve')check(++curves<=4);
    const values=coords.map(expression=>buildScalar(expression,kind==='curve'?withX:variables));
    const matrixLabel=spec.preset==='linear_transform'&&kind==='polygon'?(i===0?'单位正方形':'变换后'):'';
    return {kind,values,label:label||matrixLabel,ink:color?inks[color]:colors[i%colors.length],formula:kind==='curve'?coords[0]:''};
  });
  const outputs=readouts.map(({label,expression})=>{
    check(validLabel(label));
    return {label,compute:buildScalar(expression,variables)};
  });
  return {preset:spec.preset,items,initial,parameters,outputs,duration,x_min,x_max,y_min,y_max};
}
export type Model = ReturnType<typeof prepareModel>;

export function formatNumber(n:number){
  return Number.isFinite(n)?String(Number(n.toPrecision(6))):'未定义';
}

function tickMarks(start:number,end:number,pixels:number,minPixels:number){
  const target=(end-start)*minPixels/pixels;
  const magnitude=10**Math.floor(Math.log10(target));
  const step=([1,2,5,10].find(v=>v*magnitude>=target)??10)*magnitude;
  const first=Math.ceil(start/step);
  const ticks:number[]=[];
  for(let i=0;i<40&&(first+i)*step<=end+step*1e-8;i++)ticks.push((first+i)*step);
  return ticks;
}

// The horizontal and vertical units of geometry must match, even on a phone.
// Pad the shorter extent so a circle is never distorted into an ellipse.
export function makeViewport(model:Model,width:number){
  const {x_min,x_max,y_min,y_max}=model;
  const dx=x_max-x_min,dy=y_max-y_min;
  const w=Math.max(180,Math.round(width));
  const h=Math.round(Math.max(215,Math.min(370,w*dy/dx)));
  const geometry=model.items.some(item=>item.kind!=='curve');
  const sx=(w-42)/dx,sy=(h-42)/dy;
  const unitX=geometry?Math.min(sx,sy):sx,unitY=geometry?Math.min(sx,sy):sy;
  const cx=(x_min+x_max)/2,cy=(y_min+y_max)/2;
  const x=(v:number)=>w/2+(v-cx)*unitX;
  const y=(v:number)=>h/2-(v-cy)*unitY;
  const xTicks=tickMarks(cx-(w/2-12)/unitX,cx+(w/2-12)/unitX,w-24,54);
  const yTicks=tickMarks(cy-(h/2-10)/unitY,cy+(h/2-10)/unitY,h-20,40);
  return {w,h,x,y,unitX,xTicks,yTicks,x_min,x_max};
}
export type Viewport=ReturnType<typeof makeViewport>;

// Stay within a bounded sample budget. Break paths across domain gaps and
// asymptotes instead of drawing a spurious vertical line through the graph.
export function curvePath(fn:Scalar,scope:Scope,view:Viewport){
  const {x,y,w,h,x_min,x_max}=view;
  const count=Math.min(900,Math.ceil(w*1.5));
  let path='',lastY=NaN,drawn=false;
  for(let i=0;i<=count;i++){
    const u=x_min+(x_max-x_min)*i/count;
    const v=y(fn(scope,u));
    if(!Number.isFinite(v)||Math.abs(v)>h*100){lastY=NaN;continue;}
    const jump=Math.abs(v-lastY)>h;
    const mid=jump?y(fn(scope,u-(x_max-x_min)/(2*count))):0;
    const connected=Number.isFinite(lastY)&&(!jump||Math.abs(mid-(lastY+v)/2)<h/3);
    if(connected)drawn=true;
    path+=(connected?'L':'M')+x(u).toFixed(2)+' '+v.toFixed(2);
    lastY=v;
  }
  return drawn?path:'';
}
