import {useEffect,useState} from 'react';
import {Bug,Check,Copy} from 'lucide-react';
import './step-debug.css';

export type StepDebugContent={sessionId:string;messageId:string;boardId:string;stepId:string;title:string;kind:string;narration:string;board:string;transition?:string};
type Credential={session_id:string;token:string};
type LecturerTrace={call:null|{id:string;status:string;at:string;request:Record<string,unknown>|null};reason?:string|null};
const pretty=(value:unknown)=>JSON.stringify(value,null,2)||'';
function readable(value:unknown){if(typeof value!=='string')return pretty(value);try{return pretty(JSON.parse(value));}catch{return value;}}

function DebugText({label,text}:{label:string;text:string}){
 const [copied,setCopied]=useState(false),[error,setError]=useState('');
 useEffect(()=>{setCopied(false);setError('');},[text]);
 useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>setCopied(false),1800);return()=>clearTimeout(timer);},[copied]);
 async function copy(){try{await navigator.clipboard.writeText(text);setCopied(true);setError('');}catch{setError('复制未成功，可以选中下方原文手动复制。');}}
 return <section className="step-debug-section"><header><h3>{label}</h3><span>{text.length} 字符</span><button type="button" disabled={!text} onClick={()=>void copy()} aria-label={`复制${label}`}>{copied?<Check size={13}/>:<Copy size={13}/>} {copied?'已复制':'复制'}</button></header><pre aria-label={label}>{text||'当前没有这部分内容。'}</pre>{error&&<small role="status">{error}</small>}</section>;
}

function LecturerInput({credential,messageId}:{credential:Credential;messageId:string}){
 const [trace,setTrace]=useState<LecturerTrace|null>(null),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();setTrace(null);setError('');
  void (async()=>{try{
   const response=await fetch(`/api/sessions/${encodeURIComponent(credential.session_id)}/debug/lecturer?message_id=${encodeURIComponent(messageId)}`,{headers:{Authorization:`Bearer ${credential.token}`},signal:controller.signal});
   if(!response.ok)throw new Error('授课请求记录暂时无法读取。');
   const result=await response.json() as LecturerTrace;if(!controller.signal.aborted)setTrace(result);
  }catch(e){if(!controller.signal.aborted)setError((e as Error).message);}})();
  return()=>controller.abort();
 },[credential.session_id,credential.token,messageId,refresh]);
 const body=trace?.call?.request,messages=Array.isArray(body?.messages)?body.messages:[];
 const parameters=body?Object.fromEntries(Object.entries(body).filter(([key])=>key!=='messages')):{};
 return <details className="step-debug-input" open><summary>授课 Agent 实际输入</summary>
  {error?<div role="alert">{error}<button type="button" onClick={()=>setRefresh(value=>value+1)}>重新读取</button></div>:
   !trace?<p role="status">正在读取这段授课对应的实际请求…</p>:
   !trace.call?<p className="step-debug-note">{trace.reason==='not_retained'?'这次调用的记录已不在保留范围内。':'这段历史授课没有记录模型输入，无法补录；新生成的授课会记录实际请求。'}</p>:
   !body?<p className="step-debug-note">这次调用没有保存可展示的请求。</p>:<>
    <small>调用 {trace.call.id.slice(0,8)} · {new Date(trace.call.at).toLocaleTimeString('zh-CN')} · {String(body.model||'')}</small>
    {messages.map((message,index)=>{const item=message&&typeof message==='object'?message as {role?:string;content?:unknown}:{};const label=item.role==='system'?'系统提示词':item.role==='user'?'用户输入与课堂上下文':`消息 ${index+1} · ${item.role||'未知角色'}`;
     return <details key={index}><summary>{label}</summary><DebugText label={label} text={readable(item.content)}/></details>;})}
    <details><summary>工具定义与调用参数</summary><DebugText label="工具定义与调用参数" text={pretty(parameters)}/></details>
    <details><summary>完整请求 JSON</summary><DebugText label="完整请求 JSON" text={pretty(body)}/></details>
   </>}
  <small className="step-debug-input-note">记录实际发送的请求体；密钥、私有评分标准及内部推理字段已隐藏。授课与安排调用分别保留最近 30 次。</small>
 </details>;
}

export default function StepDebugPanel({content,originalLecture,credential,waiting=false}:{content:StepDebugContent|null;originalLecture?:{id:string;text:string};credential?:Credential|null;waiting?:boolean}){
 return <aside className="step-debug-panel" aria-label="当前步骤调试">
  <header className="step-debug-heading"><span><Bug size={17}/>步骤调试</span><small>跟随当前白板</small></header>
  <div className="step-debug-scroll">
   {originalLecture&&credential&&<LecturerInput key={`${credential.session_id}:${originalLecture.id}`} credential={credential} messageId={originalLecture.id}/>}
   {originalLecture&&<div className="step-debug-source"><DebugText label="授课 Agent 原始输出" text={originalLecture.text}/><small>板书编排前的完整授课正文 · 同一段讲解拆出的各步共用这份原文。</small></div>}
   {content?<><div className="step-debug-context"><span>{content.kind}</span><p className="step-debug-title">{content.title}</p>{content.stepId&&<code title={content.stepId}>步骤：{content.stepId}</code>}</div>
    <DebugText label="当前步骤讲稿" text={content.narration}/><DebugText label="当前步骤白板" text={content.board}/>
    {content.transition&&<DebugText label="回归主线过渡语" text={content.transition}/>}
    <p className="step-debug-note">当前主线步骤的讲稿与白板来自板书编排 Agent；保留 Markdown、公式和换行。讲稿还会经过公式转读后送去合成语音。</p>
   </>:<p className="step-debug-empty">{waiting?'当前步骤正在准备，生成后会在这里显示讲稿与白板原文。':'开始讲解后，这里会显示当前步骤的讲稿与白板原文。'}</p>}
  </div>
 </aside>;
}
