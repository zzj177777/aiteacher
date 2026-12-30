import {useEffect,useState} from 'react';
import {ArrowRight, Bookmark, BookOpen, Check, ChevronLeft, ChevronRight, FileScan, Library, MessageCircle, Search, Timer, Network, Target, CalendarDays} from 'lucide-react';
import MatrixDemo,{type MatrixData} from './MatrixDemo';
import RichText from './RichText';
import {StudyButton,libraryRequest} from './study';

export type Lesson={title:string;graph_id:string;point_id:string;source:string;concept:string;practice:string;answer:string;mistake:string};
export type Point={name:string;subject:string;chapter:string;graph_id:string;point_id:string};
type Item=Lesson&Point&{visuals:{id:string;demo:MatrixData}[];id:string;version:number;reviewed:boolean;saved:boolean;read:boolean};
type Catalog={items:Item[];reports:{text:string;id:string;version:number;reply:string;at:string}[]};
type Overview={target:{title:string;deadline:string}|null;attempts:number;lessons:number;saved:number};

export function OverviewStrip(){
 const [info,set]=useState<Overview>(),[editing,edit]=useState(false),[error,fail]=useState('');
 useEffect(()=>{libraryRequest<Overview>('target').then(set).catch(e=>fail(e.message))},[]);
 const goal=info?.target,now=new Date();
 const days=goal?Math.round((Date.parse(goal.deadline)-Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()))/86400000):0;
 async function save(target:Overview['target']){
   try{await libraryRequest('target',target||{title:'',deadline:null});if(info)set({...info,target});edit(false);fail('')}
   catch(e){fail((e as Error).message)}
 }
 return <section className="hub-strip">
  <div><button disabled={!info} onClick={()=>edit(!editing)}><CalendarDays/><span>{goal?.title||'考试倒计时'}<b>{!goal?'设置考试目标':days===0?'今天考试':days>0?'还剩 '+days+' 天':'考试已结束'}</b></span><ChevronRight size={16}/></button>
  {([['我的小课',info?.lessons,'/?home&view=courses'],['测评作答',info?.attempts,'/learning-profile'],['收藏讲义',info?.saved,'/learn?saved']] as const).map(([name,n,url])=>
    <a href={url} key={name}>{name}<b>{n??'—'}</b></a>)}</div>
  {editing&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void save({title:String(f.get('title')),deadline:String(f.get('deadline'))})}}>
    <input name="title" required maxLength={40} aria-label="考试名称" placeholder="如 线性代数期末" defaultValue={goal?.title}/>
    <input type="date" name="deadline" required aria-label="考试日期" defaultValue={goal?.deadline}/>
    <button className="ui-primary">保存目标</button>{goal&&<button type="button" onClick={()=>save(null)}>清除</button>}
    <button type="button" onClick={()=>edit(false)}>取消</button></form>}
  {error&&<p role="alert">{error}</p>}
 </section>
}

export function LessonView({lesson,quiz=false,visuals=[]}:{lesson:Lesson;quiz?:boolean;visuals?:Item["visuals"]}){
 const [reveal,show]=useState(!quiz);
 return <article className="hub-lesson">
  <h2>{lesson.title}</h2>
  {!quiz&&<><h3>核心概念</h3><RichText text={lesson.concept}/></>}
  <div className="hub-question"><h3>{quiz?'先独立作答':'典型例题'}</h3><RichText text={lesson.practice}/></div>
  {!reveal?<button className="ui-primary" onClick={()=>show(true)}>查看思路与解答</button>:<>
   <h3>例题解析</h3>{visuals.map(v=><MatrixDemo key={v.id} title="原题推导" data={v.demo}/>)}<RichText text={lesson.answer}/>
   {quiz&&<><h3>回顾概念</h3><RichText text={lesson.concept}/></>}
   <aside><h3>容易出错的地方</h3><RichText text={lesson.mistake}/></aside>
  </>}
 </article>
}

const learnLinks=[
 [Library,'我的课程','继续学习','/?home&view=courses'],[Network,'知识图谱','线性代数','/knowledge-graph/linear-algebra'],[BookOpen,'个人资料库','查看与上传','/?home&view=materials']
] as const;
const drills=[
 [FileScan,'真题研究','逐题精讲','/exam-analysis?bank'],[Timer,'模拟考试','真题与变式','/exam-analysis?bank&tab=mock'],[Target,'薄弱项复习','查看学情','/learning-profile']
] as const;

export default function ContentHub(){
 const quiz=location.pathname==='/practice';
 const params=new URLSearchParams(location.search);
 const [data,set]=useState<Catalog>(),[error,fail]=useState(''),[query,search]=useState(''),[subject,choose]=useState(''),[chapter,filter]=useState('');
 const [special,onlyExamples]=useState(false);
 const [saved,star]=useState(params.has('saved')),[current,select]=useState(params.get('id')),[reports,inbox]=useState(params.has('reports'));
 const [busy,wait]=useState(false),[report,write]=useState(false);
 async function load(){set(await libraryRequest<Catalog>('catalog'))}
 useEffect(()=>{
  load().catch(e=>fail(e.message));
  function back(){select(new URLSearchParams(location.search).get('id'));write(false)}
  window.addEventListener('popstate',back);return ()=>window.removeEventListener('popstate',back)
 },[]);
 function open(id:string|null){
  const url=new URL(location.href);
  if(id)url.searchParams.set('id',id);else url.searchParams.delete('id');
  history.pushState(null,'',url);select(id);write(false);fail('');window.scrollTo(0,0);
 }
 const items=data?.items||[],item=items.find(x=>x.id===current);
 const list=items.filter(x=>(!special||x.visuals.length>0)&&(!subject||x.subject===subject)&&(!chapter||x.chapter===chapter)&&(!saved||x.saved)&&[x.title,x.name,x.chapter,x.concept,x.practice].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const i=list.findIndex(x=>x.id===current);
 async function mark(x:Item,action:string,text=''){
  wait(true);fail('');
  try{await libraryRequest('catalog',{id:x.id,version:x.version,action,text});await load();write(false)}
  catch(e){fail((e as Error).message)}finally{wait(false)}
 }
 const starButton=(x:Item)=><button className="hub-star" aria-pressed={x.saved} aria-label={x.saved?'取消收藏':'收藏讲义'} disabled={busy} onClick={()=>mark(x,x.saved?'unsave':'save')}><Bookmark size={18} fill={x.saved?'currentColor':'none'}/></button>;
 return <main className="hub">
  {error&&<p role="alert">{error}</p>}
  {!data?!error&&<p>正在读取内容…</p>:current?<div className="hub-reader">
   <div className="hub-flex"><button onClick={()=>open(null)}><ChevronLeft/>返回{quiz?'题单':'目录'}</button>
    <button disabled={i<=0} onClick={()=>open(list[i-1].id)}>上{quiz?'一题':'一篇'}</button>
    <button disabled={i<0||i+1>=list.length} onClick={()=>open(list[i+1].id)}>下{quiz?'一题':'一篇'}<ChevronRight size={16}/></button></div>
   {!item?<p>内容已下架或不可用，请返回目录。</p>:<>
    <section className="hub-paper"><div className="hub-flex"><small>{item.subject}　/　{item.chapter}　·　{item.reviewed?'审核发布':'内置 · 待人工复核'} v{item.version}</small>{starButton(item)}</div>
    <LessonView key={item.id} lesson={item} visuals={item.visuals} quiz={quiz}/>
    <div className="hub-flex"><small>来源 · {item.source}</small>
      <button onClick={()=>write(!report)}><MessageCircle size={16}/>反馈纠错</button>
      <button disabled={busy||item.read} onClick={()=>mark(item,'read')}><Check size={16}/>{item.read?'已读':'标为已读'}</button></div>
    {report&&<form onSubmit={e=>{e.preventDefault();void mark(item,'report',String(new FormData(e.currentTarget).get('text')))}}><textarea required maxLength={600} name="text" placeholder="请指出具体问题，请勿填写个人信息"/><button disabled={busy} className="ui-primary">提交反馈</button></form>}
    {data.reports.filter(x=>x.id===current).map(x=><p key={x.at}>v{x.version} · {x.text}<br/><b>{x.reply||'已提交，等待回复'}</b></p>)}
    </section>
    <section className="hub-actions"><h3>继续巩固</h3>
    <StudyButton key={item.id+item.version} goals={[{graph_id:item.graph_id,point_id:item.point_id,mode:'lesson',asset_id:item.id,asset_version:item.version}]} offerDigital label="文字课堂"/>
    <StudyButton goals={[{graph_id:item.graph_id,point_id:item.point_id,mode:quiz?'transfer':'diagnostic'}]} label={quiz?'做一道变式':'测一测'}/>
    <a href={'/knowledge-graph/'+item.graph_id+'#'+item.point_id}>定位到知识图谱 <ArrowRight size={15}/></a>
    <small>已读只记录阅读进度。独立完成测评后，结果会记入学习档案。</small></section>
   </>}
  </div>:<>
   <div className="hub-links">{(quiz?drills:learnLinks).map(([Icon,name,hint,url])=><a key={name} href={url}><i><Icon/></i><span>{name}<small>{hint}</small></span><ChevronRight size={18}/></a>)}</div>
   <div className="hub-flex"><h2>{quiz?'按知识点练习':'知识讲义'} <small>{list.length}</small></h2>
   <button aria-pressed={saved} onClick={()=>star(!saved)}><Bookmark size={17}/>我的收藏</button>
   <button aria-pressed={reports} onClick={()=>inbox(!reports)}><MessageCircle size={17}/>反馈记录</button></div>
   {reports&&<section className="hub-paper">{data.reports.length?data.reports.map(x=><p key={x.at}><button onClick={()=>open(x.id)}>{items.find(r=>r.id===x.id)?.title||'历史内容'} · v{x.version}</button>　{x.text}<br/>{x.reply||'等待回复'}</p>):'还没有反馈记录。'}</section>}
   <div className="hub-search"><button aria-pressed={special} className="ui-secondary" onClick={()=>onlyExamples(!special)}>分步演示</button><label><Search size={18}/><input placeholder="搜索知识点、概念或例题" value={query} onChange={e=>search(e.target.value)}/></label>
    <select aria-label="学科" value={subject} onChange={e=>{choose(e.target.value);filter('')}}><option value="">全部学科</option>{[...new Set(items.map(x=>x.subject))].map(s=><option key={s}>{s}</option>)}</select>
    <select aria-label="章节" value={chapter} onChange={e=>filter(e.target.value)}><option value="">全部章节</option>{[...new Set(items.filter(x=>!subject||subject===x.subject).map(x=>x.chapter))].map(s=><option key={s}>{s}</option>)}</select>
   </div>
   {!list.length&&<p>暂无匹配内容。试试其他章节，或取消收藏筛选。</p>}
   {[...new Set(list.map(x=>x.chapter))].map(c=><section key={c} className="hub-group"><h3>{c}</h3><div>{list.filter(x=>x.chapter===c).map(x=>
    <article key={x.id}><button onClick={()=>open(x.id)}><small>{x.subject}　·　{x.reviewed?'审核发布':'内置'} {x.read?' · 已读':''}</small><b>{x.title}</b><span>{quiz?'开始练习':'阅读讲义'} <ArrowRight size={15}/></span></button>{starButton(x)}</article>)}</div></section>)}
  </>}
 </main>
}
