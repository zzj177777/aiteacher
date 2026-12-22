import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowUp,BookOpen,Check,ChevronDown,ChevronRight,CodeXml,ExternalLink,GraduationCap,LogOut,MessagesSquare,Mic,Pause,Play,ScanSearch,Settings,Sparkles,Square,UserRound,Volume2} from 'lucide-react';
import {capture,currentTab} from '../bridge';
import type {CoachAction,CoachClient} from './client';
import {tracks,type Track,type Overview,type Problem,type Round} from '../model';
import {Reply,useVoice} from '../voice';

const actions = {
  idea:{label:'先聊聊思路',icon:MessagesSquare,opening:'你打算怎么做？先说一个大概就行。我会帮你判断是否可行，再一起推到最优解。',placeholder:'我想先用…'},
  guide:{label:'教教我',icon:BookOpen,opening:'我们从一个小例子开始。哪一步没听懂，随时打断我。',placeholder:'说说你的理解或疑问…'},
  analyze:{label:'盯着我写代码',icon:CodeXml,opening:'你安心写。每 10 秒同步到本机，只有点「分析」才把最新代码交给 AI。',placeholder:'想重点看哪里？（选填）'},
  interview:{label:'模拟面试',icon:UserRound,opening:'假设本题已经通过。选一个方向，我会一次问一道题，听完你的回答再追问。',placeholder:'回答面试官的问题…'},
  concept:{label:'讲讲原理',icon:GraduationCap,opening:'想把哪个概念弄明白？我会用小例子带你走一遍底层过程，再总结成面试时能讲清楚的回答。',placeholder:'想了解哪个知识点？'}
};
const topics = [
  ['HashMap 底层','HashMap 如何存取键值对？请用一个哈希冲突的例子讲清底层过程和扩容。'],
  ['装箱与拆箱','Java 的装箱和拆箱是什么？请从 int 存入 HashMap<Integer, Integer> 再取出的过程讲起，解释空值和比较时的陷阱。']
];
const followups = [
  ['再深入一层','沿着刚才的例子再深入一层，讲讲最关键的底层机制和设计取舍。'],
  ['换个例子','请换一个更直观的小例子，逐步推演这个原理。'],
  ['考考我','出一道小题考考我是否真正理解了刚才的原理，先别给答案。']
];
type Action=CoachAction;
type Tab={id:number;slug:string};
type DraftKey=Action|Track;
const trackKeys=Object.keys(tracks) as Track[];
const descriptions:Record<Track,string>={
  algorithm:'证明思路、分析复杂度，挑战边界和变式。',
  java:'结合本题用到的 Java 技术，深挖底层机制。',
  mixed:'从算法切到 Java 原理，再回到解题取舍。'
};

type Menu = 'modes'|'tracks';
const modeHints:Record<Action,string>={
  idea:'讨论解法',guide:'逐步推导',analyze:'按需分析',interview:'算法与八股',concept:'深入知识点'
};

export default function Assistant({client,info,options}:{client:CoachClient;info:Pick<Overview,'problems'|'configured'>;options:()=>void}){
  const [tab,setTab]=useState<Tab>(),[problem,setProblem]=useState<Problem>();
  useEffect(()=>{
    let live=true;
    const poll=async()=>{
      const current=await currentTab().catch(()=>undefined);
      if(!live)return;
      setTab(old=>old?.id===current?.id&&old?.slug===current?.slug?old:current);
      const found=info.problems.find(p=>p.slug===current?.slug);
      if(found)setProblem(previous=>previous??found);
    };
    void poll();
    const timer=setInterval(poll,1500);
    return ()=>{live=false;clearInterval(timer);};
  },[info]);
  const next=info.problems.find(p=>p.slug===tab?.slug);
  if(!problem)return <>
    <header className="jc-line jc-brand"><b><CodeXml/>Java 陪练</b><button onClick={options}>{client.workspace?'断开连接':'设置'}</button></header>
    <section className="jc-box jc-wait">
    <h2><CodeXml/>打开一道 Hot 100 练习题</h2>
    <p>{tab?'当前题不在 Hot 100 中。':'进入力扣中国站的题目页，侧栏会自动识别。'}选择 Java 后即可同步代码。</p>
    <a href="https://leetcode.cn/studyplan/top-100-liked/" target="_blank" rel="noreferrer" className="jc-primary">前往力扣题单 <ExternalLink/></a>
  </section></>;
  return <>
    {next&&next.slug!==problem.slug&&<button className="jc-outline jc-switch" onClick={()=>setProblem(next)}>切换到 {next.number}. {next.title}</button>}
    <Session options={options} key={problem.slug} client={client} problem={problem} configured={info.configured} tabId={tab?.slug===problem.slug?tab.id:undefined}/>
  </>;
}

function Session({client,problem,configured,tabId,options}:{options:()=>void;client:CoachClient;problem:Problem;configured:boolean;tabId?:number}){
  const [mode,setMode]=useState<Action>('idea'),[round,setRound]=useState<Round>();
  const [track,setTrack]=useState<Track>();
  const [text,setText]=useState(''),[busy,setBusy]=useState(false),[ready,setReady]=useState(false);
  const [error,setError]=useState(''),[syncError,setSyncError]=useState('');
  const [bound,setBound]=useState<number>(),[stamp,setStamp]=useState('');
  const current=useRef<Round | undefined>(undefined),queue=useRef(Promise.resolve()),active=useRef(true);
  const started=useRef(Date.now()),base=useRef(0),sequence=useRef(0);
  const thread=useRef<HTMLDivElement>(null),input=useRef<HTMLTextAreaElement>(null);
  const drafts=useRef<Partial<Record<DraftKey,string>>>({});
  const {listening,playing,record,speak,stopAudio}=useVoice(setText,setError,client.speech&&round?i=>client.speech!(round.id,i):undefined);
  const messages=(round?.messages??[]).map((m,i)=>({...m,i}));
  const interview=messages.filter(m=>m.kind==='interview'&&(m.track??'mixed')===track);
  const history=mode==='interview'?interview:messages.filter(m=>m.kind===mode);
  const picking=mode==='interview'&&!track;
  const draftKey=(action:Action):DraftKey=>action==='interview'&&track?track:action;
  const watching=bound!==undefined;
  const disabled=!ready||busy||listening;
  const selected=actions[mode];
  const [menu,setMenu]=useState<Menu|null>(null);
  const toolbar=useRef<HTMLDivElement>(null);
  const modeButton=useRef<HTMLButtonElement>(null),trackButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!menu)return;
    const outside=(e:Event)=>{if(!toolbar.current?.contains(e.target as Node))setMenu(null);};
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=='Escape')return;
      setMenu(null);
      (menu==='modes'?modeButton:trackButton).current?.focus();
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
      document.removeEventListener('keydown',escape);
    };
  },[menu]);
  useLayoutEffect(()=>{
    const field=input.current;
    if(!field)return;
    field.style.height='auto';
    field.style.height=field.scrollHeight+'px';
  },[text,mode,track,listening]);


  useEffect(()=>{
    active.current=true;
    async function restore(){
      const saved=await client.resume(problem);
      if(saved){
        if(!active.current)return;
        current.current=saved;base.current=saved.seconds;
        setRound(saved);
        const latest=saved.messages.filter(m=>m.kind==='interview').at(-1);
        if(latest)setTrack(latest.track??'mixed');
      }
      setReady(true);
    }
    restore().catch(e=>setError(e.message));
    return ()=>{active.current=false;sequence.current++;};
  },[problem,client]);
  useEffect(()=>{
    const box=thread.current;
    if(!box)return;
    const latest=box.querySelector<HTMLElement>('.ja-turn:last-of-type');
    if(!latest||busy){box.scrollTop=busy?box.scrollHeight:0;return;}
    // A long quoted question must not push the beginning of the reply out of view.
    const answer=latest.querySelector<HTMLElement>('.ja-speaker');
    box.scrollTop=(answer&&answer.offsetTop-latest.offsetTop>box.clientHeight/3?answer:latest).offsetTop;
  },[history.length,mode,track,busy]);

  // Serialize saves and turns against the same revision. Captures continue while AI is replying.
  function submit(action:Action|'save',message='',code?:string,interviewTrack?:Track){
    const request=queue.current.then(async()=>{
      if(!active.current)return;
      if(!current.current){
        current.current=await client.start(problem);
        setRound(current.current);
      }
      const r=current.current;
      if(action==='save'&&r.code===code)return;
      const seconds=Math.min(86400,base.current+Math.floor((Date.now()-started.current)/1000));
      const updated=await client.submit(r,{revision:r.revision,action,seconds,text:message,code,track:interviewTrack});
      current.current=updated;setRound(updated);
    });
    queue.current=request.catch(()=>{});
    return request;
  }
  function pause(reason=''){
    sequence.current++;setBound(undefined);setSyncError(reason);
  }
  async function read(id:number){
    const ticket=++sequence.current;
    const data=await capture(problem.slug,id);
    if(ticket!==sequence.current||!active.current)return;
    if(!data.available)throw Error(data.status);
    setStamp(new Date().toLocaleTimeString('zh-CN',{hour12:false}));
    setSyncError('');
    return data.code;
  }
  useEffect(()=>{
    if(bound===undefined)return;
    if(bound!==tabId){pause('练习页已切换，同步已暂停。');return;}
    let live=true;
    const sync=async()=>{
      try{
        const code=await read(bound);
        if(live&&code!==undefined)await submit('save','',code);
      }catch(e){if(live)pause((e as Error).message);}
    };
    void sync();
    const timer=setInterval(sync,10000);
    return ()=>{live=false;clearInterval(timer);};
  },[bound,tabId]);

  async function ask(action:Action,message='',clearDraft=true,selectedTrack=track){
    if(disabled||!configured)return;
    stopAudio();setBusy(true);setError('');
    try{
      let code:string|undefined;
      if(action==='analyze'){
        if(!bound||tabId!==bound)throw Error('请先在当前 Java 题页开启同步。');
        // Read again on demand, never send the previous snapshot after switching tabs.
        try{code=await read(bound);}catch(e){pause((e as Error).message);return;}
        if(code===undefined)return;
        if(!code.trim())throw Error('编辑器还是空的，写几行 Java 再分析。');
        await submit('save','',code);
      }
      await submit(action,message.trim(),code,action==='interview'?selectedTrack:undefined);
      if(message&&clearDraft)setText('');
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  function watch(){
    if(tabId===undefined){setSyncError('请先回到这道题的力扣练习页。');return;}
    setSyncError('');setBound(tabId);
  }
  function choose(action:Action){
    setMenu(null);
    stopAudio();setError('');
    drafts.current[draftKey(mode)]=text;setText(drafts.current[draftKey(action)]??'');setMode(action);
    const previous=round?.messages.some(m=>m.kind===action);
    if(action==='idea'||action==='concept')input.current?.focus();
    if(action==='analyze'&&!watching)watch();
    if(action==='guide'&&(!previous||mode===action))void ask(action);
  }
  function selectTrack(next:Track){
    setMenu(null);
    stopAudio();setError('');
    drafts.current[draftKey('interview')]=text;
    setText(drafts.current[next]??'');setTrack(next);
    if(!messages.some(m=>m.kind==='interview'&&(m.track??'mixed')===next)){
      void ask('interview','',false,next);
    }
  }
  function explainInterview(){
    // Carry just the last two interviewer prompts so a follow-up like “为什么？” has context.
    const last=interview.at(-1),previous=interview.at(-2);
    if(!last)return;
    const context=previous?'上一问：'+previous.reply.slice(-600)+'\n':'';
    const message=context+'请讲透这一问背后的原理：'+last.reply.slice(-1800);
    if(mode!=='concept')choose('concept');
    void ask('concept',message,false);
  }
  const canSend=!disabled&&configured&&!picking&&(mode==='analyze'?watching&&bound===tabId:!!text.trim());
  return <div className="ja">
    <header className="jc-line ja-title">
      <h2><CodeXml aria-label="Java 陪练"/><span title={problem.title}>{problem.number}. {problem.title}</span></h2>
      {client.workspace?<a target="_blank" rel="noreferrer" href={client.workspace+(round?'?round='+round.id:'')}>工作区 <ExternalLink/></a>:
        <button className="ja-settings" onClick={options}><Settings/>设置</button>}
    </header>
    <div className="ja-toolbar">
      <div ref={toolbar} className="ja-tools">
        <button ref={modeButton} className="ja-toggle" aria-label="切换陪练模式" title="切换陪练模式"
          aria-expanded={menu==='modes'} aria-controls="ja-modes" onClick={()=>setMenu(menu==='modes'?null:'modes')}>
          <selected.icon/>{selected.label}<ChevronDown/>
        </button>
        {mode==='interview'&&track&&<button ref={trackButton} className="ja-toggle ja-track" aria-label="切换面试方向"
          aria-expanded={menu==='tracks'} aria-controls="ja-tracks" onClick={()=>setMenu(menu==='tracks'?null:'tracks')}>
          {tracks[track]}<ChevronDown/>
        </button>}
        {menu==='modes'&&<div className="ja-menu" id="ja-modes" role="group" aria-label="陪练模式">
          {(Object.keys(actions) as Action[]).map(k=>{
            const Icon=actions[k].icon;
            return <button key={k} aria-label={actions[k].label} aria-pressed={mode===k} disabled={disabled} onClick={()=>choose(k)}>
              <Icon/>{actions[k].label}<small>{mode===k?<Check/>:modeHints[k]}</small>
            </button>;
          })}
          {client.workspace&&<button className="ja-unlink" onClick={options}><LogOut/>断开连接</button>}
        </div>}
        {menu==='tracks'&&<div className="ja-menu" id="ja-tracks" role="group" aria-label="面试方向">
          {trackKeys.map(k=><button key={k} aria-pressed={track===k} disabled={disabled||!configured} onClick={()=>selectTrack(k)}>
            {tracks[k]}{track===k&&<small><Check/></small>}
          </button>)}
        </div>}
      </div>
      {watching?<button className="ja-sync on" aria-label="暂停同步" title={'每 10 秒同步到本机 · '+(stamp||'正在连接')} onClick={()=>pause()}>
        <i/>同步中<Pause/>
      </button>:(stamp||mode==='analyze'||syncError)?<button className="ja-sync" aria-label="恢复同步" title="恢复同步" disabled={!ready||!tabId} onClick={watch}>
        <i/>已暂停<Play/>
      </button>:null}
    </div>
    {syncError&&<small className="ja-error">{syncError}</small>}
    {!configured&&<small>模型未配置，仍可同步代码。</small>}
    <section className="ja-chat">
      <div className="jc-thread" ref={thread} aria-live="polite">
        {!history.length&&!busy&&<><div className="ja-speaker"><Sparkles/>AI 陪练</div><div className="jc-reply">{selected.opening}</div></>}
        {picking&&<div className="ja-choices">{trackKeys.map(k=>
          <button key={k} aria-label={tracks[k]} disabled={disabled||!configured} onClick={()=>selectTrack(k)}>
            <span>{tracks[k]}<small>{descriptions[k]}</small></span><ChevronRight/>
          </button>)}</div>}
        {mode==='interview'&&track&&!history.length&&!busy&&<button className="ja-more" disabled={disabled||!configured} onClick={()=>ask('interview')}>开始{tracks[track]}</button>}
        {mode==='concept'&&!history.length&&<div className="ja-topics">
          {interview.length>0&&<button disabled={disabled||!configured} onClick={explainInterview}>讲解刚才的面试问题</button>}
          {topics.map(([label,prompt])=><button key={label} disabled={disabled||!configured} onClick={()=>ask('concept',prompt,false)}>{label}</button>)}
        </div>}
        {history.map(m=><div key={m.i} className="ja-turn">
          {m.text&&<div className="jc-mine">{m.text}</div>}
          <div className="ja-speaker">
            <Sparkles/>
            {mode==='interview'?<div className="ja-focus">
              <b>{m.focus?tracks[m.focus]:'模拟面试'}</b>
              {!!m.technologies?.length&&<span title={m.technologies.join(' · ')}>{m.technologies.slice(0,3).join(' · ')}</span>}
            </div>:'AI 陪练'}
            <button disabled={listening} className="jc-voice" aria-label={playing===m.i?'停止朗读':'朗读开头'} title={playing===m.i?'停止朗读':'朗读开头'} onClick={()=>speak(m.i,m.reply)}>
              {playing===m.i?<Square/>:<Volume2/>}
            </button>
          </div>
          <Reply value={m.reply}/>
        </div>)}
        {busy&&<small role="status">{mode==='analyze'?'正在分析本次代码…':mode==='concept'?'正在整理原理和例子…':'正在思考…'}</small>}
      </div>
      {error&&<div role="alert">{error} <button onClick={()=>location.reload()}>重新连接</button></div>}
      {history.length>0&&mode==='guide'&&<button className="ja-more" disabled={disabled||!configured} onClick={()=>ask(mode)}>继续讲解</button>}
      {mode==='interview'&&history.length>0&&<div className="ja-topics">
        <button disabled={disabled||!configured} onClick={explainInterview}><GraduationCap/>讲解这一问</button>
        <button disabled={disabled||!configured} onClick={()=>ask(mode)}>下一问</button>
      </div>}
      {mode==='concept'&&history.length>0&&<div className="ja-topics">
        {followups.map(([label,prompt])=><button key={label} disabled={disabled||!configured} onClick={()=>ask('concept',prompt,false)}>{label}</button>)}
      </div>}
      {!picking&&<div className="jc-compose">
        <textarea ref={input} aria-label={mode==='idea'?'我的思路':selected.label} rows={1} maxLength={2500} value={text} disabled={busy}
          placeholder={listening?'正在听，请讲…':selected.placeholder} onChange={e=>setText(e.target.value)}
          onKeyDown={e=>{if(!e.nativeEvent.isComposing&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'&&canSend&&mode!=='analyze')void ask(mode,text);}}/>
        <button className="ja-mic" disabled={!ready||busy} onClick={record} aria-label={listening?'结束听写':'语音输入'} title={listening?'结束听写':'语音输入'}>
          {listening?<Square/>:<Mic/>}
        </button>
        <button className="jc-primary" disabled={!canSend} aria-label={mode==='analyze'?'分析':'发送'} title={mode==='analyze'?'分析最新代码':'发送 (⌘ / Ctrl + Enter)'} onClick={()=>ask(mode,text)}>
          {mode==='analyze'?<><ScanSearch/>分析</>:<ArrowUp/>}
        </button>
      </div>}
      {mode==='analyze'&&<small>点「分析」时会把最新 Java 代码发送给模型。</small>}
      {mode==='interview'&&<small>八股和综合面试仅附带技术名称，不发送源码。</small>}
    </section>
  </div>;
}
