import {useState,type ComponentType} from 'react';
import {ArrowLeft,ArrowRight,Atom,BookOpen,Check,ChevronRight,Compass,Dumbbell,Earth,FlaskConical,GraduationCap,Languages,Leaf,Lightbulb,ListTree,MessageCircle,Monitor,Music,Palette,Search,ShieldCheck,Sigma,Sprout,Timer,Workflow,Wrench} from 'lucide-react';
import {schoolStages,subjectsFor,type SchoolPath,type StageId} from './schoolCatalogData';
import {quadraticGraphPath} from './quadraticKnowledge';
import './school-catalog.css';

const icons:Record<string,ComponentType<{size?:number;strokeWidth?:number}>>={languages:BookOpen,math:Sigma,english:Languages,science:Lightbulb,physics:Atom,chemistry:FlaskConical,biology:Leaf,history:Timer,geography:Earth,ethics:ShieldCheck,computing:Monitor,technology:Wrench,music:Music,art:Palette,pe:Dumbbell,labor:Sprout,practice:Compass};

const hints:Record<string,string>={
   chinese:'阅读理解 · 写作表达',math:'思维训练 · 解题方法',english:'词汇积累 · 听说读写',
   physics:'力与运动 · 声光电',chemistry:'物质结构 · 化学反应',biology:'生物结构 · 生命活动',
   geography:'自然地理 · 人文地理',history:'历史脉络 · 史料分析',ethics:'道德修养 · 法治观念',politics:'政治生活 · 经济社会',
 };

export function SchoolCourseEntry({stageId,onStage,onOpen}:{stageId:StageId;onStage:(id:StageId)=>void;onOpen:(path:SchoolPath)=>void}){
 const [query,setQuery]=useState('');
 const stage=schoolStages.find(item=>item.id===stageId)!;
 const subjects=subjectsFor(stageId).filter(item=>!query.trim()||(item.name+item.description+(hints[item.id]||'')).includes(query.trim()));
 function changeStage(id:StageId){onStage(id);setQuery('');}
 return <section className="subject-shelf" aria-label="学科课程入口">
  <div className="subject-header">
   <h2>探索学科</h2>
   <nav aria-label="选择学段">{schoolStages.map(item=><button key={item.id} aria-pressed={stageId===item.id}
     onClick={()=>changeStage(item.id)} data-stage-id={item.id}>{item.name}</button>)}</nav>
   <label><Search size={17}/><input type="search" aria-label="搜索科目" placeholder="搜索科目或内容" value={query} onChange={e=>setQuery(e.target.value)}/></label>
  </div>
  <div className="subject-grid">{subjects.map(item=>{
    const Icon=icons[item.icon]||BookOpen;
    return <button className="subject-tile" key={item.id} aria-label={'进入'+stage.name+item.name}
        data-subject-id={item.id} onClick={()=>onOpen({stage:stageId,subject:item.id})}>
      <strong>{item.name}</strong>
      <span>{hints[item.id]||item.description}</span>
      <b>进入学习 <ArrowRight size={16}/></b>
      <i aria-hidden="true">{!['chinese','math','english'].includes(item.id)&&<Icon size={72} strokeWidth={1.4}/>}</i>
    </button>;
  })}</div>
  {!subjects.length&&<div className="school-no-results"><Search size={25}/><h3>没有找到这门科目</h3><p>可以切换学段，或试试其他关键词。</p><button onClick={()=>setQuery('')}>查看全部科目</button></div>}

 </section>;
}

export type SchoolLesson={id:string;title:string;completed:boolean;working:boolean;has_started:boolean;last_activity:string};
export default function SchoolCatalog({path,onNavigate,onHome,onStart,onResume,lessons,starting,startError}:{path:SchoolPath;onNavigate:(path:SchoolPath)=>void;onHome:()=>void;onStart:()=>void;onResume:(id:string)=>void;lessons:SchoolLesson[];starting:boolean;startError:string}){
 const stage=schoolStages.find(item=>item.id===path.stage)!,subject=subjectsFor(path.stage).find(item=>item.id===path.subject)!;
 const grade=stage.grades.find(item=>item.id===path.grade),term=grade?path.term:undefined;
 const Icon=icons[subject.icon]||BookOpen;
 const semesters=stage.grades.flatMap(g=>([1,2] as const).map(t=>({grade:g,term:t})));
 const current=semesters.findIndex(item=>item.grade.id===grade?.id&&item.term===term);
 function back(){onNavigate({stage:path.stage,subject:path.subject});}
 function goSemester(at:number){const next=semesters[at];onNavigate({stage:path.stage,subject:path.subject,grade:next.grade.id,term:next.term});}
 return <main className={`school-catalog school-tone-${subject.tone}`}>
  <header className="school-catalog-header"><button className="school-brand" onClick={onHome}><span><GraduationCap size={23}/></span><strong>AI 私教</strong><small>学科课程</small></button><button className="school-back" onClick={grade?back:onHome}><ArrowLeft size={15}/>{grade?'选择年级':'全部科目'}</button></header>
  <nav className="school-breadcrumb" aria-label="课程位置"><button onClick={onHome}>课程中心</button><ChevronRight size={12}/><button onClick={onHome}>{stage.name}</button><ChevronRight size={12}/>{grade?<><button onClick={back}>{subject.name}</button><ChevronRight size={12}/><span>{grade.name} · {term===1?'上学期':'下学期'}</span></>:<span>{subject.name}</span>}</nav>
  <section className="school-subject-hero"><div><span className="school-eyebrow"><BookOpen size={14}/>{stage.name} · {subject.group}</span><h1>{grade?`${grade.name} · ${term===1?'上学期':'下学期'}`:`${stage.name}${subject.name}`}</h1><p>{grade?`给${subject.name}学习留一个清楚的起点。`:subject.description}</p><div className="school-hero-tags"><span>{stage.name}</span><span>{subject.name}</span><span>{grade?'内容筹备中':stage.range}</span></div></div><div className="school-subject-hero-icon" aria-hidden="true"><Icon size={57} strokeWidth={1}/><span>{subject.name}</span></div></section>
  {path.stage === 'junior' && path.subject === 'math' && !grade && <a className="school-back" href={quadraticGraphPath}><Workflow size={16}/>二次函数知识图谱<ArrowRight size={15}/></a>}
  {!grade&&<>
   <section className="school-free-entry" aria-label="自由学习入口"><span className="school-free-icon"><MessageCircle size={26} strokeWidth={1.5}/></span><div><span className="school-eyebrow">不必先选年级与学期</span><h2>聊一聊，从想学的地方开始。</h2><p>直接说想学什么。没想好，就先选一个感兴趣的小课方向。</p><small>已选：{stage.name} · {subject.name}</small></div><button disabled={starting} onClick={onStart}>{starting?'正在打开小课…':'自由开始学习'}<ArrowRight size={17}/></button></section>
   {startError&&<p className="school-start-error" role="alert">{startError} 可以再点一次开始。</p>}
   {lessons.length>0&&<section className="school-recent-lessons" aria-label="这个科目的自由小课"><div className="school-section-heading"><h2>继续之前的小课</h2><small>{lessons.length} 节已保存</small></div><div>{lessons.map(lesson=><button key={lesson.id} onClick={()=>onResume(lesson.id)}><span><MessageCircle size={16}/>{lesson.completed?'已结束':lesson.working?'正在处理':lesson.has_started?'学习中':'待开始'}</span><strong>{lesson.title}</strong><small>{new Date(lesson.last_activity).toLocaleDateString('zh-CN',{month:'long',day:'numeric'})}<ArrowRight size={15}/></small></button>)}</div></section>}
   <div className="school-entry-divider"><span>也可以，按年级与学期找课程</span></div>
  </>}
  {!grade?<section aria-label="选择年级和学期"><div className="school-section-heading"><div><span className="school-eyebrow">再选一个学习起点</span><h2>你想学哪一学期？</h2></div><small>{stage.grades.length} 个年级 · {stage.grades.length*2} 个学期入口</small></div><div className="school-grade-grid">{stage.grades.map((item,i)=><article className="school-grade-card" key={item.id}><div><span>{String(i+1).padStart(2,'0')}</span><h3>{item.name}</h3><small>{subject.name}</small></div><div className="school-term-grid">{([1,2] as const).map(t=><button key={t} aria-label={`${item.name}${t===1?'上学期':'下学期'}`} onClick={()=>onNavigate({stage:path.stage,subject:path.subject,grade:item.id,term:t})}><BookOpen size={21} strokeWidth={1.4}/><strong>{t===1?'上学期':'下学期'}</strong><span>查看课程<ArrowRight size={14}/></span></button>)}</div></article>)}</div></section>:<>
   <div className="school-semester-layout"><section className="school-units" aria-label="学期课程单元"><div className="school-section-heading"><div><span className="school-eyebrow">一步一个知识点</span><h2>本学期的课程</h2></div><span className="school-coming-tag">筹备中</span></div><div className="school-units-placeholder"><span className="school-empty-icon"><ListTree size={34} strokeWidth={1.3}/></span><h3>课程内容正在准备中</h3><p>这里将按单元和小节整理学习内容。<br/>准备好后，就能从想补的那一课开始。</p><div className="school-unit-preview" aria-hidden="true">{[0,1,2].map(i=><div key={i}><span/><div><i/><i/></div><ChevronRight size={15}/></div>)}</div><button className="school-back" onClick={back}>看看其他学期<ArrowRight size={15}/></button></div></section><aside className="school-learning-location" aria-label="当前学习位置"><span className="school-eyebrow"><Workflow size={14}/>你选好的学习方向</span><h2>学习，从这里出发</h2><ol><li><span><Check size={12}/></span><div><small>学段</small><strong>{stage.name}</strong></div></li><li><span><Check size={12}/></span><div><small>科目</small><strong>{subject.name}</strong></div></li><li><span><Check size={12}/></span><div><small>年级与学期</small><strong>{grade.name} · {term===1?'上学期':'下学期'}</strong></div></li><li className="pending"><span>4</span><div><small>下一步</small><strong>选择单元与小节</strong></div></li></ol><p>课程内容逐步完善，<br/>每个起点都为你留好。</p></aside></div>
   <nav className="school-semester-nav" aria-label="切换学期">{current>0?<button onClick={()=>goSemester(current-1)}><ArrowLeft size={16}/><span><small>上一学期</small>{semesters[current-1].grade.name} · {semesters[current-1].term===1?'上学期':'下学期'}</span></button>:<span/>}{current<semesters.length-1&&<button onClick={()=>goSemester(current+1)}><span><small>下一学期</small>{semesters[current+1].grade.name} · {semesters[current+1].term===1?'上学期':'下学期'}</span><ArrowRight size={16}/></button>}</nav>
  </>}
  <footer className="school-catalog-footer"><Sprout size={15}/><span>先找到想学的方向，再一步步向前。</span><button onClick={onHome}>换个科目<ArrowRight size={14}/></button></footer>
 </main>;
}
