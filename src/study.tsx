import {useEffect, useRef, useState} from 'react';
import {ArrowRight, ListChecks, ChartSpline, Grid2X2, ChevronRight, Target} from 'lucide-react';
import {api,type Dashboard} from './coach/model';
import {ensureLearningLibrary} from './learningLibraryAccess';
import './study.css';

type Mode='diagnostic'|'lesson'|'review'|'exam'|'exam_lesson'|'transfer';
export type StudyGoal={asset_id?:string;asset_version?:number;paper_id?:string;item_id?:string;item_revision?:number;graph_id?:string; point_id?:string; evidence_id?:string; mode:Mode; question?:unknown; self_report?:string};
type Session={title:string;session_id:string;mode:Mode};
type Review={title:string;next_action:string;recent_evidence:{id:string}[]};
type Today={pending:Session[];reviews:Review[]};

export async function libraryRequest<T>(path:string,body?:unknown):Promise<T>{
  const {token}=await ensureLearningLibrary();
  const result=await fetch('/api/learning-library/'+path,{headers:{...(path==='quality'?{'X-Prompt-Editor':'1'}:{}),Authorization:'Bearer '+token,'Content-Type':'application/json'},
    ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
  const data=await result.json();
  if(!result.ok)throw new Error(typeof data.detail==='string'?data.detail:'学习空间请求失败，请刷新后重试。');
  return data;
}

export function StudyButton({goals,label,offerDigital=false}:{goals:StudyGoal[];label:string;offerDigital?:boolean}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const id=useRef({body:'',key:''});
  async function start(digital=false){
    setBusy(true);setError('');
    try{
      const body=JSON.stringify(goals);
      if(body!==id.current.body)id.current={body,key:crypto.randomUUID()};
      const tasks=await libraryRequest<Session[]>('study',{key:id.current.key,goals});
      const sid=encodeURIComponent(tasks[0].session_id);
      window.location.assign(digital?'/digital-classroom?session='+sid:'/?lesson='+sid);
    }catch(e){setError((e as Error).message);setBusy(false);}
  }
  return <><button className="study-start" type="button" disabled={busy||!goals.length} onClick={()=>start()}>
    {busy?'正在安排…':label}<ArrowRight size={15}/></button>
    {offerDigital&&<button className="study-start study-digital" type="button" disabled={busy||!goals.length} onClick={()=>start(true)}>数字人课堂<ArrowRight size={15}/></button>}
    {error&&<small role="alert">{error}</small>}</>;
}

export function TodayPanel(){
  const [data,setData]=useState<Today>(),[error,setError]=useState('');
  useEffect(()=>{let live=true;libraryRequest<Today>('today').then(d=>{if(live)setData(d);})
    .catch(()=>{if(live)setError('暂时无法加载任务，请刷新重试。');});return()=>{live=false;};},[]);
  const [java,setJava]=useState<Dashboard>();
  useEffect(()=>{
    let live=true;
    ensureLearningLibrary().then(a=>api<Dashboard>(a.token,'/dashboard'))
      .then(d=>{if(live)setJava(d);}).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  const total=(data?.pending.length||0)+(data?.reviews.length||0)+(java?.due||0);
  return <section className="home-panel daily" aria-label="今日学习">
    <div className="panel-header">
      <h2><ListChecks/>{data&&!total?'推荐练习':'今日任务'}{total>0&&<small>{total}</small>}</h2>
      <a href="/learning-profile">学习档案<ChevronRight size={15}/></a>
    </div>
    {error&&<p role="alert">{error}</p>}
    {!data&&!error&&<p role="status">正在读取任务…</p>}
    {!!java?.due&&<a className="task-row" href="/java-practice?due=1"><i><Target/></i>
      <span>Java 面试陪练<small>{java.due} 道题到期重写</small></span><ChevronRight size={17}/></a>}
    {data&&!total&&<>
      <a className="task-row" href="/knowledge-graph/linear-algebra#determinantProperties">
        <i><Grid2X2/></i><span>行列式的性质<small>线性代数 · 行变换</small></span><ChevronRight size={17}/>
      </a>
      <a className="task-row" href="/knowledge-graph/quadratic-function#vertex">
        <i><ChartSpline/></i><span>抛物线的平移<small>初中数学 · 二次函数</small></span><ChevronRight size={17}/>
      </a>
    </>}
    {data?.pending.map(t=><a className="task-row" key={t.session_id} href={'/?lesson='+t.session_id}><i><Target/></i>
      <span>{t.title}<small>{t.mode==='exam_lesson'?'讲题小课':t.mode==='exam'?'试卷诊断':'待练习'}</small></span><ChevronRight size={17}/></a>)}
    {data?.reviews.map(t=><div className="task-row" key={t.recent_evidence[0].id}><span>{t.title}</span>
      <StudyButton goals={[{evidence_id:t.recent_evidence[0].id,mode:'review'}]} label={t.next_action}/></div>)}
  </section>;
}

export const colors:Record<string,string>={stable:'#29835b',independent:'#28827b',initial:'#3775be',assisted:'#c78b26',needs_practice:'#ca4940',uncertain:'#4965ab'};
