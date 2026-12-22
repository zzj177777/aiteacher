import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {Scope} from './drawingExpression';
import {curvePath,formatNumber,makeViewport,type Model,type Viewport} from './teachingModel';

const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));

function Grid({view}:{view:Viewport}){
  const {w,h,x,y,xTicks,yTicks}=view;
  const baseline=clamp(y(0),2,h-2),axis=clamp(x(0),2,w-2);
  const bottom=baseline>h-26,left=axis<38;
  return <g className="model-grid">
    {xTicks.map(t=><line key={'x'+t} x1={x(t)} x2={x(t)} y1={0} y2={h}/>)}
    {yTicks.map(t=><line key={'y'+t} x1={0} x2={w} y1={y(t)} y2={y(t)}/>)}
    {y(0)>=0&&y(0)<=h&&<path d={'M0 '+baseline+'H'+w}/>}
    {x(0)>=0&&x(0)<=w&&<path d={'M'+axis+' 0V'+h}/>}
    {xTicks.map(t=><text key={'xt'+t} x={x(t)} y={baseline+(bottom?-7:15)} textAnchor="middle">{formatNumber(t)}</text>)}
    {yTicks.map(t=>t!==0&&<text key={'yt'+t} x={axis+(left?7:-7)} y={y(t)+4} textAnchor={left?'start':'end'}>{formatNumber(t)}</text>)}
    <text x={w-10} y={baseline+(bottom?-9:baseline<18?16:-7)} textAnchor="end" fontStyle="italic">x</text>
    <text x={axis+(axis>w-18?-13:8)} y={15} fontStyle="italic">y</text>
  </g>;
}

type Label={x:number;y:number;ink:string;text:string};
function shapes(model:Model,scope:Scope,view:Viewport,ghost=false){
  const {x,y,unitX,w,h}=view;
  const labels:Label[]=[];
  let missing=0;
  const items=model.items.map(({kind,ink,values,label},i)=>{
    // In the vertex-form preset a = 0 leaves a constant function.
    if(model.preset==='parabola'&&scope.a===0&&kind!=='curve')return null;
    const props={stroke:ghost?'#526079':ink,strokeWidth:ghost?1.5:2.2,fill:'none',strokeDasharray:ghost?'5 4':undefined};
    const placeLabel=(a:number,b:number)=>{
      if(!ghost&&label&&label.length<=8&&a>0&&a<w&&b>0&&b<h){
        const width=label.length*13;
        const lx=clamp(a+8,4,w-width);
        let ly=clamp(b-9,17,h-5);
        for(const other of labels){
          if(Math.abs(other.x-lx)<width+8&&Math.abs(other.y-ly)<17)ly=clamp(ly+27,17,h-5);
        }
        labels.push({x:lx,y:ly,ink,text:label});
      }
    };
    const invalid=()=>{missing++;return null;};
    if(kind==='curve'){
      const d=curvePath(values[0],scope,view);
      return d?<path key={i} {...props} d={d}/>:invalid();
    }
    const coords=values.map(fn=>fn(scope));
    if(!coords.every(Number.isFinite))return invalid();
    const pixels=coords.map((v,index)=>index%2?y(v):x(v));
    if(pixels.some(v=>Math.abs(v)>1e8))return invalid();
    const [a,b,c,d]=pixels;
    switch(kind){
      case 'point':
        placeLabel(a,b);
        return <circle key={i} {...props} cx={a} cy={b} r={4.5} fill={ghost?'white':ink} stroke={ghost?props.stroke:'white'}/>;
      case 'circle': {
        if(coords[2]<=0)return invalid();
        const radius=unitX*coords[2];
        placeLabel(a,b-radius);
        return <circle key={i} {...props} cx={a} cy={b} r={radius} fill={ink} fillOpacity={ghost?0:.055}/>;
      }
      case 'polygon':
        return <polygon key={i} {...props} points={pixels.join(' ')} fill={ink} fillOpacity={ghost?0:.12}/>;
      case 'segment':
        placeLabel((a+c)/2,(b+d)/2);
        return <line key={i} {...props} x1={a} x2={c} y1={b} y2={d}/>;
      case 'vector': {
        const length=Math.hypot(c-a,d-b);
        const angle=Math.atan2(d-b,c-a)*180/Math.PI;
        const head=Math.min(9,length*.45);
        placeLabel(c,d);
        return <g key={i} transform={`translate(${a} ${b}) rotate(${angle})`}>
          {length<.01?<circle r={2.5} fill={props.stroke}/>:<>
            <line {...props} x1={0} x2={length-head*.65} y1={0} y2={0} strokeWidth={ghost?1.5:2.8}/>
            <path d={`M${length} 0l${-head} ${head*.48}v${-head*.96}Z`} fill={props.stroke}/>
          </>}
        </g>;
      }
    }
  });
  return {items,labels,missing};
}

// Keep the unit square readable at the default transform while allowing
// large shears. The reference and current parallelograms share one scale.
function matrixExtent({a,b,c,d}:Scope){
  return Math.max(2,Math.abs(a+b),Math.abs(c+d))+.25;
}

export default function ModelPlot({model,scope,baseline,title}:{model:Model;scope:Scope;baseline:Scope|null;title:string}){
  const ref=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(360);
  useLayoutEffect(()=>{
    const element=ref.current!;
    const measure=()=>setWidth(element.clientWidth);
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return ()=>observer.disconnect();
  },[]);
  const r=model.preset==='linear_transform'?Math.max(matrixExtent(scope),baseline?matrixExtent(baseline):0):0;
  const view=useMemo(()=>makeViewport(r?{...model,x_min:-r,x_max:r,y_min:-r,y_max:r}:model,width),[model,width,r]);
  const comparison=useMemo(()=>baseline&&shapes(model,baseline,view,true),[model,view,baseline]);
  const {items,labels,missing}=shapes(model,scope,view);
  return <div className="model-plot" ref={ref}>
    <svg viewBox={`0 0 ${view.w} ${view.h}`} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
      <Grid view={view}/>
      {comparison&&<g className="model-overlay" opacity={.7}>{comparison.items}</g>}
      <g className="model-scene" strokeLinecap="round" strokeLinejoin="round">{items}</g>
      {labels.map(({x,y,ink,text},i)=><text key={i} x={x} y={y} fill={ink} className="model-label">{text}</text>)}
    </svg>
    {missing>0&&<div className="model-warning">{missing} 个图形在当前范围或参数下无法绘制</div>}
  </div>;
}
