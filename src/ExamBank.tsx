import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ChevronLeft,ChevronRight,BookOpen,ChartColumn,FilePenLine,LibraryBig,Search,Sparkles} from 'lucide-react';
import {ensureLearningLibrary} from './learningLibraryAccess';
import RichText from './RichText';
import {StudyButton} from './study';
import './exam-bank.css';
import ExamStatistics from './ExamStatistics';

type Step={point:string;action:string;pitfall:string;probe:string;criterion:string};
type Analysis={answer:string;chapter:string;focus:string;main:string;kind:string;steps:Step[];methods:string[];
  supporting:string[];prerequisites:string[];difficulty:number;confidence:string;reason:string;key:string;signals:string;
  new_points:string[];skills:string[];rubric:string[];missing:string[];variation:string};
type Stem={stem:string;choices:{label:string;text:string}[];figure:string|null;score:number|null;label:string};
type Check={status:string;detail:string};
type Item=Stem&{id:string;revision:number;analysis:Analysis|null;check:Check|null;approved:boolean;pages:number[];
  sources:string[];flags:string[];missing:string[];graph:string;subject:string;section:string;references?:string[];origin:string;model:string;updated:string;mark:string};
export type Paper={title:string;id:string;year:string;subject:string;school:string;items:Item[];total:number;unknown:number;expected:number|null;
  expected_count:number;gaps:number[];raw_count:number;pages:number;done:number};
type Mock={id:string;pid:string;created:string;title:string;variants:boolean;questions:(Stem&{qid:string;generated:boolean;answer:string;solution:string;check:Check})[]};
export type Bank={papers:Paper[];mocks:Mock[];kinds:Record<string,string[]>;graphs:Record<string,Record<string,string>>;
  profile:{point_id:string;graph_id:string;status:string;status_label:string}[]};
export type Row={p:Paper;i:Item};
type Run=(fn:()=>Promise<void>)=>void;
const address=(p:Paper,i:Item)=>'/'+p.id+'/questions/'+i.id;
async function api<T>(path:string,method='GET',body?:unknown):Promise<T>{
 const {token}=await ensureLearningLibrary();
 const res=await fetch('/api/exam-bank'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:body?JSON.stringify(body):undefined});
 const data=await res.json().catch(()=>null);
 if(!res.ok||!data)throw Error(typeof data?.detail==='string'?data.detail:'数据不完整，请核对输入并重试。');
 return data;
}
function saveFile(name:string,text:string){
 const a=document.createElement('a');a.download=name;a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function usable(i:Item){
 const a=i.analysis;
 return !!a?.steps.length&&!!a.answer&&!a.missing.length&&!i.missing.length&&i.check?.status!=='conflict'&&(a.confidence!=='低'||i.approved);
}
function label(i:Item){
 return i.check?.status==='conflict'?'验算冲突':i.missing.length||i.analysis?.missing.length?'待补全':i.approved?'已审核':
   !i.analysis?'待分析':i.check?.status==='pass'?'结果验算通过':'待核对';
}
function Question({i}:{i:Stem}){
 return <div className="eb-stem"><RichText text={i.stem}/>{i.choices.map((c,n)=><div key={n}><b>{c.label}　</b><RichText text={c.text}/></div>)}
 {i.figure&&<div>图表条件　<RichText text={i.figure}/></div>}</div>;
}
function original(p:Paper,page:number){return '/exam-analysis?paper='+p.id+'&page='+page;}
function Editor({row,points,run,reload}:{row:Row;points:Record<string,string>;run:Run;reload:()=>Promise<void>}){
 const {p,i}=row;
 const [draft,set]=useState(i);
 const [history,setHistory]=useState<Item[]>([]);
 const [open,toggle]=useState(false);
 const [loaded,load]=useState(i.revision);
 const a=draft.analysis;
 const update=(patch:Partial<Analysis>)=>a&&set({...draft,analysis:{...a,...patch}});
 function submit(approved:boolean){
  const {stem,label,score,choices,figure,analysis}=draft;
  run(async()=>{
   await api(address(p,i),'PATCH',{revision:i.revision,stem,label,score,choices,figure,analysis,approved});
   await reload();toggle(false);
  });
 }
 const pointOptions=<><option value="">尚未映射</option>{Object.entries(points).map(([id,v])=><option key={id} value={id}>{v}</option>)}</>;
 return <><button onClick={()=>toggle(!open)}><FilePenLine size={15}/>{open?'收起校对':'校对与版本'}</button>
 {open&&<section className="eb-editor">
 <small>原始转录保留不变。修改题干、选项或图表后需重新分析。保存前请确认题目完整。</small>
 <div className="eb-tools"><label>题号<input value={draft.label} onChange={e=>set({...draft,label:e.target.value})}/></label>
 <label>分值<input type="number" min="0" value={draft.score??''} onChange={e=>set({...draft,score:e.target.value===''?null:Number(e.target.value)})}/></label></div>
 <label>题干<textarea rows={4} value={draft.stem} onChange={e=>set({...draft,stem:e.target.value})}/></label>
 {draft.choices.map((c,n)=><div className="eb-tools" key={n}><input aria-label={'选项标签'+(n+1)} size={3} value={c.label} onChange={e=>set({...draft,choices:draft.choices.map((v,j)=>j===n?{...v,label:e.target.value}:v)})}/><input aria-label={'选项'+c.label} value={c.text} onChange={e=>set({...draft,choices:draft.choices.map((v,j)=>j===n?{...v,text:e.target.value}:v)})}/>
 <button onClick={()=>set({...draft,choices:draft.choices.filter((_,j)=>n!==j)})}>移除 {c.label}</button></div>)}
 <button onClick={()=>set({...draft,choices:[...draft.choices,{label:String.fromCharCode(65+draft.choices.length),text:''}]})}>添加选项</button>
 <label>图表条件<textarea value={draft.figure??''} onChange={e=>set({...draft,figure:e.target.value||null})}/></label>
 {a&&<>
 {(['chapter','kind','focus','answer','key','variation'] as const).map((k,n)=><label key={k}>{['章节','题型','具体考点','参考答案','突破口','变式方向'][n]}<textarea value={a[k]} onChange={e=>update({[k]:e.target.value})}/></label>)}
 <label>分析信心<select value={a.confidence} onChange={e=>update({confidence:e.target.value as Analysis['confidence']})}>{['高','中','低'].map(l=><option key={l}>{l}</option>)}</select></label>
 <label>难度<select value={a.difficulty} onChange={e=>update({difficulty:Number(e.target.value)})}>{[1,2,3,4,5].map(l=><option key={l}>{l}</option>)}</select></label>
 {(['signals','reason'] as const).map((k,n)=><label key={k}>{n?'难度依据':'题型线索'}<textarea value={a[k]} onChange={e=>update({[k]:e.target.value})}/></label>)}
 {(['methods','skills','rubric','new_points','missing'] as const).map((k,n)=><label key={k}>{['解题方法','能力','达标要求','图谱建议','缺失信息'][n]}（每行一项）<textarea key={k+loaded} defaultValue={a[k].join('\n')} onChange={e=>update({[k]:e.target.value.split('\n').map(v=>v.trim()).filter(Boolean)})}/></label>)}
 <label>核心知识点<select value={a.main} onChange={e=>update({main:e.target.value})}>{pointOptions}</select></label>
 {(['supporting','prerequisites'] as const).map((k,n)=><label key={k}>{n?'先修':'辅助'}知识点（多选）<select multiple value={a[k]} onChange={e=>update({[k]:Array.from(e.target.selectedOptions,o=>o.value).filter(Boolean)})}>{pointOptions}</select></label>)}
 {a.steps.map((s,n)=>{
  const change=(patch:Partial<Step>)=>update({steps:a.steps.map((v,j)=>j===n?{...v,...patch}:v)});
  return <details key={n}><summary>校对步骤 {n+1}</summary><select value={s.point} onChange={e=>change({point:e.target.value})}>{pointOptions}</select>
  {(['action','pitfall','probe','criterion'] as const).map((k,j)=><label key={k}>{['推导','易错点','诊断问法','判据'][j]}<textarea value={s[k]} onChange={e=>change({[k]:e.target.value})}/></label>)}</details>;
 })}
 <div className="eb-tools"><button disabled={a.steps.length>=10} onClick={()=>update({steps:[...a.steps,{action:'',point:a.main,pitfall:'',probe:'',criterion:''}]})}>添加步骤</button>
 <button disabled={a.steps.length<=1} onClick={()=>update({steps:a.steps.slice(0,-1)})}>移除末步</button></div>
 </>}
 <div className="eb-tools"><button onClick={()=>submit(false)}>保存修订</button>{a&&<button onClick={()=>submit(true)}>确认审核通过</button>}
 <button onClick={()=>run(async()=>setHistory(await api<Item[]>(address(p,i)+'/versions')))}>历史版本</button></div>
 {history.map(h=><details key={h.revision}><summary>版本 {h.revision} · {h.origin} · {new Date(h.updated).toLocaleString()}</summary>
 <Question i={h}/><RichText text={h.analysis?.answer||'无解答'}/><button onClick={()=>{set({...i,...h});load(h.revision);}}>载入编辑</button></details>)}
 </section>}</>;
}
function Detail({row,position,total,move,bank,open,run,reload,analyze}:{row:Row;position:number;total:number;move:(offset:number)=>void;bank:Bank;open:(r:Row)=>void;run:Run;reload:()=>Promise<void>;analyze:()=>void}){
 const {i,p}=row,a=i.analysis,points=bank.graphs[i.graph]||{};
 const profile=bank.profile.filter(t=>t.graph_id===i.graph);
 const title=(pid:string)=>points[pid]||'待映射';
 const similar=bank.papers.flatMap(y=>y.items.filter(t=>a&&t.id!==i.id&&t.subject===i.subject&&t.analysis?.kind===a.kind).map(t=>({i:t,p:y})));
 return <article className="eb-panel eb-detail">
 <div className="eb-tools eb-question-head"><b>第 {i.label||'?'} 题 · {i.score??'待定'} 分</b><span className="eb-badge">{label(i)}</span>
 <nav className="eb-pager" aria-label="切换题目">
  <button type="button" disabled={position===0} onClick={()=>move(-1)}><ChevronLeft size={16}/>上一题</button>
  <span aria-live="polite" aria-atomic="true">{position+1} / {total}</span>
  <button type="button" disabled={position===total-1} onClick={()=>move(1)}>下一题<ChevronRight size={16}/></button>
 </nav></div>
 <div className="eb-tools"><a href={'/exam-analysis?bank='+p.id+'&question='+i.id}>本题链接</a>
 {i.pages.map(n=><a key={n} href={original(p,n)} target="_blank" rel="noreferrer">原卷第 {n} 页 ↗</a>)}</div>
 <small>{p.title} · {i.section}</small>
 <Question i={i}/>
 {usable(i)?<section className="eb-tools eb-lesson">
   <div><b><BookOpen size={17}/>讲解这道题</b><small>先读懂原题，再提炼方法，最后练一道变式。</small></div>
   <StudyButton key={i.id+i.revision} goals={[{mode:'exam_lesson',paper_id:p.id,item_id:i.id,item_revision:i.revision}]} label="文字课堂" offerDigital/>
 </section>:!a&&<small>完成本题分析并核对题面后，即可开启讲题小课。</small>}
 {[...i.flags,...i.missing,...(a?.missing||[])].map((v,n)=><small key={n} className="eb-warn">{v}</small>)}
 <div className="eb-tools"><button disabled={!!i.missing.length} onClick={analyze}><Sparkles size={14}/>{a?'重新分析本题':'分析本题'}</button>
 <Editor key={i.id+i.revision} row={row} points={points} run={run} reload={reload}/></div>
 {a&&<>
 <section className="eb-highlight"><small>{a.chapter}　/　{a.kind}　·　难度 {a.difficulty}/5</small>
 <h3><RichText text={a.focus}/></h3><RichText text={a.key}/>
 <small>题型线索　{a.signals}</small><small>难度依据　{a.reason}　·　分析信心 {a.confidence}</small></section>
 <h3>知识点与学习记录</h3>
 {Array.from(new Set([a.main,...a.supporting,...a.prerequisites,...a.steps.map(s=>s.point)])).filter(Boolean).map(k=>
 <div key={k} className="eb-point"><span>{k===a.main?'核心':a.prerequisites.includes(k)?'先修':'辅助'}</span><b>{title(k)}</b><small>{profile.find(t=>t.point_id===k)?.status_label||'暂无实测'}</small>
 <StudyButton label="补课" goals={[{mode:'lesson',graph_id:i.graph,point_id:k}]}/></div>)}
 {!!a.new_points.length&&<small>建议补充图谱　{a.new_points.join('、')}</small>}
 <div className="eb-tools">{usable(i)?<StudyButton goals={[{mode:'exam',paper_id:p.id,item_id:i.id,item_revision:i.revision}]} label="开始分步诊断"/>:<small className="eb-warn">请先核对本题，当前不可用于讲题、诊断或组卷。</small>}
 <small>{!i.approved&&'参考稿尚未人工审核。'}实际作答后才更新学习档案</small></div>
 <h3>解法与步骤</h3><div>{a.methods.join(' / ')}　·　{a.skills.join('、')}</div>
 {a.steps.map((s,n)=><section key={n} className="eb-step"><b>{n+1}　{title(s.point)}</b>
 <div><RichText text={s.action}/></div><small>易错点　<RichText text={s.pitfall}/></small>
 <details><summary>诊断问题与判据</summary><RichText text={s.probe}/><div><RichText text={s.criterion}/></div></details></section>)}
 <div className={i.check?.status==='conflict'?'eb-warn':'eb-highlight'}><b>{i.check?.status==='conflict'?'存疑答案':'参考答案'}　</b><RichText text={a.answer}/>
 <small>{i.check?.detail}。校验仅覆盖所述结果。</small></div>
 <details><summary>教学及测评参考</summary>
 <p>变式　<RichText text={a.variation}/></p>{a.rubric.map((r,n)=><div key={n}><RichText text={r}/></div>)}
 {i.references?.map(r=><small key={r}>笔记　{r}</small>)}</details>
 {!!similar.length&&<div><h3>同题型真题</h3>{similar.map(r=><button key={r.i.id} onClick={()=>open(r)}>{r.p.year||r.p.title} · 第 {r.i.label} 题</button>)}</div>}
 <small>版本 {i.revision} · {i.origin} · {i.model} · {new Date(i.updated).toLocaleString()}</small>
 </>}
 </article>;
}

function TypeLibrary({papers,open}:{papers:Paper[];open:(r:Row)=>void}){
 const [approvedOnly,restrict]=useState(false);
 const rows=papers.flatMap(p=>p.items.filter(i=>i.analysis&&(!approvedOnly||i.approved)).map(i=>({p,i})));
 const groups=new Map<string,Row[]>();
 for(const r of rows){
  const key=r.i.analysis!.kind;
  groups.set(key,[...(groups.get(key)||[]),r]);
 }
 const ranked=Array.from(groups).sort((a,b)=>b[1].length-a[1].length);
 const total=rows.reduce((s,r)=>s+(r.i.score||0),0);
 return <section className="eb-panel eb-detail">
 <h2>题型库</h2>
 <label><input type="checkbox" checked={approvedOnly} onChange={e=>restrict(e.target.checked)}/> 只看人工审核通过的题</label>
 <small>覆盖 {papers.length} 份卷 · 纳入 {rows.length}/{papers.reduce((s,p)=>s+p.items.length,0)} 题 · 已归类 {total} 分，待定分值未计入。</small>
 {!approvedOnly&&<small>含待核对分析。样本仅来自当前筛选的本地试卷。</small>}
 {ranked.map(([name,rs])=>{
   const score=rs.reduce((s,r)=>s+(r.i.score||0),0);
   const sample=rs.find(r=>r.i.approved)||rs.find(r=>usable(r.i))||rs[0];
   const a=sample.i.analysis!;
   return <details key={name} className="eb-stat"><summary><b>{name}</b>　{rs.length} 题 · {new Set(rs.map(r=>r.p.id)).size} 份卷 · {score} 分
    <span className="eb-track"><i style={{width:100*score/(total||1)+'%'}}/></span></summary>
    <><small>示例取自 {sample.p.year||sample.p.title} 第 {sample.i.label} 题 · {label(sample.i)}</small><p>识别　{a.signals}</p><p>方法　{Array.from(new Set(rs.flatMap(r=>r.i.analysis!.methods))).join('、')}</p>
    <p>思路　<RichText text={a.key}/></p><p>易错　<RichText text={a.steps[0]?.pitfall||''}/></p><p>递进　<RichText text={a.variation}/></p></>
    {papers.map(p=>{const list=rs.filter(r=>r.p===p);return <div key={p.id}><small>{p.title} · {list.length} 题</small>
     {list.map(r=><button key={r.i.id} onClick={()=>open(r)}>第 {r.i.label} 题 · {r.i.analysis?.focus}</button>)}</div>;})}</details>;
 })}
 </section>;
}

function MockPanel({bank,p,run,reload,progress,stop}:{bank:Bank;p:Paper;run:Run;reload:()=>Promise<void>;progress:(s:string)=>void;stop:React.RefObject<boolean>}){
 const [selected,select]=useState(p.items.filter(usable).map(i=>i.id));
 const [mid,choose]=useState('');
 const [level,setLevel]=useState('');
 const mocks=bank.mocks.filter(m=>m.pid===p.id);
 const mock=mocks.find(m=>m.id===mid)||mocks[0];
 const pending=(m:Mock)=>m.questions.filter(q=>m.variants&&(!q.generated||q.check.status==='conflict'));
 async function generate(m:Mock){
  try{
   const todo=pending(m);
   for(const [idx,q] of todo.entries()){
    if(stop.current)break;
    progress('正在生成变式 '+(idx+1)+' / '+todo.length);
    await api('/mocks/'+m.id+'/generate/'+q.qid,'POST');
   }
  }finally{await reload();}
 }
 function create(variants:boolean){
  if(variants&&!confirm('将向配置的模型逐题发送 '+selected.length+' 道真题生成变式，按调用计费。继续吗？'))return;
  run(async()=>{
   const m=await api<Mock>('/'+p.id+'/mocks','POST',{title:p.title+(variants?' · 仿真练习':' · 真题练习'),ids:selected,variants,level:level?Number(level):null});
   choose(m.id);
   if(variants)await generate(m);else await reload();
  });
 }
 const usableIds=p.items.filter(usable).map(i=>i.id);
 return <section className="eb-panel eb-detail">
 <h2>按原卷结构组卷</h2>
 <small>沿用所选题型、顺序和分值。真题重组无需模型。仿真卷会逐题换数据或情境，生成后请核对。</small>
 <small>所选题目有 {p.items.filter(i=>selected.includes(i.id)&&!i.approved).length} 道未经人工审核。练习卷保存创建时的题目快照。</small>
 <div className="eb-tools"><button onClick={()=>select(usableIds)}>全选可用题</button><button onClick={()=>select([])}>清空</button>
 {p.items.map(i=><button title={i.analysis?.focus||'待分析'} key={i.id} disabled={!usable(i)} aria-pressed={selected.includes(i.id)}
 onClick={()=>select(usableIds.filter(id=>i.id===id?!selected.includes(id):selected.includes(id)))}>{i.label} · {i.score??'?'}分</button>)}</div>
 <div className="eb-tools"><span>{selected.length} 道 · {p.items.filter(i=>selected.includes(i.id)).reduce((s,i)=>s+(i.score||0),0)} 已知分值</span>
 <button disabled={!selected.length} onClick={()=>create(false)}>真题重组</button>
 <select aria-label="变式难度" value={level} onChange={e=>setLevel(e.target.value)}><option value="">沿用原难度</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>难度 {n}</option>)}</select>
 <button disabled={!selected.length} className="exam-analysis-primary" onClick={()=>create(true)}>生成仿真卷</button></div>
 {mock&&<>
 <div className="eb-tools"><select aria-label="已保存模拟卷" value={mock.id} onChange={e=>choose(e.target.value)}>
 {mocks.map(m=><option key={m.id} value={m.id}>{m.title} · {new Date(m.created).toLocaleString()}</option>)}</select>
 <button onClick={()=>{if(confirm('删除这份练习卷？原题保留。'))run(async()=>{await api('/mocks/'+mock.id,'DELETE');await reload();});}}>删除练习卷</button></div>
 {!!pending(mock).length?<div className="eb-tools"><b>草稿 · {pending(mock).length} 题待生成或验算冲突</b><button onClick={()=>run(()=>generate(mock))}>继续生成</button></div>:
 <div className="eb-tools">{[false,true].map(key=><button key={String(key)} onClick={()=>saveFile(mock.title+(key?'答案':'试题')+'.md',
 '# '+mock.title+'\n\n'+mock.questions.map((q,n)=>'## '+(n+1)+'（'+(q.score??'待定')+' 分）\n'+(key?q.answer+'\n'+q.solution:
 [q.stem,...q.choices.map(c=>c.label+' '+c.text),q.figure].filter(Boolean).join('\n'))).join('\n\n'))}>{key?'导出答案':'导出试卷'}</button>)}</div>}
 {mock.questions.map((q,n)=><section key={q.qid}><b>{n+1} · {q.score??'?'} 分</b>
 {mock.variants&&!q.generated?<p>等待生成</p>:<><Question i={q}/><details><summary>答案与解析 · {q.check.status==='pass'?'结果已验算':'待核对'}</summary>
 <RichText text={q.answer+'\n'+q.solution}/><small>{q.check.detail}</small></details></>}</section>)}
 </>}
 </section>;
}

const tabs=['逐题分析','题型库','历年统计','模拟组卷'];
export default function ExamBank(){
 const [bank,setBank]=useState<Bank>();
 const layout=useRef<HTMLDivElement>(null);
 function selectQuestion(id:string){
  setQid(id);
  requestAnimationFrame(()=>{
   const panel=layout.current?.querySelector('.eb-detail');
   const list=layout.current?.querySelector('.eb-list');
   const active=list?.querySelector('button[aria-pressed=true]');
   if(list&&active){
    const bounds=list.getBoundingClientRect(),item=active.getBoundingClientRect();
    if(item.top<bounds.top||item.bottom>bounds.bottom)list.scrollTop+=item.top-bounds.top-8;
    if(item.left<bounds.left||item.right>bounds.right)list.scrollLeft+=item.left-bounds.left-8;
   }
   if(panel&&panel.getBoundingClientRect().top<0)panel.scrollIntoView({block:'start'});
  });
 }
 const params=new URLSearchParams(location.search);
 const [pid,pick]=useState(params.get('bank')||'');
 const [qid,setQid]=useState(params.get('question')||'');
 const [tab,setTab]=useState(Math.max(0,['items','types','stats','mock'].indexOf(params.get('tab')||'')));
 const [query,search]=useState('');
 const [filter,setFilter]=useState('');
 const [school,setSchool]=useState(params.get('school')||'');
 const [subject,setSubject]=useState(params.get('subject')||'');
 useEffect(()=>{
  const url=new URL(location.href);
  if(tab===0)url.searchParams.delete('tab');
  else url.searchParams.set('tab',['items','types','stats','mock'][tab]);
  url.searchParams.set('bank',pid);
  if(tab===0&&qid)url.searchParams.set('question',qid);
  else url.searchParams.delete('question');
  if(subject)url.searchParams.set('subject',subject);else url.searchParams.delete('subject');
  if(school)url.searchParams.set('school',school);else url.searchParams.delete('school');
  history.replaceState(null,'',url);
 },[pid,qid,tab,school,subject]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [progress,setProgress]=useState('');
 const stop=useRef(false);
 async function reload(){setBank(await api<Bank>(''));}
 const run:Run=async fn=>{
  setBusy(true);setError('');stop.current=false;
  try{await fn();}catch(e){setError(e instanceof Error?e.message:'操作失败');}
  finally{setBusy(false);setProgress('');}
 };
 useEffect(()=>{void run(reload);return()=>{stop.current=true;};},[]);
 if(!bank)return <main className="exam-analysis">{error||'正在整理本地题库…'} <a href="/exam-analysis">返回</a></main>;
 const papers=bank.papers.filter(p=>(!school||p.school===school)&&(!subject||p.subject===subject));
 const p=papers.find(p=>p.id===pid);
 const scope=p?[p]:papers;
 const rows=scope.flatMap(p=>p.items.map(i=>({p,i})));
 const point=(i:Item,k:string)=>bank.graphs[i.graph]?.[k]||k;
 const listed=rows.filter(({i,p})=>{
  const a=i.analysis;
  const text=[p.title,i.label,i.stem,a?.focus,a?.chapter,a?.kind,...(a?.methods||[]),...(a?[a.main,...a.supporting,...a.prerequisites,...a.steps.map(s=>s.point)].map(k=>point(i,k)):[])].join(' ');
  return (!filter||label(i)===filter||(filter==='图谱建议'&&a?.new_points.length)||
    (filter==='新题型'&&a&&!i.approved&&!Object.values(bank.kinds).flat().includes(a.kind)))&&text.toLowerCase().includes(query.trim().toLowerCase());
 });
 const position=Math.max(0,listed.findIndex(r=>r.i.id===qid||r.i.sources?.includes(qid)));
 const row=listed[position];
 function open(r:Row){
  if(tab===2){
   const target=new URL(location.href);
   target.searchParams.set('bank',r.p.id);
   target.searchParams.set('question',r.i.id);
   target.searchParams.delete('tab');
   location.assign(target);
   return;
  }
  window.scrollTo({top:0});pick(r.p.id);setQid(r.i.id);setTab(0);setFilter('');search('');}
 const todo=listed.filter(({i})=>!i.analysis&&!i.missing.length);
 function analyze(targets:Row[],force=false){
  if(!targets.length||!confirm('将使用配置的模型处理 '+targets.length+' 道题。'+(force?'当前版本会保留在历史记录。':'仅发送题干、选项、图表描述和相关学科参考，可能产生费用。同题优先复用。')+'确认继续？'))return;
  run(async()=>{
   const failed:string[]=[];
   try{
    for(const [n,{p,i}] of targets.entries()){
     if(stop.current)break;
     setProgress('逐题分析 '+(n+1)+' / '+targets.length+' · 第 '+i.label+' 题');
     try{await api(address(p,i)+'/analyze?revision='+i.revision+'&force='+force,'POST');}
     catch(e){failed.push((p.year||p.title)+' 第'+i.label+'题 '+(e as Error).message);
      if(failed.length>=3||/密钥|余额|网络|限流|上限|连接失败/.test((e as Error).message))break;}
    }
   }finally{await reload();}
   if(failed.length)setError(failed.join('；')+'。成功结果已保存。');
  });
 }
 const analyses=rows.filter(r=>r.i.analysis);
 const selected=p||papers[0];

 return <main className={tab===2?"exam-analysis eb eb-analytics":"exam-analysis eb"}>
 {tab!==2&&<div className="eb-tools eb-head"><a href={'/exam-analysis'+(p?'?paper='+p.id:'')}><ArrowLeft size={16}/> 返回原卷</a>
 <h2>真题研究</h2><small>本地题库 · {rows.length} 题 · 已分析 {analyses.length} 题</small></div>}
 {error&&<div role="alert" className="exam-analysis-error">{error}</div>}
 {busy&&<div className="eb-tools" role="status">{progress||'正在保存…'}{progress&&<button onClick={()=>{stop.current=true;setProgress('完成当前题后停止');}}>本题后停止</button>}</div>}
 <fieldset disabled={busy}>
 <div className="eb-tools eb-filter">
 <select aria-label="学校" value={school} onChange={e=>{setSchool(e.target.value);pick('');}}><option value="">所有学校</option>{Array.from(new Set(bank.papers.map(p=>p.school).filter(Boolean))).map(s=><option key={s}>{s}</option>)}</select>
 <select aria-label="学科" value={subject} onChange={e=>{setSubject(e.target.value);pick('');}}><option value="">全部学科</option>{Array.from(new Set(bank.papers.map(p=>p.subject))).map(s=><option key={s}>{s}</option>)}</select>
 <select aria-label="试卷范围" value={p?.id||''} onChange={e=>{pick(e.target.value);search('');setFilter('');}}><option value="">全部试卷</option>{papers.map(p=><option value={p.id} key={p.id}>{p.title}</option>)}</select>
 <button onClick={()=>saveFile('试题档案.json',JSON.stringify(scope,null,2))}>导出档案</button>
 </div>
 {p&&tab!==2&&<div className="eb-summary">{p.done}/{p.pages} 页已转录 · {p.raw_count} 条记录整理为 {p.items.length} 题 · 合计 {p.total} 分
 {p.unknown>0&&' · '+p.unknown+' 题分值待定'} {p.expected&&p.total!==p.expected?' · 卷面总分不符':''}
 {p.gaps.length>0&&' · 缺号 '+p.gaps.join('、')}{p.expected_count>0&&p.expected_count!==p.items.length&&' · 请核对题数'}</div>}
 <nav className="eb-tools eb-nav">{tab===2&&<a href={'/exam-analysis'+(p?'?paper='+p.id:'')}><ArrowLeft size={16}/> 返回原卷</a>}{tabs.map((name,n)=>{const Icon=[BookOpen,LibraryBig,ChartColumn,FilePenLine][n];return <button key={name} aria-pressed={tab===n} onClick={()=>{setTab(n);if(n!==tab&&(n===1||n===2)&&p){setSchool(p.school);setSubject(p.subject);pick('');}if(n===3&&selected)pick(selected.id);}}><Icon size={16}/>{name}</button>;})}</nav>
 {tab===0&&<>
 <div className="eb-tools"><Search size={17}/><input className="eb-search" aria-label="搜索题库" placeholder="搜题干、考点、知识点或解法" value={query} onChange={e=>search(e.target.value)}/>
 <select value={filter} aria-label="筛选状态" onChange={e=>setFilter(e.target.value)}><option value="">全部状态</option>{['待分析','待核对','待补全','验算冲突','结果验算通过','已审核','图谱建议','新题型'].map(v=><option key={v}>{v}</option>)}</select>
 <button className="exam-analysis-primary" disabled={!todo.length} onClick={()=>analyze(todo)}><Sparkles size={16}/>分析筛选内未完成题 · {todo.length}</button></div>
 {row?<div className="eb-layout" ref={layout}><aside className="eb-panel eb-list"><small>找到 {listed.length} 题</small>
 {listed.map(r=><button key={r.i.id} aria-pressed={row.i===r.i} onClick={()=>selectQuestion(r.i.id)}>
 <small>{p?'':(r.p.year||r.p.title)+' · '}第 {r.i.label||'?'} 题　{r.i.score??'?'} 分　{label(r.i)}</small>
 <strong>{r.i.analysis?.kind||r.i.section||r.i.stem.slice(0,22)}</strong></button>)}</aside>
 <Detail key={row.i.id} position={position} total={listed.length} move={offset=>selectQuestion(listed[position+offset].i.id)} bank={bank} row={row} open={open} run={run} reload={reload} analyze={()=>analyze([row],!!row.i.analysis)}/></div>:
 <p className="eb-panel">没有符合筛选条件的题目。请调整筛选或先在原卷页完成转录。</p>}</>}
 {tab===1&&<TypeLibrary papers={scope} open={open}/>}
 {tab===2&&<ExamStatistics key={JSON.stringify([school,subject,pid])} papers={scope} open={open} graphs={bank.graphs} profile={bank.profile}/>}
 {tab===3&&selected&&<small>组卷来源　{selected.title}</small>}
 {tab===3&&(selected?<MockPanel key={selected.id} bank={bank} p={selected} run={run} reload={reload} progress={setProgress} stop={stop}/>:<p>请先上传试卷。</p>)}
 </fieldset></main>;
}
