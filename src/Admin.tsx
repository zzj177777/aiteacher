import {useEffect,useState} from 'react';
import {libraryRequest} from './study';
import RichText from './RichText';
import './learning-profile.css';

type Entry={id:string;question:string;answer:string;observation:string;verdict:string;diagnosis?:{error_type:string;diagnostic_question:string}};
type Topic={title:string;status:string;recent_evidence:Entry[]};
type Resource={variant:string;transfer_method:string;transfer_value:string;key:string;title:string;point_id:string;graph_id:string;concept:string;practice:string;answer:string;method:string;mistake:string;question:string;value:string};
type Reviews=Record<'content'|'grade'|'diagnosis',Record<string,string>>;
type Report={resources:Resource[];reviews:Reviews;topics:Topic[]};
type Usage={call_count:number;exam_calls:number;failed_calls:number;unpriced_calls:number;estimated_costs:Record<string,number>};
const terms:Record<string,string>={correct:'正确',incorrect:'错误',partial:'部分正确',uncertain:'待确认'};

export default function Admin(){
  const [report,setReport]=useState<Report>(),[usage,setUsage]=useState<Usage>(),[error,setError]=useState('');
  const [point,setPoint]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{libraryRequest<Report>('quality').then(data=>{
    setReport(data);setPoint(data.resources[0].key);
    return libraryRequest<Usage>('usage');
  }).then(setUsage).catch(e=>setError(e.message));},[]);
  const resource=report?.resources.find(r=>r.key===point);
  const stable=report?.topics.filter(t=>t.status==='stable').length||0;
  async function review(kind:keyof Reviews,key:string,result:string){
    setBusy(true);setError('');
    try{
      await libraryRequest('quality',{kind,key,result});
      setReport(r=>r?{...r,reviews:{...r.reviews,[kind]:{...r.reviews[kind],[key]:result}}}:r);
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  function control(kind:keyof Reviews,key:string){
    return <label>{({content:'内容审核',grade:'判分复核',diagnosis:'错因复核'})[kind]} <select
      value={report?.reviews[kind][key]||'pending'} disabled={busy} onChange={e=>review(kind,key,e.target.value)}>
      <option value="pending">待核对</option><option value="agree">{kind==='content'?'通过':'一致'}</option>
      <option value="disagree">{kind==='content'?'需修订':'不一致'}</option>
    </select></label>;
  }
  function agreement(kind:keyof Reviews){
    const votes=Object.values(report?.reviews[kind]||{}).filter(v=>v!=='pending');
    return votes.length?votes.filter(v=>v==='agree').length+' / '+votes.length:'未审核';
  }
  return <main className="learning-profile">
    <a href="/?home">← 学生首页</a>
    <header><h1>教学管理</h1><p>本机教研工作台 · 当前学习空间</p></header>
    {error&&<p role="alert">{error}</p>}
    {report&&<>
      <div className="study-tools"><a href="/prompt-debug">提示词工作台</a><a href="/learning-profile">学习效果</a></div>
      <div className="study-scores">
        <div>模型调用<strong>{usage?.call_count??'—'}</strong></div><div>试卷分析<strong>{usage?.exam_calls??'—'}</strong></div>
        <div>调用失败<strong>{usage?.failed_calls??'—'}</strong></div><div>未计价<strong>{usage?.unpriced_calls??'—'}</strong></div>
        <div>判分一致<strong>{agreement('grade')}</strong></div><div>错因一致<strong>{agreement('diagnosis')}</strong></div>
      </div>
      {usage&&<p>累计估算费用 {Object.entries(usage.estimated_costs).map(([currency,v])=>currency+' '+v.toFixed(4)).join('，')||'暂无计价数据'}。
        {stable&&usage.unpriced_calls===0&&usage.call_count?'平均每个延迟复测通过节点 '+Object.entries(usage.estimated_costs).map(([c,v])=>c+' '+(v/stable).toFixed(4)).join('，'):'计价或复测数据不足时不计算单位成本。'}</p>}
      <h2>标准教学资源</h2>
      <p>共 {report.resources.length} 个节点。审核结果按资源版本保存，标记需修订会暂停该版本的新标准练习与讲解。</p>
      <div className="study-tools">
        <select aria-label="知识点" value={point} onChange={e=>setPoint(e.target.value)}>
          {report.resources.map(r=><option key={r.key} value={r.key}>{r.title}</option>)}
        </select>
        {resource&&control('content',point)}
      </div>
      {resource&&<section key={point}>
        <RichText text={resource.concept}/><p>易错点</p><RichText text={resource.mistake}/>
        <p>例题与讲解</p><RichText text={resource.practice}/><RichText text={resource.answer}/>
        <p>抽样核验题</p><RichText text={resource.question}/><p>{resource.method} 结果 {resource.value}</p>
        <p>迁移练习</p><RichText text={resource.variant}/><p>{resource.transfer_method} 结果 {resource.transfer_value}</p>
      </section>}
      <h2>近期作答抽查</h2>
      <p>每个知识点展示最近五次作答。复核意见独立保存，不覆盖原成绩。</p>
      {report.topics.map(t=>t.recent_evidence.map(e=><details key={e.id}>
        <summary>{t.title} · {terms[e.verdict]}</summary>
        <RichText text={e.question}/><RichText text={'学生作答　'+e.answer}/><RichText text={e.observation}/>
        {e.diagnosis&&<p>待验证的判断　{e.diagnosis.error_type} · {e.diagnosis.diagnostic_question}</p>}
        <div className="study-tools">{control('grade',e.id)}{e.diagnosis&&control('diagnosis',e.id)}</div>
      </details>))}
    </>}
  </main>;
}
