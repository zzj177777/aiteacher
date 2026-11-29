import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Check,Code2,Copy,FileText,History,RotateCcw,Save,Search,Settings2} from 'lucide-react';
import './prompt-workbench.css';

type Prompt={id:string;name:string;agent:string;group:string;file:string;reference:string;revision:string};
type Version={id:string;at:string;note:string;before_revision:string;after_revision:string};
type Detail=Prompt&{content:string;source_path:string;history:Version[]};
type Draft={text:string;revision:string};
async function request<T>(path:string,body?:unknown,method='PUT'):Promise<T>{
 const response=await fetch('/api/prompt-editor'+path,{method:body===undefined?'GET':method,headers:{'Content-Type':'application/json','X-Prompt-Editor':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const data=await response.json();if(!response.ok)throw Object.assign(new Error(typeof data.detail==='string'?data.detail:'提示词操作没有完成，请重试。'),{status:response.status});return data as T;
}

export default function PromptWorkbench(){
 const [catalog,setCatalog]=useState<Prompt[]>([]),[directory,setDirectory]=useState(''),[selected,setSelected]=useState(()=>new URLSearchParams(location.search).get('prompt')||'lecturer_core');
 const [detail,setDetail]=useState<Detail|null>(null),[drafts,setDrafts]=useState<Record<string,Draft>>({}),[search,setSearch]=useState('');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0),[preview,setPreview]=useState(false);
 const current=useRef(selected);current.current=selected;
 useEffect(()=>{const controller=new AbortController();void request<{prompts:Prompt[];source_directory:string}>('').then(data=>{if(controller.signal.aborted)return;setCatalog(data.prompts);setDirectory(data.source_directory);if(!data.prompts.some(item=>item.id===selected))setSelected(data.prompts[0]?.id||'');}).catch(e=>{if(!controller.signal.aborted){setError((e as Error).message);setLoading(false);}});return()=>controller.abort();},[reload]);
 useEffect(()=>{if(!selected)return;let alive=true;setLoading(true);setDetail(null);setError('');setNotice('');setPreview(false);history.replaceState(null,'','/prompt-debug?prompt='+encodeURIComponent(selected));
  void request<Detail>('/'+encodeURIComponent(selected)).then(data=>{if(alive)setDetail(data);}).catch(e=>{if(alive)setError((e as Error).message);}).finally(()=>{if(alive)setLoading(false);});return()=>{alive=false;};
 },[selected,reload]);
 const draft=drafts[selected],value=draft?.text??detail?.content??'',dirty=!!detail&&value!==detail.content;
 useEffect(()=>{const guard=(event:BeforeUnloadEvent)=>{if(Object.keys(drafts).length){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard);},[drafts]);
 const matches=catalog.filter(item=>[item.agent,item.name,item.file,item.reference].join(' ').toLowerCase().includes(search.toLowerCase()));
 const groups=[...new Set(matches.map(item=>item.agent))];
 function edit(text:string){if(!detail)return;setDrafts(old=>{const copy={...old};if(text===detail.content)delete copy[selected];else copy[selected]={text,revision:old[selected]?.revision||detail.revision};return copy;});setNotice('');}
 function discard(){setDrafts(old=>{const copy={...old};delete copy[selected];return copy;});setReload(value=>value+1);}
 async function save(){if(!detail||busy||!dirty)return;const id=selected;setBusy(true);setError('');setNotice('');
  try{const saved=await request<Detail>('/'+encodeURIComponent(id),{content:value,expected_revision:draft?.revision||detail.revision});if(current.current===id){setDetail(saved);setNotice('已写入源码，后续模型调用使用新提示词。');}setDrafts(old=>{const copy={...old};delete copy[id];return copy;});setCatalog(old=>old.map(item=>item.id===id?{...item,revision:saved.revision}:item));}
  catch(e){if(current.current===id)setError((e as Error).message);}finally{setBusy(false);}
 }
 async function restore(version:Version){if(!detail||busy)return;setBusy(true);setError('');setNotice('');try{const saved=await request<Detail>('/'+encodeURIComponent(selected)+'/restore',{history_id:version.id,expected_revision:detail.revision},'POST');setDetail(saved);setDrafts(old=>{const copy={...old};delete copy[selected];return copy;});setNotice('已恢复到这次保存前的版本，并立即生效。');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function copy(){if(!detail)return;try{await navigator.clipboard.writeText(detail.source_path);setNotice('已复制源码路径。');}catch{setError('路径复制未成功，可以选中路径手动复制。');}}
 return <main className="prompt-workbench">
  <header className="prompt-workbench-header"><a href="/"><ArrowLeft size={16}/>返回课程</a><div><span className="prompt-workbench-kicker">DEVELOPER WORKSPACE</span><h1><Settings2 size={24}/>Agent 提示词工作台</h1><p>编辑真实源码文件，让下一次模型调用使用你的修改。</p></div><a href="/digital-classroom" target="_blank" rel="noopener noreferrer">打开课堂验证 ↗</a></header>
  <div className="prompt-workbench-status"><span><Check size={14}/>保存即生效 · 无需重启</span><span>{catalog.length} 个提示词片段 · {new Set(catalog.map(item=>item.agent)).size} 类角色与规则</span><span>{Object.keys(drafts).length?`${Object.keys(drafts).length} 份未保存草稿`:'草稿与源码分别保存'}</span></div>
  <div className="prompt-workbench-layout">
   <aside className="prompt-workbench-sidebar" aria-label="Agent 提示词列表"><label className="prompt-search"><Search size={16}/><input aria-label="搜索提示词" value={search} onChange={e=>setSearch(e.target.value)} placeholder="搜索 Agent、名称、文件…"/></label><nav>{groups.map(agent=><section key={agent}><h2>{agent}<span>{matches.filter(item=>item.agent===agent).length}</span></h2>{matches.filter(item=>item.agent===agent).map(item=><button type="button" key={item.id} aria-label={`编辑${item.name}`} aria-current={selected===item.id?'page':undefined} className={selected===item.id?'selected':''} disabled={busy} onClick={()=>setSelected(item.id)}><FileText size={14}/><span>{item.name}<small>{item.file}</small></span>{drafts[item.id]&&<i title="有未保存草稿"/>}</button>)}</section>)}</nav>{!matches.length&&<p>没有匹配的提示词。</p>}</aside>
   <section className="prompt-code-panel" aria-label="提示词源码编辑器"><header><div><span>{detail?.agent||'PROMPT SOURCE'}</span><h2>{detail?.name||'正在打开提示词'}</h2></div><button className="prompt-save" type="button" disabled={busy||loading||!dirty} onClick={()=>void save()}><Save size={15}/>{busy?'正在写入…':'保存到代码并生效'}</button></header>
    {error&&<div className="prompt-workbench-error" role="alert">{error}<button type="button" disabled={busy} onClick={()=>setReload(value=>value+1)}>重新读取</button></div>}{notice&&<div className="prompt-workbench-notice" role="status"><Check size={14}/>{notice}</div>}
    <div className="prompt-code-toolbar"><div><button type="button" aria-pressed={!preview} onClick={()=>setPreview(false)}><Code2 size={14}/>编辑源码</button><button type="button" aria-pressed={preview} onClick={()=>setPreview(true)}>原文预览</button></div><span>{value.length.toLocaleString()} 字符 · {dirty?'有未保存修改':'已与文件同步'}</span></div>
    {loading?<div className="prompt-workbench-empty" role="status">正在读取提示词文件…</div>:detail?(preview?<pre className="prompt-code-preview" aria-label="提示词原文预览">{value}</pre>:<textarea className="prompt-code-input" aria-label="提示词源码" value={value} onChange={e=>edit(e.target.value)} disabled={busy} spellCheck={false} maxLength={200000}/>):<div className="prompt-workbench-empty">暂时无法打开文件，可以重新读取。</div>}
    <footer><span>修改影响后续生成；已发出的请求和已保存课堂保留。</span><button type="button" disabled={busy||loading} onClick={discard}><RotateCcw size={13}/>放弃草稿并重新读取</button></footer>
   </section>
   <aside className="prompt-workbench-info" aria-label="源码位置与版本历史"><section><h2>直接修改项目代码</h2><p>提示词正文位于项目的 <code>backend/prompts</code>。保存后可用 Git 查看差异、提交和分享。</p>{detail&&<><code className="prompt-source-path">{detail.source_path}</code><button type="button" onClick={()=>void copy()}><Copy size={13}/>复制文件路径</button><small>调用位置：{detail.reference}</small><small>文件版本：{detail.revision.slice(0,12)}</small></>}<p className="prompt-info-note">同一 Agent 的提示词可能由多个片段和公共规则组成，按代码中的顺序拼接。工具结构、参数校验与调度逻辑仍由程序控制。</p></section>
    <section><h2><History size={15}/>保存前备份</h2><p>每次保存自动备份；恢复操作也会留下记录。</p>{detail?.history.length?detail.history.map(version=><article key={version.id}><strong>{new Date(version.at).toLocaleString('zh-CN')}</strong><small>{version.note||'编辑提示词'}</small><button type="button" disabled={busy||dirty} onClick={()=>void restore(version)}>恢复到此次保存前</button></article>):<small>当前文件还没有通过页面保存的记录。</small>}</section>
    <section><h2>查看实际效果</h2><p>数字人课堂右侧的“授课 Agent 实际输入”可以核对真正发送的提示词；修改不会额外调用模型。</p><small className="prompt-source-path">编辑目录：{directory}</small></section>
   </aside>
  </div>
 </main>;
}
