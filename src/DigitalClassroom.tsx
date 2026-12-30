import {lazy,Suspense,useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowLeft,ArrowRight,BookOpen,Check,ChevronDown,Headphones,MessageCircle,Pause,Play,Plus,Send,Sparkles,Volume2,VolumeX} from 'lucide-react';
import DigitalAvatar,{defaultCharacter,type DigitalCharacter} from './DigitalAvatar';
import {DigitalNarrator,PLAYBACK_RATES,normalizePlaybackRate,type VoiceStatus} from './digitalNarrator';
import RichText from './RichText';
import PlannerCourseResult,{type CourseToolResult} from './PlannerCourseResult';
import {ensureLearningLibrary,connectLearningSession} from './learningLibraryAccess';
import TeacherStylePicker,{type TeacherStyle} from './TeacherStylePicker';
import {
 CHAT_SESSION_HISTORY_KEY, fetchClassroomSnapshot, readSessionHistory, requestClassroom,
 sendClassroomEvent, useClassroomPolling, useClassroomSession, writeSessionHistory,
 type CreatedSession, type Credential,
} from './classroomSession';
import type {DrawingSpec} from './TeachingDrawing';
import useObservationDraft from './useObservationDraft';
import StepBoard from './StepBoard';
import {lessonNext,originalLink,QuestionPin,type ExamLesson} from './ExamLesson';
import AssessmentBoard from './AssessmentBoard';
import SelectionExplainer from './SelectionExplainer';
import StepDebugPanel,{type StepDebugContent} from './StepDebugPanel';
import type {NarrationMessage} from './digitalNarrator';
import './digital-classroom.css';
const TeachingDrawing=lazy(()=>import('./TeachingDrawing'));

type Message={question_id?:string;course_result?:CourseToolResult;teacher_style?:TeacherStyle;id:string;agent:string;text:string;kind?:string;status?:string;to_agent?:string;visuals?:DrawingSpec[];visual_error?:string;topic_choices?:{id:string;title:string;description:string}[]};
type Snapshot={exam_lesson?:ExamLesson;retryable?:boolean;course?:{id:string;title:string;description:string}|null;teacher_style?:TeacherStyle;revision:number;working:boolean;completed:boolean;active_agent:string;messages:Message[];profile:{goal:string};plan:{id:string;goal:string;nodes:{id:string;title:string;status:string;delivered:boolean}[]}|null;pending_question:{id:string;question:string;objective?:string}|null};
type SpeechVoice={id:string;name:string;provider:string;model?:string;available:boolean};
const sessionKey='aiteacher.digital.sessions.v1',activeKey='aiteacher.digital.active.v1',speechRateKey='aiteacher.digital.speechRate.v1';
const names:Record<string,string>={planner:'教学安排',course_planner:'课程规划工具',lecturer:'老师讲解',assessment:'测评 Agent',student:'你',drawing:'教学绘图'};
function narratable(m:Message){return ['planner','lecturer','assessment'].includes(m.agent)&&m.status==='ai'&&m.kind!=='handoff';}

export default function DigitalClassroom(){
 const {credential,credentialRef,snapshot,selectCredential,acceptSnapshot}=useClassroomSession<Snapshot>();
 const [history,setHistory]=useState<Credential[]>([]);
 const [preferredStyle,setPreferredStyle]=useState< TeacherStyle|undefined>();
 const [input,setInput]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [voice,setVoice]=useState(true),[voiceStatus,setVoiceStatus]=useState<VoiceStatus>('idle'),[voiceError,setVoiceError]=useState(''),[speakingId,setSpeakingId]=useState('');
 const [speechVoices,setSpeechVoices]=useState<SpeechVoice[]>([]),[speechVoice,setSpeechVoice]=useState('');
 const speechVoiceRef=useRef('');
 const [speechRate,setSpeechRate]=useState(()=>{try{return normalizePlaybackRate(JSON.parse(localStorage.getItem(speechRateKey)||'1'));}catch{return 1;}});
 const speechRateRef=useRef(speechRate);
 const [showHandoffs,setShowHandoffs]=useState(false);
 const [transcript,setTranscript]=useState(false),[showComposer,setShowComposer]=useState(false);
 const boardScroll=useRef<HTMLDivElement>(null),originalDetails=useRef<HTMLDetailsElement>(null);
 const [whiteboardPanel,setWhiteboardPanel]=useState<'route'|'records'|'agents'|'original'|'matrix'|null>(null);
 const [debugMode,toggleDebug]=useState(()=>sessionStorage.getItem('classroom.debug')==='1');
 const [stepDebug,setStepDebug]=useState<StepDebugContent|null>(null);
 const whiteboardDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=whiteboardDialog.current;if(whiteboardPanel&&!dialog?.open)dialog?.showModal();else if(!whiteboardPanel&&dialog?.open)dialog.close();},[whiteboardPanel]);
 const [characters,setCharacters]=useState<DigitalCharacter[]>([defaultCharacter]),[characterId,setCharacterId]=useState('miku'),[characterError,setCharacterError]=useState('');
 const character=characters.find(c=>c.id===characterId&&c.available)||defaultCharacter;
 const restoredMessages=useRef(new Set<string>());
 const mouth=useRef(0),narrator=useRef<DigitalNarrator|null>(null),seen=useRef(new Set<string>()),locked=useRef(false),voiceEnabled=useRef(true),tail=useRef<HTMLDivElement>(null);
 const lesson=snapshot?.exam_lesson;
 const nextAction=lesson&&!lesson.issue&&lesson.stage!=='practice'?lessonNext(lesson.stage):undefined;
 const current=snapshot?.plan?.nodes.find(n=>n.status==='current');
 const visible=snapshot?.messages.filter(m=>m.kind!=='handoff'&&m.status!=='pending'&&m.status!=='cancelled')||[];
 const handoffs=snapshot?.messages.filter(m=>m.kind==='handoff')||[];
 const latestTeacher=[...visible].reverse().find(m=>m.agent!=='student'&&(m.status==='ai'||m.status==='failed'||m.status==='local'&&m.kind!=='receipt'));
 const original=lesson?visible.find(m=>m.kind==='original'):undefined;
 const savedSection=latestTeacher?.kind==='resource'||lesson&&['worked','method'].includes(latestTeacher?.kind||'');
 const reteaching=snapshot?.working&&snapshot.messages.some(m=>m.status==='pending'&&m.kind==='reteach');
 const boardSource=!reteaching&&!lesson?.issue&&!(lesson&&snapshot?.pending_question)&&latestTeacher?.agent==='lecturer'
   &&(latestTeacher.status==='ai'||(savedSection&&!snapshot?.working))?latestTeacher:undefined;
 const assessmentMessage=lesson&&snapshot?.pending_question
   ?visible.find(m=>m.question_id===snapshot.pending_question?.id)
   :latestTeacher?.agent==='assessment'&&snapshot?.pending_question?latestTeacher:undefined;
 const feedback=lesson&&assessmentMessage&&latestTeacher?.id!==assessmentMessage.id?latestTeacher?.text:undefined;
 const grade=lesson?.stage==='done'&&latestTeacher?.status==='local'&&latestTeacher.agent==='lecturer'
   ?[...visible].reverse().find(m=>m.agent==='assessment'&&m.status==='ai'):undefined;
 const matrixVisual=lesson&&!snapshot?.pending_question&&!lesson.issue?
  boardSource?.visuals?.find(v=>v.tool==='matrix_demo'):undefined;
 const activeAssessment=assessmentMessage?snapshot?.pending_question:null;
 const whiteboardActive=!!boardSource||!!activeAssessment;
 const done=snapshot?.plan?.nodes.filter(n=>n.status==='completed').length||0;
 const debugContent=boardSource?(stepDebug&&stepDebug.sessionId===credential?.session_id&&stepDebug.messageId===boardSource.id?stepDebug:null):latestTeacher&&credential?{sessionId:credential.session_id,messageId:latestTeacher.id,boardId:'',stepId:'',title:activeAssessment?'测评 Agent · 当前问题':'当前对话',kind:activeAssessment?'测评 Agent':'对话内容',narration:latestTeacher.text,board:activeAssessment?.question||''}:null;

 function voiceController(){
  if(!narrator.current)narrator.current=new DigitalNarrator(mouth,(status,message)=>{setVoiceStatus(status);if(message)setSpeakingId(message.id);else if(status==='idle')setSpeakingId('');},setVoiceError);
  if(speechVoiceRef.current)narrator.current.setVoice(speechVoiceRef.current);
  narrator.current.setPlaybackRate(speechRateRef.current);
  return narrator.current;
 }
 function stop(){narrator.current?.stop();}
 function apply(next:Snapshot,cred:Credential,restoring=false){
  if(!acceptSnapshot(next,cred))return;
  if(restoring)restoredMessages.current=new Set(next.messages.map(m=>m.id));
  for(const message of next.messages){
   if(!narratable(message)||seen.current.has(message.id))continue;
   seen.current.add(message.id);
   if(!restoring&&voiceEnabled.current&&(message.agent!=='lecturer'||!!next.exam_lesson&&!!next.pending_question))voiceController().enqueue(cred,message);
  }
 }

 function selectLesson(cred:Credential|null){
  selectCredential(cred);
  seen.current=new Set();
  restoredMessages.current=new Set();
 }

 function save(items:Credential[]){
  try{
   writeSessionHistory(sessionKey,items);
   setHistory(items);
  }catch{
   setError('浏览器无法保存恢复入口，请保持本页打开。');
  }
 }

 async function restore(cred:Credential){
  stop();
  selectLesson(cred);
  setStepDebug(null);
  setInput('');
  setTranscript(false);
  setShowComposer(false);
  setWhiteboardPanel(null);
  setError('');
  setVoiceError('');
  setLoading(true);
  window.history.replaceState(null,'',`/digital-classroom?session=${encodeURIComponent(cred.session_id)}`);
  try{
   const next=await fetchClassroomSnapshot<Snapshot>(cred);
   if(credentialRef.current!==cred)return;
   apply(next,cred,true);
   try{
    save([next.exam_lesson?{...cred,title:next.profile.goal}:cred,...readSessionHistory(sessionKey).filter(item=>item.session_id!==cred.session_id)]);
    localStorage.setItem(activeKey,cred.session_id);
   }catch{/* The explicit URL still identifies the current lesson. */}
   await connectLearningSession(cred);
  }catch(e){
   if(credentialRef.current===cred)setError((e as Error).message);
  }finally{
   if(credentialRef.current===cred)setLoading(false);
  }
 }
 useEffect(()=>{
  let alive=true;
  void (async()=>{
   let items:Credential[]=[];
   try{items=readSessionHistory(sessionKey);}catch{/* A damaged history must not override an explicit lesson URL. */}
   setHistory(items);
   const route=new URLSearchParams(window.location.search),cid=route.get('course'),sectionId=route.get('section'),sid=route.get('session');
   try{
    if(cid&&sectionId){const access=await ensureLearningLibrary();if(!alive)return;const result=await requestClassroom<{session_id:string}>(`/api/courses/${encodeURIComponent(cid)}/sections/${encodeURIComponent(sectionId)}/open`,access,{});
     if(alive)await restore({session_id:result.session_id,token:access.token,title:'课程小课'});return;}
    if(sid){let cred=items.find(c=>c.session_id===sid);
     if(!cred){try{cred=readSessionHistory(CHAT_SESSION_HISTORY_KEY).find(c=>c.session_id===sid);}catch{/* Owned course lessons can use the shared learning-space credential. */}}
     if(!cred){const access=await ensureLearningLibrary();cred={session_id:sid,token:access.token,title:'课程小课'};}
     if(alive)await restore(cred);return;}
    const saved=localStorage.getItem(activeKey),prior=items.find(c=>c.session_id===saved);if(prior){if(alive)await restore(prior);return;}
    if(alive)setLoading(false);
   }catch(e){if(alive){setError((e as Error).message);setLoading(false);}}
  })();
  return()=>{alive=false;};
 },[]);
 useEffect(()=>()=>{narrator.current?.dispose();narrator.current=null;},[]);
 useEffect(()=>{
  let alive=true;
  fetch('/api/digital-human/characters').then(async response=>{if(!response.ok)throw new Error();return response.json();}).then(data=>{
   if(!alive)return;const options=[...data.characters as DigitalCharacter[],defaultCharacter];setCharacters(options);
   let saved='';try{saved=localStorage.getItem('aiteacher.digital.character.v1')||'';}catch{/* Optional preference. */}
   setCharacterId(options.some(c=>c.id===saved&&c.available)?saved:options.find(c=>c.id==='miku'&&c.available)?.id||options.find(c=>c.available)?.id||defaultCharacter.id);
  }).catch(()=>{if(alive)setCharacterError('已使用内置老师形象。');});
  return()=>{alive=false;};
 },[]);
 function chooseCharacter(id:string){setCharacterId(id);try{localStorage.setItem('aiteacher.digital.character.v1',id);}catch{/* The current selection still works. */}}
 useEffect(()=>{
  let alive=true;
  fetch('/api/digital-human/voices').then(async response=>{if(!response.ok)throw new Error();return response.json();}).then(data=>{
   if(!alive)return;
   const options=data.voices as SpeechVoice[];setSpeechVoices(options);
   let saved='';try{saved=localStorage.getItem('aiteacher.digital.voice.v1')||'';}catch{/* Optional preference. */}
   const id=options.find(v=>v.id===saved&&v.available)?.id||options.find(v=>v.id===data.default_voice&&v.available)?.id||options.find(v=>v.available)?.id||'';
   if(id){speechVoiceRef.current=id;setSpeechVoice(id);narrator.current?.setVoice(id);}
  }).catch(()=>{if(alive)setVoiceError('音色列表加载失败，请刷新重试。');});
  return()=>{alive=false;};
 },[]);
 function chooseSpeechRate(value:number){
  const rate=normalizePlaybackRate(value);speechRateRef.current=rate;setSpeechRate(rate);narrator.current?.setPlaybackRate(rate);
  try{localStorage.setItem(speechRateKey,JSON.stringify(rate));}catch{/* The current playback speed still works. */}
 }
 function chooseSpeechVoice(id:string){
  if(!speechVoices.some(v=>v.id===id&&v.available))return;
  speechVoiceRef.current=id;setSpeechVoice(id);setVoiceError('');narrator.current?.setVoice(id);
  try{localStorage.setItem('aiteacher.digital.voice.v1',id);}catch{/* The current voice still works. */}
 }
 useClassroomPolling<Snapshot>(credential,snapshot?.working,locked,apply,cred=>{
  if(credentialRef.current===cred)setError('正在重新连接课堂，已保存的内容不会丢失。');
 });
 useEffect(()=>{if(!boardSource)tail.current?.scrollIntoView({behavior:'smooth',block:'end'});},[snapshot?.messages.length]);
 useEffect(()=>{if(boardSource&&boardScroll.current)boardScroll.current.scrollTop=0;setTranscript(false);setShowComposer(false);setWhiteboardPanel(null);},[boardSource?.id]);
 const {composer,insertObservation}=useObservationDraft(input,setInput,()=>{
  if(whiteboardDialog.current?.open)whiteboardDialog.current.close();
  setShowComposer(true);
 });
 const onDraft=lesson?.issue||snapshot?.completed||snapshot?.pending_question||busy?undefined:insertObservation;
 function fresh(){stop();selectLesson(null);setStepDebug(null);setInput('');setTranscript(false);setShowComposer(false);setWhiteboardPanel(null);setError('');setVoiceError('');setLoading(false);window.history.replaceState(null,'','/digital-classroom');try{localStorage.removeItem(activeKey);}catch{/* Optional navigation. */}}
 function chooseTeacher(id:string){if(snapshot){void send('chat_teacher_style',id);return;}setPreferredStyle({id,name:'',description:'',version:1,prompt_hash:''});}
 async function send(type:string,text?:string,recipient='auto'){
  if(locked.current||loading)return;locked.current=true;setBusy(true);setError('');setVoiceError('');stop();if(voiceEnabled.current)voiceController().unlock();
  try{
   let cred=credentialRef.current,state=snapshot;
   if(!cred){
    const library=await ensureLearningLibrary();
    const result=await requestClassroom<CreatedSession<Snapshot>>('/api/sessions',library,{mode:'chat',title:(text||input).slice(0,100)||'数字人小课',teacher_style:preferredStyle?.id||'framework'});
    cred={session_id:result.session_id,token:result.token,title:(text||input).slice(0,32)||'数字人小课'};selectLesson(cred);state=result.snapshot;apply(state,cred,true);save([cred,...history]);
   }
   if(!state)throw new Error('请先重新读取课堂，或开始新课。');
   try{localStorage.setItem(activeKey,cred.session_id);}catch{/* Existing session remains usable. */}
   const payload=type==='chat_message'?{text:text??input,recipient}:type==='chat_choose_topic'?{choice_id:text}:type==='chat_teacher_style'?{style_id:text}:{};
   const next=await sendClassroomEvent<Snapshot>(cred,state.revision,type,payload);
   apply(next,cred);
   if(type==='chat_message')setInput('');
  }catch(e){
   setError((e as Error).message);
   const cred=credentialRef.current;
   if(cred&&(e as {status?:number}).status===409){
    try{apply(await fetchClassroomSnapshot<Snapshot>(cred),cred);}catch{/* Keep the original conflict message. */}
   }
  }
  finally{locked.current=false;setBusy(false);}
 }
 function submit(event:FormEvent){event.preventDefault();if(input.trim())void send('chat_message');}
 function replay(message?:Message){const m=message||[...visible].reverse().find(narratable);if(!m||!credential)return;stop();setVoiceError('');voiceController().unlock();voiceController().enqueue(credential,m);}
 function pauseOrResume(){if(voiceStatus==='paused'){voiceController().unlock();voiceController().resume();}else if(voiceStatus==='speaking')voiceController().pause();else stop();}
 function toggleVoice(){const enabled=!voice;setVoice(enabled);voiceEnabled.current=enabled;setVoiceError('');if(!enabled)stop();else voiceController().unlock();}
 function renderMessage(m:Message){return <article key={m.id} className={`digital-message ${m.agent} ${speakingId===m.id?'is-narrating':''} ${m.status==='failed'?'failed':''}`} data-message-id={m.id}><div className="digital-message-label"><span>{names[m.agent]||m.agent}</span>{m.teacher_style&&m.kind!=='handoff'&&<span className="teacher-style-badge">{m.teacher_style.name} · v{m.teacher_style.version}</span>}{narratable(m)&&<button aria-label={`重听${names[m.agent]||'老师'}内容`} onClick={()=>replay(m)}><Volume2 size={13}/>{speakingId===m.id?'讲解中':'重听'}</button>}</div><div className="digital-message-body"><RichText text={m.text}/></div>{m.course_result&&<PlannerCourseResult result={m.course_result} digital/>}{m.visual_error&&<p>{m.visual_error}</p>}{m.visuals?.map(v=><Suspense key={v.id} fallback={<p>正在准备教学图…</p>}><TeachingDrawing spec={v} onDraft={onDraft}/></Suspense>)}{m.topic_choices&&<div className="digital-topic-choices">{m.topic_choices.map(choice=><button key={choice.id} disabled={busy||snapshot?.working||snapshot?.completed||!!snapshot?.plan} onClick={()=>void send('chat_choose_topic',choice.id)}><strong>{choice.title}</strong><small>{choice.description}</small></button>)}</div>}</article>;}
 async function refreshAssessment(){const cred=credentialRef.current;if(!cred)return;apply(await fetchClassroomSnapshot<Snapshot>(cred),cred);}
 function speakBoard(message:NarrationMessage){if(!credentialRef.current)return;stop();setVoiceError('');voiceController().unlock();voiceController().enqueue(credentialRef.current,message);}
 function openOriginal(){if(boardSource){setWhiteboardPanel('records');return;}setTranscript(true);setTimeout(()=>originalDetails.current?.scrollIntoView({behavior:'smooth',block:'start'}),0);}
 const teaching=voiceStatus==='speaking',speaking=voiceStatus==='speaking'||voiceStatus==='loading'||voiceStatus==='paused';
 return <main className={`digital-classroom${whiteboardActive?' has-step-board':''}`}>
  <SelectionExplainer credential={credential} mode="digital" contextKey={`${boardSource?.id||latestTeacher?.id||''}:${whiteboardPanel||''}`} onExplain={stop}/>
  <header className="digital-header"><a href={(lesson||snapshot?.messages.some(m=>m.kind==='resource'))&&credential?'/?lesson='+encodeURIComponent(credential.session_id):snapshot?.course?`/?course=${encodeURIComponent(snapshot.course.id)}`:'/'} className="digital-back"><ArrowLeft size={17}/>{snapshot?.course?'课程目录':'文字课堂'}</a><div className="digital-brand"><span><Sparkles size={20}/></span><div><strong>{lesson?'数字人讲题小课':'数字人课堂'}</strong><small>{lesson?'原题精讲 · 方法归纳 · 变式练习':'有板书，也有陪你讲明白的老师'}</small></div></div><div className="digital-header-actions">{lesson?<a className="exam-bank-return" href={originalLink(lesson)}>返回题库</a>:<button aria-pressed={debugMode} onClick={()=>{sessionStorage.setItem('classroom.debug',debugMode?'0':'1');toggleDebug(!debugMode)}}>{debugMode?'关闭调试':'步骤调试'}</button>}{history.length>0&&<label className="digital-history"><BookOpen size={15}/><select aria-label="恢复数字人课程" value={credential?.session_id||''} disabled={busy||loading} onChange={e=>{const cred=history.find(c=>c.session_id===e.target.value);if(cred)void restore(cred);}}><option value="" disabled>之前的小课</option>{history.map(c=><option key={c.session_id} value={c.session_id}>{c.title}</option>)}</select><ChevronDown size={13}/></label>}<button disabled={busy||loading} onClick={fresh}><Plus size={16}/>新课</button></div></header>
  <div className={'digital-layout'+(lesson||debugMode?' has-step-debug':'')}>
   <aside className="digital-teacher-panel" aria-label="数字人老师"><div className="digital-room-tag"><span/> 一对一 · 专属教室</div><DigitalAvatar mouth={mouth} speaking={teaching} character={character}/><TeacherStylePicker value={snapshot?.teacher_style||preferredStyle} disabled={busy||loading||!!snapshot?.working||!!snapshot?.completed} onChange={chooseTeacher}/><section className="digital-character-picker" aria-label="角色形象选择"><label htmlFor="digital-character">老师形象<select id="digital-character" aria-label="老师形象" value={character.id} onChange={e=>chooseCharacter(e.target.value)}>{characters.length?characters.map(c=><option key={c.id} value={c.id} disabled={!c.available}>{c.name} · {c.mode==='portrait'?'静态形象':'动态形象'}{!c.available?'（未安装）':''}</option>):<option value="mao">Mao</option>}</select></label><small>{character.note||'可动形象 · 语音驱动口型'}</small><small>形象与朗读音色分别选择</small><details><summary>素材来源与使用说明</summary><p>{character.credit}</p>{character.mode!=='builtin'&&<><p>{character.id==='miku'?'仅作本地技术体验，商业使用需另行确认角色授权。':'This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.'}</p><a href={character.source_url} target="_blank" rel="noopener noreferrer">官方素材说明 ↗</a></>}</details>{characterError&&<small role="alert">{characterError}</small>}</section><div className="digital-voice-panel"><div><Headphones size={18}/><span>{voiceStatus==='loading'?'正在准备声音…':teaching?'老师正在讲解':voiceStatus==='paused'?'语音与文字已暂停':voice?'语音讲解已开启':'已切换为安静学习'}</span><button onClick={toggleVoice} aria-label={voice?'关闭自动语音':'开启自动语音'} aria-pressed={voice}>{voice?<Volume2 size={18}/>:<VolumeX size={18}/>}</button></div><label className="digital-speech-picker" htmlFor="digital-speech-voice">朗读音色<select id="digital-speech-voice" value={speechVoice} onChange={e=>chooseSpeechVoice(e.target.value)} disabled={!speechVoices.length}>{!speechVoices.length&&<option value="">正在加载音色…</option>}{speechVoices.map(v=><option key={v.id} value={v.id} disabled={!v.available}>{v.name} · {v.provider==='doubao'?(v.model==='doubao-seed-tts-2.0'?'豆包 2.0':'豆包 3.0'):'原朗读'}{!v.available?'（未配置）':''}</option>)}</select></label><small className="digital-speech-help">切换后点击重听，可用同一段内容比较声音。</small><label className="digital-speech-picker" htmlFor="digital-speech-rate">朗读语速<select id="digital-speech-rate" value={speechRate} onChange={e=>chooseSpeechRate(Number(e.target.value))}>{PLAYBACK_RATES.map(rate=><option key={rate} value={rate}>{rate}×{rate===1?' · 正常':rate<1?' · 慢速':' · 快速'}</option>)}</select></label><small className="digital-speech-help">播放中即时生效，下次打开会记住。</small><div className="digital-voice-actions"><button disabled={!speaking} onClick={pauseOrResume}>{voiceStatus==='paused'?<Play size={14}/>:<Pause size={14}/>} {voiceStatus==='paused'?'继续讲解':voiceStatus==='loading'?'停止准备':'暂停讲解'}</button>{!whiteboardActive&&<button disabled={!visible.some(narratable)} onClick={()=>replay()}><Play size={14}/>重听刚才</button>}</div><p>随时发消息打断老师。听完以后，由你决定是否继续。</p></div>{voiceError&&<div className="digital-voice-error" role="alert">{voiceError}{!whiteboardActive&&<button onClick={()=>replay()}>重试播放</button>}{boardSource&&<span>请在板书右上角点击“重听这步”。</span>}</div>}</aside>
   <section className="digital-board-panel" aria-label="课堂板书">
    <div className="digital-board-heading"><div><span className="digital-eyebrow">TODAY'S LESSON</span><h1>{snapshot?.profile.goal||'今天，想弄懂什么？'}</h1></div><span className={`digital-state ${snapshot?.working?'working':''}`}>{snapshot?.working?'老师正在准备':snapshot?.completed?'本课已保存':lesson?.issue?'请核对原题':lesson?.stage==='done'?'变式已完成':lesson?current?.title:current?'正在学习':'等你开口'}</span></div>
    {original&&lesson&&<QuestionPin key={original.id} lesson={lesson} source={original} place="board"/>}
    {snapshot?.plan&&!lesson&&!whiteboardActive&&<details className="digital-route"><summary><span><BookOpen size={16}/>本课路线</span><small>{done} / {snapshot.plan.nodes.length} 已确认理解</small></summary><ol>{snapshot.plan.nodes.map((node,i)=><li key={node.id} className={node.status} aria-current={node.status==='current'?'step':undefined}><span>{node.status==='completed'?<Check size={12}/>:i+1}</span><div><RichText text={node.title}/></div></li>)}</ol><p>由你的确认记录进度；听完讲解不代表已经掌握。</p></details>}
    {(whiteboardActive||lesson)&&<nav className="digital-whiteboard-tools" aria-label="课堂辅助入口">
     {original&&<button className="exam-view-original" onClick={()=>setWhiteboardPanel('original')}>查看原题</button>}
     {matrixVisual&&<button className="exam-view-original" onClick={()=>{stop();setWhiteboardPanel('matrix');}}>矩阵演示</button>}
     <button onClick={()=>setWhiteboardPanel('route')}><BookOpen size={14}/>本课路线 · {done} / {snapshot?.plan?.nodes.length||0}</button><div><button onClick={()=>setWhiteboardPanel('records')}>课堂记录</button><button onClick={()=>setWhiteboardPanel('agents')}>Agent 协作</button></div></nav>}
    {lesson&&snapshot?.retryable&&<div className="digital-error"><button disabled={busy} onClick={()=>void send('chat_retry')}>重试未完成的步骤</button></div>}
    {error&&<div className="digital-error" role="alert">{error}{credential&&!snapshot&&<button onClick={()=>void restore(credential)}>重新读取课堂</button>}</div>}
    <div className="digital-board-scroll" ref={boardScroll}>
     {loading?<p className="digital-empty" role="status">正在打开课堂…</p>:!snapshot?<div className="digital-welcome"><span className="digital-welcome-icon"><MessageCircle size={29}/></span><h2>先从一个小问题开始。</h2><p>告诉老师想学什么、哪里没听懂，<br/>我们先安排一节小课，再一步一步讲。</p><div>{['我是初二学生，想弄懂一次函数','我是初学者，想学分数的意义'].map(text=><button key={text} disabled={busy} onClick={()=>void send('chat_message',text)}>{text}<ArrowRight size={15}/></button>)}</div><small>不用填长表单，边学边了解你。</small></div>:<>
      {boardSource&&credential?<StepBoard finishLabel={nextAction?.label} onDraft={onDraft} key={`${credential.session_id}:${boardSource.id}`} credential={credential} source={boardSource} disabled={busy||snapshot.working||snapshot.completed} voiceEnabled={voice} autoPlay={!restoredMessages.current.has(boardSource.id)} onSpeak={speakBoard} onStop={stop} onAsk={text=>void send('chat_message',text,'planner')} onContinue={()=>void send(nextAction?.event||'chat_continue')} onOriginal={openOriginal} onRefresh={refreshAssessment} onDebug={setStepDebug}/>:activeAssessment&&assessmentMessage?<AssessmentBoard transfer={!!lesson} feedback={feedback} key={activeAssessment.id} question={activeAssessment} messageId={assessmentMessage.id} introduction={assessmentMessage.text} disabled={busy||snapshot.working||snapshot.completed} onAnswer={answer=>void send('chat_message',answer,'assessment')} onHelp={()=>lesson?void send('chat_example'):void send('chat_message','这道测评题我还不会，请先讲解必要知识，不要代答原题。','lecturer')} onReplay={()=>replay(assessmentMessage)}/>:latestTeacher?<>{grade&&renderMessage(grade)}{renderMessage(latestTeacher)}</>:null}
      {!whiteboardActive&&<details className="digital-transcript" ref={originalDetails} open={transcript} onToggle={e=>setTranscript(e.currentTarget.open)}><summary>查看完整对话与授课原文 · {visible.length} 条</summary>{transcript&&visible.map(renderMessage)}</details>}
      {snapshot.working&&!whiteboardActive&&<div className="digital-thinking" role="status"><span/><span/><span/> {reteaching?(snapshot.teacher_style?.name||'老师')+'正在重新讲解当前内容':(names[snapshot.active_agent]||'老师')+'正在准备内容'}{lesson?'…':'，你可以继续发消息。'}</div>}
      {handoffs.length>0&&!whiteboardActive&&<details className="digital-handoffs" open={showHandoffs} onToggle={e=>setShowHandoffs(e.currentTarget.open)}><summary>查看教学 Agent 配合 · {handoffs.length}</summary>{handoffs.map(m=><p key={m.id}><strong>{names[m.agent]||m.agent}{m.to_agent?` → ${names[m.to_agent]||m.to_agent}`:''}</strong><span>{m.text}</span></p>)}</details>}
      {!whiteboardActive&&<div ref={tail}/>}
     </>}
    </div>
    <div className={`digital-composer${whiteboardActive&&!showComposer?' compact':''}`}>{whiteboardActive&&!(lesson&&activeAssessment)&&<button className="digital-ask-toggle" aria-expanded={showComposer} onClick={()=>setShowComposer(v=>!v)}><MessageCircle size={14}/>{showComposer?'收起提问输入框':'有疑问？随时向老师提问'}</button>}{whiteboardActive&&<p className="digital-check-hint">本步作答请填板书里的答案框；下方用于随时向老师提问。</p>}<div className="digital-lesson-actions">{lesson?<>{nextAction&&!snapshot?.completed&&<>
      <button disabled={busy||snapshot?.working} onClick={()=>void send('chat_example')}><Sparkles size={14}/>换个例子讲</button>
      {!boardSource&&<button className="digital-next" disabled={busy||snapshot?.working} onClick={()=>void send(nextAction.event)}>{nextAction.label}</button>}
    </>}</>:<>{snapshot?.plan&&!snapshot.pending_question&&!snapshot.plan.nodes.some(n=>n.delivered)&&<button disabled={busy||snapshot.working||snapshot.completed} onClick={()=>void send('chat_message','按这个计划开始，从第一个节点讲起。')}><Play size={14}/>按计划开始</button>}<button disabled={!snapshot||busy||snapshot.working||snapshot.completed||!snapshot.plan} onClick={()=>void send('chat_example')}><Sparkles size={14}/>举个例子</button>{!whiteboardActive&&<button className="digital-next" disabled={!current||busy||snapshot?.working||snapshot?.completed||!!snapshot?.pending_question} onClick={()=>void send('chat_continue')}>我明白了，继续<ArrowRight size={15}/></button>}</>}</div>{!lesson&&snapshot?.pending_question&&<p className="digital-answer-hint">请在白板里作答；有疑问可以展开输入框告诉老师。</p>}{!(lesson&&(activeAssessment||lesson.issue))&&<form onSubmit={submit}><textarea ref={composer} aria-label="给数字人老师发消息" rows={2} maxLength={4000} value={input} disabled={loading||snapshot?.completed||!!lesson&&snapshot?.working} onChange={e=>setInput(e.target.value)} placeholder={snapshot?.completed?'这节课已保存，可以新建一节课继续。':snapshot?'哪里不懂就问，也可以回答老师的问题…':'想学什么？也可以告诉老师你是几年级。'} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(input.trim())void send('chat_message');}}}/><button type="submit" aria-label="发送给数字人老师" disabled={busy||loading||!input.trim()||snapshot?.completed||!!lesson&&snapshot?.working}><Send size={18}/></button></form>}<div className="digital-composer-footer"><span>{lesson?(snapshot?.working?'正在准备下一步…':lesson.issue?'请返回题库核对解析。':activeAssessment?'使用提示会标记为在帮助下作答。':'查看原题和听讲不计入测评。'):snapshot?.working?'发送消息会打断并替代当前生成':'Enter 发送 · Shift + Enter 换行'}</span>{snapshot&&!snapshot.completed&&<button disabled={busy} onClick={()=>void send('chat_end')}>结束并保存</button>}{snapshot?.completed&&<button onClick={fresh}>开始新课 →</button>}</div></div>
   </section>
   {lesson&&original?<aside className="exam-question-rail" aria-label="本节原题">
     <header><BookOpen size={17}/>原题 · 第 {lesson.number||'?'} 题</header>
     <div><RichText text={original.text}/></div>
     <small>{lesson.kind} · 题目版本 {lesson.revision}<br/>{lesson.approved?'已人工审核':lesson.checked?'结果已验算，讲解供参考':'解析尚未人工审核'}</small>
     <ol>{snapshot?.plan?.nodes.map((node,n)=><li key={node.id} aria-current={node.status==='current'?'step':undefined}>
       <span>{node.status==='completed'?'✓':n+1}</span>{node.title}</li>)}</ol>
     <p>听讲时可以点「没懂」补讲当前步骤。切换到文字课堂后可以继续本节课。</p>
   </aside>:debugMode&&<StepDebugPanel content={debugContent} originalLecture={boardSource} credential={credential} waiting={loading||!!boardSource&&!debugContent||!!snapshot?.working}/> }
  </div>
  <dialog ref={whiteboardDialog} className="digital-whiteboard-dialog" onClose={()=>setWhiteboardPanel(null)}><header><h2>{whiteboardPanel==='matrix'?'矩阵演示':whiteboardPanel==='original'?'原题 · 第 '+lesson?.number+' 题':whiteboardPanel==='route'?'本课学习路线':whiteboardPanel==='agents'?'教学 Agent 协作':'课堂记录与完整讲稿'}</h2><button aria-label="关闭课堂资料" onClick={()=>setWhiteboardPanel(null)}>×</button></header><div className="digital-whiteboard-dialog-body">
   {whiteboardPanel==='matrix'&&original&&lesson&&<QuestionPin lesson={lesson} source={original} place="experiment"/>}
   {whiteboardPanel==='matrix'&&matrixVisual&&<Suspense fallback={<p>正在准备矩阵演示…</p>}><TeachingDrawing onDraft={onDraft} spec={matrixVisual}/></Suspense>}
   {whiteboardPanel==='original'&&original&&lesson&&<>
    <div className="digital-message-body"><RichText text={original.text}/></div>
    <p>{lesson.kind} · 版本 {lesson.revision} · {lesson.approved?'已人工审核':lesson.checked?'结果已验算，讲解供参考':'解析尚未人工审核'}</p>
   </>}
   {whiteboardPanel==='records'&&visible.map(renderMessage)}
   {whiteboardPanel==='route'&&<ol className="whiteboard-route-list">{snapshot?.plan?.nodes.map((node,i)=><li key={node.id} className={node.status}><span>{node.status==='completed'?'✓':i+1}</span><RichText text={node.title}/></li>)}</ol>}
   {whiteboardPanel==='agents'&&(handoffs.length?handoffs.map(m=><article key={m.id}><strong>{names[m.agent]||m.agent}{m.to_agent?` → ${names[m.to_agent]||m.to_agent}`:''}</strong><p>{m.text}</p></article>):<p>本课暂时还没有交接记录。</p>)}
  </div></dialog>
 </main>;
}
