import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowUp,Check,ChevronRight,Clock3,CodeXml,ExternalLink,Lightbulb,Mic,Pause,Play,Save,Square,Volume2} from 'lucide-react';
import {api,describe,fmt,modes,questionUrl,type Problem,type Round,type Verdict} from './model';

import {Reply,useVoice} from './voice';
const prompts=['给我提示','提示 2 · 反例','提示 3 · 方法','提示 4 · 伪代码'];
export default function Interview({initial,problem,token,back,configured}:{
  initial:Round;problem:Problem;token:string;back:()=>void;configured:boolean;
}){
  const [round,setRound]=useState(initial),[code,setCode]=useState(initial.code),[text,setText]=useState('');
  const [paused,setPaused]=useState(false),[seconds,setSeconds]=useState(initial.seconds);
  const [error,setError]=useState(''),[busy,setBusy]=useState(''),[finish,setFinish]=useState(false);
  const [result,setResult]=useState(''),[resultOpen,setResultOpen]=useState(false);
  const pending=useRef(false);
  const messages=useRef<HTMLDivElement>(null);
  const solo=round.mode==='solo',mock=round.mode==='mock',done=round.finished;
  const changed=round.code!==code;
  const remaining=1800-seconds;
  const active=!paused&&!done;
  const disabled=!!busy||done||paused;
  const awaitingPlan=mock&&!round.plan;
  const endpoint='/rounds/'+round.id;

  useEffect(()=>{
    if(!active)return;
    const start=Date.now(),base=seconds;
    const timer=setInterval(()=>setSeconds(Math.min(86400,base+Math.floor((Date.now()-start)/1000))),1000);
    return ()=>clearInterval(timer);
  },[active]);
  useEffect(()=>{if(messages.current)messages.current.scrollTop=messages.current.scrollHeight;},[round.messages.length]);
  const {listening,playing,record,speak,stopAudio,stopListening}=useVoice(setText,setError,i=>api<Blob>(token,endpoint+'/speech/'+i));

  async function send(action:string,verdict:Verdict='unknown'){
    if(pending.current||done)return false;
    pending.current=true;setBusy(action);setError('');
    const body={action,revision:round.revision,seconds,code,verdict,
      text:action==='result'?result:action==='talk'||action==='finish'?text.trim():''};
    try{
      const updated=await api<Round>(token,endpoint,body);
      setRound(updated);
      if(action==='talk'||action==='finish')setText('');
      if(action==='result'){setResultOpen(false);setResult('');}
      if(action==='finish'){setFinish(false);stopListening();}
      return true;
    }catch(e){setError((e as Error).message);return false;}
    finally{pending.current=false;setBusy('');}
  }
  async function leave(){
    if(!done){
      stopListening();
      if(text.trim()&&!confirm('未发送的文字不会保存，确认返回题单？'))return;
      if(!await send('save'))return;
    }
    back();
  }
  return <>
    <div className="jc-line jc-round-nav">
      <button onClick={leave} disabled={!!busy}><ArrowLeft/>题单</button><b>{modes[round.mode]}</b>
      <button disabled={done||!!busy} onClick={()=>{setPaused(!paused);stopListening();stopAudio();}}>
        <Clock3/>{mock&&!done?(remaining<=0?'已到时 +':'')+fmt(Math.abs(remaining)):fmt(seconds)}
        {!done&&(paused?<Play/>:<Pause/>)}
      </button>
    </div>
    <section className="jc-box jc-round-title">
      <small>JAVA　 /　 HOT 100</small>
      <div className="jc-line"><h2>{problem.number}. {problem.title}</h2>
        <a href={questionUrl(problem)} target="_blank" rel="noreferrer">去力扣<ExternalLink/></a></div>
      <p>{done?describe(round)+' · 提示 '+round.hints+' 次 · 建议 '+new Date(round.due!).toLocaleDateString('zh-CN')+' 重写':
        paused?'计时已暂停。':mock&&remaining<=0?'模拟时间已到，可以继续作答或结束复盘。':
        solo?'独立训练中，先记录自己的思路，结束后再看反馈。':'先讲思路 → 手写 Java → 记录判题 → 追问与复盘'}</p>
    </section>
    <div className="jc-work">
      <section className="jc-box jc-conversation">
        <div className="jc-line"><h2><span className="jc-dot"/>{solo&&!done?'思路笔记':'AI 面试官'}</h2>
          <small>{round.assisted?'已使用辅助':'提示 '+round.hints+' / 4'}</small></div>
        <div className="jc-thread" ref={messages} aria-live="polite">
          <div className="jc-reply">{solo?'开始独立作答。可以把思路记在这里，结束后一起复盘。':'先别急着写代码。你会怎么做？说说准备用什么数据结构，以及为什么。'}</div>
          {round.messages.map((m,i)=><div key={i}>
            <div className="jc-mine">{m.kind==='talk'?m.text:m.label+(m.text?' · '+m.text:'')}</div>
            {m.reply&&<><Reply value={m.reply}/><button disabled={listening} className="jc-voice" onClick={()=>speak(i)}><Volume2/>{playing===i?'停止朗读':'朗读开头'}</button></>}
          </div>)}
          {busy&&<small role="status">{busy==='save'?'保存中…':'正在处理本轮练习…'}</small>}
        </div>
        {!done&&<>
          {awaitingPlan&&<p>模拟面试先讲思路，发送后可请求提示与追问。</p>}
          {!solo&&!awaitingPlan&&<div className="jc-actions jc-quick">
            <button disabled={disabled||!configured} onClick={()=>round.hints<4?send('hint'):send('teach')}><Lightbulb/>{prompts[round.hints]||'完整讲解'}</button>
            <button disabled={disabled||!configured||!code.trim()} onClick={()=>send('check')}><CodeXml/>检查代码</button>
            <button disabled={disabled||!configured} onClick={()=>send('follow')}>追问我<ChevronRight/></button>
          </div>}
          <div className="jc-compose">
            <textarea aria-label="我的思路" maxLength={2500} rows={3} disabled={disabled} placeholder={listening?'正在听，请讲…':'说说思路，或回答面试官…'} value={text}
              onChange={e=>setText(e.target.value)} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&text.trim()&&!listening)void send('talk');}}/>
            <div className="jc-line">
              <button disabled={disabled} onClick={record}>{listening?<Square/>:<Mic/>}{listening?'结束听写':'语音输入'}</button>
              <button className="jc-primary" disabled={disabled||listening||!text.trim()} onClick={()=>send('talk')}>{solo?'记下':'发送'}<ArrowUp/></button>
            </div>
          </div>
          <small>听写可能经浏览器云服务处理。确认文字后再发送。</small>
        </>}
      </section>
      <section className="jc-box jc-code">
        <div className="jc-line"><h2><CodeXml/>Java 代码快照</h2>
          {!done&&<button disabled={disabled} onClick={()=>send('save')}><Save/>保存</button>}</div>
        <p>补全、格式化、运行和提交都在力扣完成。可在这里粘贴自己的代码。</p>
        <textarea className="jc-source" aria-label="Java 代码" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={20000} rows={12} placeholder="class Solution { … }"
          readOnly={disabled} value={code} onChange={e=>setCode(e.target.value)}/>
        {!done&&<small>请求主站陪练时会分享当前代码与对话，请勿粘贴密钥。</small>}
        {round.warning&&<p role="alert">{round.warning}</p>}
        <div className="jc-outcome">
          <div className="jc-line"><b>{changed||round.verdict==='unknown'?'未记录判题':round.verdict==='accepted'?'自报通过':'自报未通过'}</b>
            {!done&&<button disabled={disabled} onClick={()=>setResultOpen(!resultOpen)}>{resultOpen?'收起':'记录力扣结果'}</button>}</div>
          {!changed&&round.result&&<p>{round.result}</p>}
          {resultOpen&&!done&&<><textarea aria-label="力扣反馈" value={result} onChange={e=>setResult(e.target.value)} maxLength={2500} placeholder="可粘贴报错、失败用例和预期结果" rows={3}/>
            <div className="jc-actions"><button className="jc-outline" disabled={disabled} onClick={()=>send('result','failed')}>未通过</button>
            <button className="jc-primary" disabled={disabled} onClick={()=>send('result','accepted')}><Check/>确认提交通过</button></div></>}
        </div>
        {!done&&<div className="jc-end">
          {finish&&<p>结束后保留代码、用时和对话，安排下一次复习。{changed||round.verdict==='unknown'?'当前代码尚无判题结果。':''}</p>}
          <div className="jc-actions">{finish&&<button onClick={()=>setFinish(false)}>取消</button>}
            <button className="jc-primary" disabled={!!busy||listening||(!round.messages.length&&!code.trim()&&!text.trim())}
              onClick={()=>finish?send('finish'):setFinish(true)}>{finish?'确认结束':'结束并复盘'}<ArrowUp/></button></div>
        </div>}
      </section>
    </div>
    {error&&<div role="alert">{error} <button onClick={back}>重新读取记录</button></div>}
  </>;
}
