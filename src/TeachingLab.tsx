import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowRight,FlaskConical,Pause,Play,RotateCcw,Layers} from 'lucide-react';
import type {DrawingSpec} from './TeachingDrawing';
import type {Scope} from './drawingExpression';
import {prepareModel,formatNumber,type Model} from './teachingModel';
import ModelPlot from './ModelPlot';
import RichText from './RichText';

type LabProps={spec:DrawingSpec;kind:string;onDraft?:(text:string)=>boolean};

function describe(model:Model,scope:Scope){
  return [
    ...model.parameters.map(p=>p.label+' = '+formatNumber(scope[p.name])),
    ...(model.duration?['进度 t = '+formatNumber(scope.t)]:[]),
    ...model.outputs.map(o=>o.label+' = '+formatNumber(o.compute(scope))),
  ].join('，');
}

function Experiment({spec,model,kind,onDraft}:LabProps&{model:Model}){
  const {duration,parameters,initial,outputs,items}=model;
  const [params,setParams]=useState(initial);
  const [t,seek]=useState(0);
  const [speed,setSpeed]=useState(1);
  const [playing,play]=useState(false);
  const [baseline,compare]=useState<Scope|null>(null);
  const [draftError,showError]=useState(false);
  const frame=useRef<HTMLElement>(null);
  const caption=useMemo(()=><RichText text={spec.caption}/>,[spec.caption]);
  const movable=Boolean(duration||parameters.length);
  const scope:Scope={...params,t};
  // Start only on an explicit click. Seek or leave the scene to pause.
  useEffect(()=>{
    if(!duration||!playing)return;
    let raf=0,last=performance.now(),progress=t;
    const tick=(now:number)=>{
      if(now-last>=1000/30){
        progress=Math.min(1,progress+(now-last)*speed/(1000*duration));
        last=now;
        seek(progress);
      }
      if(progress<1)raf=requestAnimationFrame(tick);
      else play(false);
    };
    raf=requestAnimationFrame(tick);
    const stop=()=>play(false);
    const observer=new IntersectionObserver(([entry])=>{if(!entry.isIntersecting)stop();});
    observer.observe(frame.current!);
    document.addEventListener('visibilitychange',stop);
    return ()=>{
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener('visibilitychange',stop);
    };
  },[playing,speed,duration]);

  function ask(){
    play(false);
    const text=['在「'+spec.title+'」中，',baseline?'对照组为 '+describe(model,baseline)+'。':'',
      '当前数据为 '+describe(model,scope)+'。',baseline?'为什么会发生这样的变化？':'这个结果说明了什么？'].join('');
    showError(!onDraft?.(text));
  }

  return <figure ref={frame} className="teaching-drawing model-lab" aria-label={spec.title} aria-live="off">
    <figcaption>
      <span className="model-kind"><FlaskConical size={15}/>{kind}</span>
      <strong>{spec.title}</strong>
    </figcaption>
    <div className="model-caption">{caption}</div>
    <div className={'model-layout'+(parameters.length?' with-controls':'')}>
      <div className="model-stage">
        <ModelPlot model={model} scope={scope} baseline={baseline} title={spec.title}/>
        <div className="model-key">
          {items.map(({ink,formula,label,kind},i)=>(formula||label&&(label.length>8||kind==='polygon'))&&
            <span key={i}><i style={{background:ink}}/>{label}{formula&&<code>y = {formula}</code>}</span>)}
          {baseline&&<span className="model-key-ghost"><i/>对照组</span>}
        </div>
        {duration&&<div className="model-player">
          <button type="button" className="model-toggle" aria-label={playing?'暂停动画':'播放动画'} onClick={()=>{
            if(t>=1)seek(0);
            play(!playing);
          }}>{playing?<Pause size={15}/>:<Play size={15}/>}</button>
          <input aria-label="动画进度" type="range" min={0} max={1} step={.001} value={t}
            aria-valuetext={Math.round(t*100)+'%'} onChange={e=>{play(false);seek(e.currentTarget.valueAsNumber);}}/>
          <span>{Math.round(t*100)}%</span>
          <select aria-label="播放速度" value={speed} onChange={e=>setSpeed(+e.target.value)}>
            {[.5,1,2].map(v=><option key={v} value={v}>{v}×</option>)}
          </select>
        </div>}
      </div>
      {parameters.length>0&&<div className="model-parameters">
        {model.preset==='linear_transform'&&<div className="model-matrix">
          <span>A =</span>
          <div aria-label="当前变换矩阵">
            {['a','b','c','d'].map(key=><span key={key}>{formatNumber(scope[key])}</span>)}
          </div>
        </div>}
        {parameters.map(p=><label key={p.name}>
          <span>{p.label}</span><b>{formatNumber(params[p.name])}</b>
          <input type="range" aria-label={p.label} min={p.min} max={p.max} step={p.step} value={params[p.name]}
            onChange={e=>setParams({...params,[p.name]:e.currentTarget.valueAsNumber})}/>
        </label>)}
      </div>}
    </div>
    {model.preset==='parabola'&&scope.a===0&&<div role="status" className="model-warning">
      当 a = 0 时，函数变为常数 y = {formatNumber(scope.c)}，此时没有唯一的顶点和对称轴。
    </div>}
    {!!outputs.length&&<div className="model-readouts">
      {outputs.map(({label,compute},i)=><div key={i}>
        <span>{label}</span>
        <output aria-live="off" aria-label={label}>{formatNumber(compute(scope))}</output>
        {baseline&&<small>对照 {formatNumber(compute(baseline))}</small>}
      </div>)}
    </div>}
    {baseline&&<div className="model-comparison">对照组 · {describe(model,baseline)}</div>}
    <div className="model-actions">
      {movable&&<>
        <button type="button" onClick={()=>{play(false);seek(0);setSpeed(1);setParams(initial);compare(null);showError(false);}}>
          <RotateCcw size={14}/>重置
        </button>
        <button type="button" aria-pressed={!!baseline} onClick={()=>compare(baseline?null:scope)}>
          <Layers size={14}/>{baseline?'取消对照':'设为对照'}
        </button>
      </>}
      {onDraft&&(movable||outputs.length>0)&&<button type="button" className="model-draft" onClick={ask} title="将实验数据填入聊天框，确认后再发送">
        带入提问<ArrowRight size={14}/>
      </button>}
    </div>
    {draftError&&<div className="model-warning" role="alert">聊天框剩余字数不够，缩短草稿后再试。</div>}
    <details><summary>查看模型公式和参数</summary><pre>{JSON.stringify({objects:spec.objects,parameters,readouts:spec.readouts,duration},null,2)}</pre></details>
  </figure>;
}

export default function TeachingLab({spec,kind,onDraft}:LabProps){
  const model=useMemo(()=>{
    try{return prepareModel(spec);}catch{return null;}
  },[spec]);
  if(!model)return <p className="drawing-error" role="alert">「{spec.title}」的模型参数无效，可以请老师重新生成。{spec.caption}</p>;
  return <Experiment key={spec.id} spec={spec} kind={kind} model={model} onDraft={onDraft}/>;
}
