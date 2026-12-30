import React, {Suspense,lazy,useEffect,useRef,useState} from 'react';
import useObservationDraft from './useObservationDraft';
import './chat.css';
import {LessonActions,LessonRoute,QuestionPin,originalLink,type ExamLesson} from './ExamLesson';
import MathExperiment from './MathExperiment';
import UsagePanel from './UsagePanel';
import SelectionExplainer from './SelectionExplainer';
import LearningIntake, {type LearningIntakeData} from './LearningIntake';
import PlannerDebugPanel from './PlannerDebugPanel';
import PlainLanguageProvider,{AnnotatedMessage,AnnotatedRichText} from './PlainLanguagePanel';
import type {DrawingSpec} from './TeachingDrawing';
import RichText from './RichText';
import PlannerCourseResult,{type CourseToolResult} from './PlannerCourseResult';
import TeacherStylePicker,{type TeacherStyle} from './TeacherStylePicker';
import {
 CHAT_SESSION_HISTORY_KEY, fetchClassroomSnapshot, readSessionHistory, requestClassroom,
 sendClassroomEvent, useClassroomPolling, useClassroomSession, writeSessionHistory,
 type CreatedSession, type Credential,
} from './classroomSession';
const TeachingDrawing=lazy(()=>import('./TeachingDrawing'));

export type {Credential} from './classroomSession';
export type CourseContext={id:string;title:string;description:string};
export type SchoolContext={stage_id:'primary'|'junior'|'senior';subject_id:string;stage_label:string;subject_label:string};
type TopicChoice={id:string;title:string;description:string};
type Message={question_id?:string;course_result?:CourseToolResult;teacher_style?:TeacherStyle;id:string;agent:string;text:string;kind?:string;to_agent?:string;status?:string;task_id?:string;visuals?:DrawingSpec[];visual_error?:string;topic_choices?:TopicChoice[]};
type Task={id:string;sender:string;recipient:string;objective:string;reason:string;status:string;feedback?:Record<string,unknown>};
type Plan={id:string;goal:string;steps:string[];nodes:{id:string;title:string;status:string;delivered:boolean}[];progress_note?:string};
type Snapshot={exam_lesson?:ExamLesson;study_target?:{point_id?:string};retryable?:boolean;purpose?:string;teacher_style?:TeacherStyle;mode:string;revision:number;completed:boolean;working:boolean;messages:Message[];active_agent:string;profile:{goal:string;background:string};plan:Plan|null;pending_question:{numeric?:boolean;id:string;question:string;objective:string}|null;tasks:Task[];evidence:{question:string;answer:string;verdict:string;observation:string;source:string;assisted?:boolean}[];report:unknown;course?:CourseContext|null;school_context?:SchoolContext|null;topic_choices?:TopicChoice[];section?:{id:string;position:number;title:string;objective:string;outcomes:string[]}|null};
const names:Record<string,string>={planner:'教学安排 Agent',course_planner:'课程规划工具',lecturer:'授课 Agent',assessment:'测评 Agent',drawing:'教学绘图工具',student:'你'};

function LearningRoute({plan}:{plan:Plan}){
 const current=plan.nodes.find(n=>n.status==='current');
 const [selected,setSelected]=useState(current?.id??plan.nodes[0]?.id??'');
 useEffect(()=>setSelected(current?.id??plan.nodes.at(-1)?.id??''),[plan.id,current?.id]);
 const node=plan.nodes.find(n=>n.id===selected);
 const done=plan.nodes.filter(n=>n.status==='completed').length;
 return <section className="learning-route" aria-label="教学大纲与进度"><div className="route-heading"><div><strong>学习路线</strong><span><RichText text={plan.goal}/></span></div><span>{done} / {plan.nodes.length} 节点已确认理解</span></div><ol className="route-graph">{plan.nodes.map((n,i)=><li key={n.id} className={n.status}><button type="button" aria-label={`查看节点${i+1}：${n.title}`} aria-current={n.status==='current'?'step':undefined} aria-pressed={selected===n.id} onClick={()=>setSelected(n.id)}><span className="route-dot">{n.status==='completed'?'✓':i+1}</span><span className="route-node-title"><RichText text={n.title}/></span><small>{n.status==='completed'?'已确认理解':n.status==='current'?(n.delivered?'正在学习':'当前待开始'):'待学习'}</small></button>{i<plan.nodes.length-1&&<span className="route-arrow" aria-hidden="true">↓</span>}</li>)}</ol>{node&&<p className="route-detail"><strong>节点 {plan.nodes.indexOf(node)+1}：</strong><RichText text={node.title}/></p>}<small>{plan.progress_note||'进度表示学生确认已理解，不等同于测评掌握。'} 点击节点可查看内容，不会跳课。</small></section>;
}

export default function ChatApp({initialSession,course,school,libraryToken,onLibrary,onSessionCreated,libraryLabel='课程管理'}:{initialSession?:Credential;course?:CourseContext|null;school?:SchoolContext;libraryToken?:string;onLibrary?:()=>void;onSessionCreated?:(credential:Credential)=>void;libraryLabel?:string}={}){
 const [sessions,setSessions]=useState<Credential[]>([]);
 const {credential,credentialRef,snapshot:state,selectCredential,acceptSnapshot}=useClassroomSession<Snapshot>();
 const [input,setInput]=useState(''); const [recipient,setRecipient]=useState('auto');
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
 const [collaboration,setCollaboration]=useState(false);
 const [intakeOpen,setIntakeOpen]=useState(true);
 const selectedSchool=state?state.school_context||null:school||null;
 const tail=useRef<HTMLDivElement>(null);
 const locked=useRef(false);

 function save(items:Credential[]){
  writeSessionHistory(CHAT_SESSION_HISTORY_KEY,items);
  setSessions(items);
 }

 async function restore(cred:Credential){
  selectCredential(cred);
  setError('');
  try{
   const snapshot=await fetchClassroomSnapshot<Snapshot>(cred);
   if(acceptSnapshot(snapshot,cred)){
    setIntakeOpen(snapshot.purpose!=='course_planning'&&!snapshot.school_context&&!snapshot.completed&&!snapshot.plan&&!snapshot.messages.some(m=>m.agent==='student'));
   }
  }catch(e){
   if(credentialRef.current===cred)setError((e as Error).message);
  }
 }

 useEffect(()=>{
  let alive=true;
  void (async()=>{
   try{
    const items=readSessionHistory(CHAT_SESSION_HISTORY_KEY);
    setSessions(items);
    if(initialSession)await restore(initialSession);
    else if(!onLibrary&&items.length)await restore(items[0]);
   }catch{
    if(alive)setError('本机恢复入口无法读取，可以开始新会话。');
   }finally{
    if(alive)setLoading(false);
   }
  })();
  return()=>{alive=false;};
 },[]);
 useClassroomPolling<Snapshot>(credential,state?.working,locked,(snapshot,cred)=>{
  if(acceptSnapshot(snapshot,cred))setError('');
 },cred=>{
  if(credentialRef.current===cred)setError('暂时无法获取生成进度，正在重试。');
 });
 const lesson=state?.exam_lesson;
 const original=lesson?state?.messages.find(m=>m.kind==='original'):undefined;
 useEffect(()=>{
   if(lesson){
     if(state?.working||intakeOpen)return;
     const last=state?.messages.filter(m=>!['receipt','handoff'].includes(m.kind||'')).at(-1);
     if(last&&last.kind!=='original'&&(last.kind!=='worked'||state?.messages.some(m=>m!==last&&m.kind==='worked'))){
       document.getElementById('lesson-message-'+last.id)?.scrollIntoView({block:'start'});
     }
     return;
   }
   if(!intakeOpen)tail.current?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'nearest'});},[state?.messages.length,state?.working,intakeOpen,lesson?.stage]);
 async function refreshAfterConflict(cred:Credential){
  try{
   acceptSnapshot(await fetchClassroomSnapshot<Snapshot>(cred),cred);
  }catch{/* Keep the original conflict message. */}
 }

 async function start(intake?:LearningIntakeData){
  if(locked.current)return false;
  locked.current=true;
  setBusy(true);
  setError('');
  let cred=credential,snapshot=state;
  try{
   const fresh=cred&&snapshot&&!snapshot.completed&&!snapshot.plan&&!snapshot.messages.some(m=>m.agent==='student');
   if(!fresh){
    const data=await requestClassroom<CreatedSession<Snapshot>>('/api/sessions',libraryToken?{token:libraryToken}:null,{
     mode:'chat',
     course_id:course?.id??null,
     title:intake?.topic.slice(0,100)||'新的小课',
     ...(selectedSchool?{school_context:{stage_id:selectedSchool.stage_id,subject_id:selectedSchool.subject_id}}:{}),
    });
    cred={session_id:data.session_id,token:data.token,title:`${intake?.topic.slice(0,24)||'学习会话'} · ${new Date().toLocaleString('zh-CN')}`};
    snapshot=data.snapshot;
    selectCredential(cred);
    acceptSnapshot(snapshot,cred);
    save([cred,...sessions]);
    onSessionCreated?.(cred);
   }
   if(!cred||!snapshot)throw new Error('会话未能创建，请重试。');
   if(intake)acceptSnapshot(await sendClassroomEvent<Snapshot>(cred,snapshot.revision,'chat_intake',intake),cred);
   setIntakeOpen(false);
   setInput('');
   return true;
  }catch(e){
   setError((e as Error).message);
   if(cred&&(e as {status?:number}).status===409)await refreshAfterConflict(cred);
   return false;
  }finally{
   locked.current=false;
   setBusy(false);
  }
 }

 const {composer,insertObservation}=useObservationDraft(input,setInput,()=>setRecipient('lecturer'));
 async function send(type:string,text?:string){
  if(!credential||!state||locked.current)return;
  locked.current=true;
  setBusy(true);
  setError('');
  try{
   const payload=type==='chat_message'?{text:text??input,recipient}:type==='chat_choose_topic'?{choice_id:text}:type==='chat_teacher_style'?{style_id:text}:{};
   const snapshot=await sendClassroomEvent<Snapshot>(credential,state.revision,type,payload);
   if(acceptSnapshot(snapshot,credential)&&type==='chat_message'){setInput('');setRecipient('auto');}
  }catch(e){
   setError((e as Error).message);
   if((e as {status?:number}).status===409)await refreshAfterConflict(credential);
  }finally{
   locked.current=false;
   setBusy(false);
  }
 }
 function download(){if(!state)return;const text=`# 学习记录\n\n目标：${state.profile.goal||'尚未明确'}\n\n${state.messages.filter(m=>m.status!=='pending').map(m=>`## ${names[m.agent]||m.agent}${m.to_agent?` → ${names[m.to_agent]}`:''}\n\n${m.text}`).join('\n\n')}\n\n## 测评证据（模型判断）\n\n${state.evidence.map(e=>`${e.question}\n回答：${e.answer}\n${e.verdict}：${e.observation}`).join('\n\n')}`;const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='AI私教-学习记录.md';a.click();URL.revokeObjectURL(url);}
 return <main className={`chat-app${lesson?' exam-lesson-room':''}${state?.study_target?' study-room':''}${intakeOpen?' intake-visible':state?state.purpose==='course_planning'?' course-planning-chat':' classroom-with-notes':''}`}><SelectionExplainer credential={intakeOpen?null:credential}/>
  <header>{lesson?<><a className="lesson-back" href={originalLink(lesson)}>← 返回题库</a>
   <h1>讲题小课 · 第 {lesson.number||'?'} 题</h1>
   {credential&&<a className="digital-classroom-entry" href={'/digital-classroom?session='+encodeURIComponent(credential.session_id)}>切换到数字人课堂 →</a>}</>:<>{onLibrary&&<button disabled={busy} onClick={onLibrary}>← {libraryLabel}</button>}<a className="digital-classroom-entry" href={(credential||initialSession)?`/digital-classroom?session=${encodeURIComponent((credential||initialSession)!.session_id)}`:'/digital-classroom'} target="_blank" rel="noopener noreferrer">✦ 数字人课堂 ↗</a><h1>{selectedSchool?selectedSchool.stage_label+selectedSchool.subject_label:course?.title||'AI 私教'} · {state?.section?`第${state.section.position}节 ${state.section.title}`:intakeOpen?'新建小课':'聊天课堂'}</h1>{!state?.section&&<button disabled={busy||loading||intakeOpen} onClick={()=>{if(selectedSchool){void start();return;}setIntakeOpen(true);setError('');window.scrollTo({top:0,behavior:'smooth'});}}>新学习会话</button>}</>}{!intakeOpen&&<><button disabled={!state} onClick={download}>下载记录</button>{state&&!state.completed&&(state.section&&onLibrary?<button disabled={busy} onClick={onLibrary}>保存并返回课程</button>:<button disabled={busy} onClick={()=>send('chat_end')}>结束并保存</button>)}</>}</header>
  <p className="chat-caption">{lesson?<>{lesson.kind} · 题目版本 {lesson.revision} · {lesson.approved?'已人工审核':lesson.checked?'答案已验算，讲解供参考':'参考解析尚未人工审核'}。变式由 AI 评阅。</>:state?.study_target?'专项课堂 · 数值练习由程序核对，开放题由 AI 评阅。':selectedSchool?'已带入学段与科目，直接聊想学的内容即可。':intakeOpen?'每个人都有自己的起点，也值得有自己的学习节奏。':course?'本次学习围绕所属课程展开。测评为模型判断，可能存在误判。':'不限课题，通过对话探索教学安排、授课和测评的协作。测评为模型判断，可能存在误判。'}</p>
  {selectedSchool&&<p className="school-chat-context" aria-label="本次小课的学段和科目"><span>{selectedSchool.stage_label}</span><span>{selectedSchool.subject_label}</span><small>具体年级与基础可以在聊天中慢慢了解</small></p>}
  {course&&<p className="chat-caption">学习范围：<strong>{course.title}</strong>。其他学科请返回课程管理，选择对应课程。</p>}
  {state?.section&&<section className="assigned-section-banner" aria-label="当前课程小节"><div><span>课程路线 · 第 {state.section.position} 节</span><strong>{state.section.title}</strong><p>{state.section.objective}</p></div>{state.plan?.nodes.length&&state.plan.nodes.every(node=>node.status==='completed')?<button onClick={onLibrary}>本节节点已确认，回到课程学习下一节 →</button>:<small>下方的学习路线，只安排本节内的教学节点。</small>}</section>}
  {!onLibrary&&sessions.length>0&&<label className="chat-sessions">恢复会话 <select aria-label="恢复学习会话" value={credential?.session_id||''} disabled={busy} onChange={e=>{const cred=sessions.find(c=>c.session_id===e.target.value);if(cred)restore(cred);}}>{sessions.map(c=><option key={c.session_id} value={c.session_id}>{c.title}</option>)}</select></label>}
  {error&&<p role="alert" className="chat-error">{error}</p>}
  {loading?<p role="status">正在恢复记录…</p>:!state&&initialSession?<div className="chat-error"><button onClick={()=>void restore(initialSession)}>重新读取课堂</button></div>:intakeOpen||!state?<LearningIntake busy={busy} onSubmit={start} onSkip={()=>{void start();}} onCancel={state?()=>setIntakeOpen(false):undefined}/>:<>
   <div className="chat-teacher-style">{state.retryable&&<button disabled={busy} onClick={()=>void send('chat_retry')}>重试未完成的步骤</button>}<details><summary>教学风格 · {state.teacher_style?.name||'选择老师'}</summary><TeacherStylePicker value={state.teacher_style} disabled={busy||state.working||state.completed} onChange={id=>void send('chat_teacher_style',id)}/></details></div>
   <div className="chat-toolbar"><span>当前：{names[state.active_agent]}</span><label><input type="checkbox" checked={collaboration} onChange={e=>setCollaboration(e.target.checked)}/> 显示 Agent 交接</label>{state.working&&<strong role="status">{lesson?'老师正在准备…':'Agent 正在处理，可以发送新消息打断'}</strong>}{state.completed&&<strong>已保存</strong>}</div>
   <PlainLanguageProvider key={credential?.session_id} credential={credential} messages={state.messages} working={state.working}><div className="chat-layout"><aside className="learning-sidebar" aria-label="学习路线与课堂记录">{collaboration&&credential&&<PlannerDebugPanel key={credential.session_id} credential={credential} revision={state.revision} working={state.working}/>}{lesson?<LessonRoute lesson={lesson}/>:state.plan?.nodes?.length ? <LearningRoute plan={state.plan}/>:null}{!lesson&&state.study_target?.point_id&&!state.pending_question&&<MathExperiment point={state.study_target.point_id}/>}<div className="chat-inspector">{collaboration&&credential&&<UsagePanel credential={credential} revision={state.revision}/>}<details><summary>当前教学安排</summary><p>目标：<RichText text={state.profile.goal||'尚未明确'}/></p><p>基础自述：<RichText text={state.profile.background}/></p>{state.plan&&<ol>{state.plan.steps.map((s,i)=><li key={i}><RichText text={s}/></li>)}</ol>}</details><details><summary>任务与反馈 · {state.tasks.length}</summary>{state.tasks.map(t=><div className="task-record" key={t.id}><strong>{names[t.sender]} → {names[t.recipient]}</strong><p>任务：<RichText text={t.objective}/></p><p>依据：<RichText text={t.reason}/></p><small>{t.status}</small>{t.feedback&&<pre>{JSON.stringify(t.feedback,null,2)}</pre>}</div>)}</details><details><summary>学习证据 · {state.evidence.length}</summary>{state.evidence.map((e,i)=><div className="task-record" key={i}><p>{e.question}</p><p>{e.verdict}：{e.observation}</p><small>{e.assisted?'使用过讲解帮助 · ':''}模型判断，不等同于长期掌握。</small></div>)}</details></div></aside><div className="conversation-column">
   {lesson&&original&&<QuestionPin key={original.id} source={original} lesson={lesson} place="chat"/>}
   <section className="conversation" aria-label="课堂对话" aria-live="polite">{state.messages.filter(m=>m!==original&&(collaboration||m.kind!=='handoff')).map(m=><AnnotatedMessage key={m.id} source={m}><article id={lesson?'lesson-message-'+m.id:undefined} data-lesson-kind={lesson?(m.question_id?'practice':m.kind):undefined} className={`conversation-message ${m.agent} ${m.kind==='handoff'?'transfer':''}`} key={m.id} data-message-id={m.id}><div className="conversation-message-header"><strong>{lesson&&m.kind==='worked'?'原题精讲':lesson&&m.kind==='method'?'同类题方法':names[m.agent]||m.agent}{m.to_agent?` → ${names[m.to_agent]}`:''}</strong>{m.teacher_style&&m.kind!=='handoff'&&<span className="teacher-style-badge">{m.teacher_style.name} · v{m.teacher_style.version}</span>}<small>{lesson&&m.status==='local'&&m.kind==='worked'?'题库解析':lesson&&m.status==='local'&&m.kind==='method'?'本地归纳':m.status==='ai'?'DeepSeek':m.kind==='handoff'?'⇄ Agent 交接':m.status==='pending'?'生成中':m.status==='failed'?'未成功':m.status==='cancelled'?'已替代':''}</small></div><div className="conversation-message-text"><AnnotatedRichText source={m}/></div>{m.course_result&&<PlannerCourseResult result={m.course_result}/>} {m.topic_choices&&<div className="school-topic-choices" aria-label="可选择的小课方向">{m.topic_choices.map(choice=><button type="button" key={choice.id} aria-label={`选择小课：${choice.title}`} disabled={busy||state.working||state.completed||!state.topic_choices?.some(activeChoice=>activeChoice.id===choice.id)} onClick={()=>void send('chat_choose_topic',choice.id)}><strong>{choice.title}</strong><span>{choice.description}</span><small>就学这个 →</small></button>)}</div>}{m.visual_error&&<p className="drawing-error">{m.visual_error}</p>}{m.visuals?.map(v=><Suspense key={v.id} fallback={<p>正在加载教学图…</p>}><TeachingDrawing spec={v} onDraft={state.completed||state.pending_question||busy?undefined:insertObservation}/></Suspense>)}</article></AnnotatedMessage>)}</section>{selectedSchool&&!state.completed&&!state.plan&&!state.profile.goal&&<div className="school-topic-prompt"><span>{state.topic_choices?.length?'也可以自己输入想学的内容。':'还不确定从哪里开始？'}</span><button type="button" disabled={busy||state.working} onClick={()=>void send('chat_suggest_topics')}>{state.topic_choices?.length?'换几个方向':'还没想好，给我几个选项'}</button></div>}{!state.completed&&!lesson?.issue&&<form className="conversation-compose" onSubmit={e=>{e.preventDefault();if(input.trim())send('chat_message');}}>{lesson?<LessonActions lesson={lesson} disabled={busy||state.working} send={send}/>:<><div className="teaching-shortcuts">{state.study_target&&<>
    {state.pending_question?.numeric&&<button type="button" disabled={busy||state.working} onClick={()=>send('study_hint')}>看提示</button>}
    {!state.pending_question&&<>
     {state.study_target.point_id&&<>
      <button type="button" disabled={busy||state.working} onClick={()=>send('study_lesson')}>看标准讲解</button>
      <button type="button" disabled={busy||state.working} onClick={()=>send('study_variant')}>独立练习</button>
      <button type="button" disabled={busy||state.working} onClick={()=>send('study_transfer')}>换一道变式</button>
     </>}
     <button type="button" disabled={busy||state.working} onClick={()=>send('study_probe')}>AI 出一道诊断题</button>
     <a href="/learning-profile">查看档案</a>
    </>}
   </>}{selectedSchool&&state.plan&&!state.plan.nodes.some(node=>node.delivered)&&<button type="button" disabled={busy||state.working||!!state.pending_question} onClick={()=>void send('chat_message','开始吧')}>按这个计划开始</button>}<button type="button" disabled={busy||state.working||(!state.plan&&!state.messages.some(m=>m.agent==='lecturer'&&m.status==='ai'))} onClick={()=>send('chat_example')}>✦ 举个例子</button><button type="button" disabled={busy||state.working||!!state.pending_question||!state.plan?.nodes?.some(n=>n.status==='current')} onClick={()=>send('chat_continue')} title={state.pending_question?'请先完成当前测评，继续不代表测评通过':'确认当前节点已理解，进入下一节点'}>我明白了，继续 →</button></div><label>交给谁 <select aria-label="对话对象" value={recipient} onChange={e=>setRecipient(e.target.value)}><option value="auto">自动安排{state.pending_question?' · 下一条按测评回答处理':''}</option><option value="planner">教学安排 Agent · 调整或打断测评</option><option value="lecturer">授课 Agent · 提问或讲解</option><option value="assessment">测评 Agent · 出题或作答</option></select></label>{state.pending_question&&<small>请先作答。要调整学习目标或暂停，请切换到教学安排 Agent。</small>}</>}<textarea disabled={!!lesson&&state.working} ref={composer} aria-label="聊天消息" value={input} onChange={e=>setInput(e.target.value)} maxLength={4000} rows={3} placeholder={lesson?(state.pending_question?'写下你的解题思路和答案…':'哪一步没想通？可以直接追问老师…'):state.pending_question?"在这里输入你的答案…":"想学什么，或哪一步没听懂？"} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(input.trim())send('chat_message');}}}/><div><span>Enter 发送 · Shift + Enter 换行</span><button disabled={busy||!input.trim()||!!lesson&&state.working}>{busy?'提交中…':lesson&&state.working?'请稍候':state.working?'发送并替代上次请求':'发送'}</button></div></form>}<div ref={tail}/></div></div></PlainLanguageProvider>
  </>}
 </main>;
}
