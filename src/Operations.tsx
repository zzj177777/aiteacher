import {useState,useEffect} from 'react';
import {LayoutDashboard,Library,Inbox,Users,ChartColumn,ShieldCheck,LogOut,RefreshCw,ChevronRight} from 'lucide-react';
import {LessonView,type Point,type Lesson} from './ContentHub';
import type {MatrixData} from './MatrixDemo';
import './operations.css';

const sections=['运营概览','内容管理','纠错工单','学习空间','模型与成本','操作记录'];
const icons=[LayoutDashboard,Library,Inbox,Users,ChartColumn,ShieldCheck];
const stages:Record<string,string>={builtin:'内置待复核',draft:'草稿',review:'待审核',published:'已发布',returned:'已退回',withdrawn:'已下架'};
const actions:Record<string,string>={save:'保存草稿',submit:'提交审核',publish:'审核发布',return:'退回',withdraw:'下架',restore:'恢复为草稿'};
const labels={title:'讲义标题',source:'来源与授权说明',concept:'核心概念',practice:'典型例题',answer:'解析与步骤',mistake:'易错点'};
const empty:Lesson={graph_id:'',point_id:'',title:'',source:'',concept:'',practice:'',answer:'',mistake:''};
type Asset={id:string;lock:number;head:number;live:number|null;stage:string;lesson:Lesson;uses:number;saves:number};
type Event={id:string;version:number;action:string;note:string;at:string};
type History={events:Event[];versions:{lesson:Lesson;version:number;at:string;visuals:{id:string;demo:MatrixData}[]}[]};
type Data={items:Asset[];points:Point[];events:Event[];active:number;returning:number;prior:number;
 stats:{day:string;active:number;new:number}[];
 people:{id:string;name:string;created_at:string;devices:number;lessons:number;saved:number}[];
 reports:{ticket:string;id:string;version:number;title:string;text:string;at:string;reply:string}[];
 costs:{model:string;agent:string;call_count:number;failed_calls:number;duration_ms:number;estimated_costs:Record<string,number>;unpriced_calls:number;prompt_tokens:number;completion_tokens:number}[]};
const credential='ops.key';
const time=(at:string)=>new Date(at).toLocaleString('zh-CN',{hour12:false});
async function api<T>(path='',body?:unknown):Promise<T>{
 const res=await fetch('/api/ops'+path,{method:body?'POST':'GET',cache:'no-store',headers:{Authorization:'Bearer '+sessionStorage.getItem(credential),'X-Prompt-Editor':'1','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 const data=await res.json();
 if(!res.ok)throw new Error(typeof data.detail==='string'?data.detail:'请检查各字段是否填写完整、长度是否超限。');
 return data;
}
function Ledger({events,items}:{events:Event[];items:Asset[]}){
 return <div>{events.map((x,i)=><div className="op-row" key={i}><small>{time(x.at)}</small><b>{items.find(a=>a.id===x.id)?.lesson.title} · v{x.version}</b><span>{actions[x.action]}　{x.note}</span></div>)}</div>
}
export default function Operations(){
 const [data,set]=useState<Data>(),[error,fail]=useState(''),[busy,wait]=useState(false),[tab,navigate]=useState(0);
 const [query,search]=useState(''),[stage,filter]=useState(''),[current,choose]=useState<Asset>(),[draft,edit]=useState<Lesson>();
 const [history,versions]=useState<History>(),[revision,preview]=useState(0),[note,write]=useState('');
 function close(){choose(undefined);edit(undefined);versions(undefined);preview(0);write('')}
 function go(n:number,s=''){close();navigate(n);filter(s);search('');fail('');window.scrollTo(0,0)}
 async function run(f:()=>Promise<void>){
  wait(true);fail('');
  try{await f()}catch(e){fail((e as Error).message)}finally{wait(false)}
 }
 async function load(){const d=await api<Data>();set(d);return d}
 useEffect(()=>{if(sessionStorage.getItem(credential))void run(async()=>{await load()})},[]);
 async function open(a?:Asset,v=0){
  const h=a?await api<History>('/history/'+encodeURIComponent(a.id)):undefined;
  go(1);choose(a);edit(a?.lesson||empty);versions(h);preview(v);
 }
 function change(action:string){
  if(['withdraw','return'].includes(action)&&!note.trim()){fail('请填写退回或下架的原因。');return}
  if(['withdraw','publish','restore'].includes(action)&&!confirm('确认'+actions[action]+'？'))return;
  void run(async()=>{
    const result=await api<{id:string}>('/content',{id:current?.id,lock:current?.lock,action,note,version:revision,lesson:action==='save'?draft:undefined});
    const d=await load();await open(d.items.find(x=>x.id===result.id));
  })
 }
 const warning=error&&<p className="op-error" role="alert">{error}</p>;
 if(!data)return <main className="ops op-login"><form onSubmit={e=>{e.preventDefault();sessionStorage.setItem(credential,String(new FormData(e.currentTarget).get('key')).trim());void run(async()=>{await load()})}}>
   <ShieldCheck size={36}/><h1>AI 私教 · 运营管理</h1><p>仅限本机授权人员。请输入独立管理密钥。</p>
   <input aria-label="管理密钥" type="password" name="key" required autoComplete="off" placeholder="管理密钥"/>
   {warning}<button disabled={busy} className="op-primary">进入后台</button><a href="/?home">返回学生端</a></form></main>;
 const reports=data.reports.filter(x=>!x.reply),review=data.items.filter(x=>x.stage==='review');
 const peak=Math.max(1,...data.stats.flatMap(d=>[d.active,d.new]));
 const shown=history?.versions.find(x=>x.version===revision)?.lesson||draft;
 const dirty=JSON.stringify(current?.lesson)!==JSON.stringify(draft);
 function exportLesson(){
  if(!shown)return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(shown,null,2)],{type:'application/json'}));
  link.download=shown.point_id+'-v'+(revision||current?.head||0)+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
 }
 async function importLesson(file:File){
  if(file.size>60000)throw new Error('单份讲义文件应小于 60 KB。');
  const content=JSON.parse(await file.text());
  if(!content||Object.keys(empty).some(k=>typeof content[k]!=='string')||
     !data?.points.some(p=>p.graph_id===content.graph_id&&p.point_id===content.point_id))
    throw new Error('讲义格式不匹配，请使用导出的单份讲义模板。');
  await open();edit(Object.fromEntries(Object.keys(empty).map(k=>[k,content[k]])) as Lesson);
 }
 const match=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase());
 const box=<input type="search" value={query} placeholder="搜索" onChange={e=>search(e.target.value)}/>;
 const button=(op:string)=><button key={op} className={['save','publish','submit'].includes(op)?'op-primary':''} disabled={busy||(op!=='save'&&dirty)} onClick={()=>change(op)}>{actions[op]}</button>;
 return <div className="ops op-shell">
  <aside><strong><ShieldCheck/> AI 私教运营</strong>{sections.map((s,i)=>{const Icon=icons[i];return <button key={s} disabled={busy} aria-current={tab===i?'page':undefined} onClick={()=>go(i)}><Icon size={18}/>{s}</button>})}
   <a href="/admin">教学质量复核 ↗</a><a href="/prompt-debug">提示词工作台 ↗</a><a href="/?home">学生端 ↗</a>
   <button onClick={()=>{sessionStorage.removeItem(credential);location.reload()}}><LogOut size={18}/>退出管理</button></aside>
  <main><header><h1>{sections[tab]}</h1><small>本机管理</small><button disabled={busy} onClick={()=>run(async()=>{await load();close()})}><RefreshCw size={15}/>重新载入</button></header>{warning}
  {tab===0&&<>
   <div className="op-metrics">{[['近 7 日活跃空间',data.active],['按周留存',data.prior?Math.round(100*data.returning/data.prior)+'%':'—'],['已上线内容',data.items.filter(x=>x.live).length],['注册账号',data.people.filter(x=>x.name).length]].map(([s,v])=><section key={s}>{s}<b>{v}</b></section>)}</div>
   <section><h2>近 30 日学习活动</h2><p>紫色为活跃空间，绿色为新增空间 · UTC 自然日</p>
    <div className="op-chart">{data.stats.map(x=><div key={x.day} title={x.day+' 活跃 '+x.active+' 新增 '+x.new}><i style={{height:x.active/peak*100+'%'}}/><i style={{height:x.new/peak*100+'%'}}/></div>)}</div>
    <div className="op-flex"><small>{data.stats[0].day}</small><small>{data.stats[29].day}</small></div>
    <small>活跃按进入新课、课堂互动、测评或标记已读去重，包含匿名空间。前 7 日活跃的 {data.prior} 个空间中，有 {data.returning} 个在近 7 日再次活跃。</small></section>
   <section><h2>待处理</h2><div className="op-tools"><button onClick={()=>go(1,'review')}>待审核 {review.length}<ChevronRight/></button><button onClick={()=>go(2)}>待回复 {reports.length}<ChevronRight/></button><button onClick={()=>go(1,'builtin')}>内置待复核 {data.items.filter(x=>x.stage==='builtin').length}<ChevronRight/></button></div></section>
  </>}
  {tab===1&&(!draft?<section><div className="op-tools">{box}<select aria-label="状态" value={stage} onChange={e=>filter(e.target.value)}><option value="">全部状态</option>{Object.entries(stages).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><button className="op-primary" onClick={()=>open()}>新建讲义</button>
    <button onClick={()=>document.getElementById('lesson-file')?.click()}>导入讲义</button>
    <input hidden id="lesson-file" type="file" accept=".json" onChange={e=>{const file=e.target.files?.[0];if(file)void run(()=>importLesson(file));e.target.value=''}}/></div>
   {data.items.filter(a=>(!stage||a.stage===stage)&&match(a.lesson.title+a.lesson.source+a.lesson.concept)).map(a=><button className="op-row" key={a.id} disabled={busy} onClick={()=>run(()=>open(a))}>
    <b>{a.lesson.title}</b><span>{stages[a.stage]} v{a.head}</span><small>{a.live?'线上 v'+a.live:'未上线'}　{a.uses} 次开课 · {a.saves} 收藏</small><ChevronRight size={16}/></button>)}</section>:<>
   <div className="op-flex"><button onClick={close}>← 内容列表</button><b>{current?stages[current.stage]+' v'+current.head:'创建草稿'}</b><span>{current?.live?'线上 v'+current.live:'未上线'}</span></div>
   <p>保存后可预览支持的原题推导。提交前请核对公式、解析与使用授权。草稿不会覆盖当前线上版。</p>
   <div className="op-grid"><section>
    <label>绑定知识点<select disabled={!!current} value={draft.graph_id?draft.graph_id+"/"+draft.point_id:""} onChange={e=>{const p=data.points.find(x=>x.graph_id+"/"+x.point_id===e.target.value);if(p)edit({...draft,graph_id:p.graph_id,point_id:p.point_id})}}>
     <option value="">选择知识点</option>{data.points.map(p=><option key={p.graph_id+p.point_id} value={p.graph_id+"/"+p.point_id}>{p.subject} / {p.name}</option>)}</select></label>
    {(Object.keys(labels) as (keyof typeof labels)[]).map(k=><label key={k}>{labels[k]}<textarea rows={['title','source'].includes(k)?1:4} disabled={current?.stage==='review'||!!revision} value={draft[k]} onChange={e=>edit({...draft,[k]:e.target.value})}/></label>)}
    <label>内部备注（退回、下架必填）<textarea maxLength={400} value={note} onChange={e=>write(e.target.value)}/></label>
    <div className="op-tools">{!revision&&current?.stage!=='review'&&button('save')}
     {!revision&&current&&current.stage!=='published'&&(current.stage==='review'?['publish','return'].map(button):button('submit'))}
     {!revision&&!!current?.live&&button('withdraw')}
     {!!revision&&current?.stage!=='review'&&button('restore')}</div></section>
    <section><div className="op-flex"><b>{revision?'历史版本':'学生预览'}</b><select value={revision} onChange={e=>preview(Number(e.target.value))}><option value={0}>当前内容</option>{history?.versions.map(v=><option value={v.version} key={v.version}>v{v.version} · {time(v.at)}</option>)}</select></div>
    <button onClick={exportLesson}>导出讲义 JSON</button>
    {shown&&<LessonView lesson={shown} visuals={dirty?[]:history?.versions.find(x=>x.version===(revision||current?.head))?.visuals}/>}</section></div>
    {history&&<section><h2>版本记录</h2><Ledger events={history.events} items={data.items}/></section>}
  </>)}
  {tab===2&&<><p>{reports.length} 条待处理 · 共 {data.reports.length} 条</p>{data.reports.map(x=><section key={x.ticket}><div className="op-flex"><b>{x.title} · v{x.version}</b><small>{time(x.at)}</small><button onClick={()=>run(()=>open(data.items.find(a=>a.id===x.id),x.version))}>查看当时版本</button></div>
   <p>{x.text}</p>{x.reply?<b>回复 · {x.reply}</b>:<form onSubmit={e=>{e.preventDefault();const reply=new FormData(e.currentTarget).get('reply');void run(async()=>{await api('/reply',{ticket:x.ticket,reply});await load()})}}><textarea placeholder="回复将显示在学生的反馈记录里" name="reply" required maxLength={600}/><button disabled={busy} className="op-primary">回复并关闭</button></form>}</section>)}</>}
  {tab===3&&<section>{box}<p>共 {data.people.length} 个空间 · 不展示私人试卷和课堂对话</p>{data.people.filter(p=>match((p.name||'匿名')+p.id)).map(p=><div className="op-row" key={p.id}><b>{p.name||'匿名'} · {p.id.slice(0,8)}</b><small>{time(p.created_at)}</small><span>{p.lessons} 节课 · {p.saved} 收藏</span>{!!p.devices&&<button disabled={busy} onClick={()=>confirm('确认让该账号所有设备重新登录？')&&run(async()=>{await api('/revoke/'+p.id,{});await load()})}>退出 {p.devices} 台设备</button>}</div>)}</section>}
  {tab===4&&<section><h2>累计模型用量</h2><p>按已配置的价格估算，未定价的调用单独统计。未接入支付，不显示收入。</p>
  {!data.costs.length&&'暂无调用记录'}{data.costs.map((c,i)=><div className="op-row" key={i}><b>{c.model} · {c.agent}</b><span>{c.call_count} 次 · 失败 {c.failed_calls} 次 · 平均 {(c.duration_ms/c.call_count/1000).toFixed(1)} 秒</span><small>输入 / 输出 {c.prompt_tokens} / {c.completion_tokens} tokens</small><span>{Object.entries(c.estimated_costs).map(([k,v])=>k+' '+v.toFixed(4)).join(' ')}　未定价 {c.unpriced_calls} 次</span></div>)}</section>}
  {tab===5&&<section><h2>最近 100 次内容操作</h2><Ledger events={data.events} items={data.items}/></section>}
  </main>
 </div>
}
