import {pairedClient} from './extension/paired';
import {useEffect, useMemo, useState} from 'react';
import {ArrowRight, Check, ChevronRight, CodeXml, Copy, Download, ExternalLink, History, Link2, Plug, Search, Shuffle, X} from 'lucide-react';
import {ensureLearningLibrary} from '../learningLibraryAccess';
import {panel,saveToken,savedToken,site} from './bridge';
import {api,describe,due,fmt,latest,modes,questionUrl,type Mode,type Overview,type Problem,type Round} from './model';
import Interview from './Interview';
import Assistant from './extension/Assistant';
import './coach.css';

function Pairing({token,done,close}:{token:string;done:(token:string)=>void;close?:()=>void}){
  const [code,setCode]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false);
  async function submit(){
    setBusy(true);setNote('');
    try{
      if(panel){
        const result=await api<{token:string}>('','/connect',{code});
        await saveToken(result.token);done(result.token);
      }else setCode((await api<{code:string}>(token,'/pair',{})).code);
    }catch(e){setNote((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="jc-box jc-pair">
    <div className="jc-line"><h2><Plug/>连接 Chrome 侧栏</h2>{close&&<button onClick={close} aria-label="关闭配对"><X/></button>}</div>
    {panel?<><p>在本机<a href={site+'/java-practice?pair=1'} target="_blank" rel="noreferrer">学习空间</a>生成配对码，连接你的 Java 练习档案。</p>
      <input autoComplete="off" aria-label="配对码" placeholder="输入 12 位配对码" value={code} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,12))}/>
      <button className="jc-primary" disabled={busy||code.length!==12} onClick={submit}>连接学习空间 <ArrowRight/></button></>:
      <><p>① 下载并解压扩展，在 Chrome 地址栏打开 <code>chrome://extensions</code>，开启开发者模式，选择「加载已解压的扩展程序」。</p>
        <p>② 打开力扣题目，点击扩展图标，在侧栏输入配对码。仅授权 Java 陪练，连接有效期最长 30 天。</p>
        <p>③ 侧栏自动识别 Hot 100 当前题。可以先聊聊思路、点「教教我」或进入模拟面试，选择算法追问、八股追问或综合面试。点「讲讲原理」深入了解 Java 知识点。「盯着我写代码」每 10 秒同步到本机，点「分析」才会发给模型。</p>
        <div className="jc-actions">
          <a className="jc-outline" href="/api/java-coach/extension.zip" download><Download/>下载扩展</a>
          <button className="jc-primary" disabled={busy} onClick={submit}>{code?'重新生成':'生成配对码'}</button>
          {code&&<button className="jc-outline" onClick={()=>navigator.clipboard.writeText(code).then(()=>setNote('已复制，5 分钟内可用一次。')).catch(()=>setNote('请选中并复制配对码。'))}><Copy/>{code}</button>}
          <button onClick={async()=>{try{await api(token,'/disconnect',{});setCode('');setNote('所有侧栏连接已撤销。');}catch(e){setNote((e as Error).message);}}}>撤销全部连接</button>
        </div>{code&&<small>配对码 5 分钟内有效，只可使用一次。请勿分享。</small>}</>}
    {note&&<p role="status">{note}</p>}
  </section>;
}

function BannerArt(){
  return <svg className="jc-art" viewBox="0 0 320 170" aria-hidden="true">
    <ellipse cx="169" cy="87" rx="141" ry="48" transform="rotate(-16 169 87)" fill="none" stroke="white" strokeWidth="1.5"/>
    <g transform="rotate(7 163 86)">
      <rect x="88" y="30" width="161" height="112" fill="#877cee" rx="15"/>
      <rect x="88" y="24" width="161" height="112" fill="#fff" rx="15"/>
      <rect x="96" y="47" width="145" height="81" fill="#444079" rx="9"/>
      {[0,1,2].map(i=><circle key={i} cx={105+i*11} cy="36" r="3" fill={['#f99a7a','#ffc766','#70d6bf'][i]}/>)}
      <path d="M119 65h28m-14 15h32m-32 15h16m-30 15h19" stroke="#c6b8ff" strokeLinecap="round" strokeWidth="6"/>
      <path d="M159 65h17m2 15h26m-41 15h25" stroke="#73e0ce" strokeLinecap="round" strokeWidth="6"/>
    </g>
    <g transform="rotate(-12 82 104)">
      <rect x="48" y="78" width="67" height="56" fill="#6e56ed" rx="16"/>
      <path d="M71 97l-9 9 9 8m21-17 9 9-9 8m-7-22-8 27" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
    </g>
    <path d="M260 106c32-4 26 27 0 23" stroke="#e28247" strokeWidth="8" fill="none"/>
    <path d="M211 101h54v26q-1 23-26 23t-28-23z" fill="#ffa864"/>
    <ellipse cx="238" cy="101" rx="27" ry="7" fill="#ffdbad"/><ellipse cx="238" cy="102" rx="22" ry="4" fill="#89503c"/>
    <path d="M233 87q-10-7 0-16t0-16m12 32q9-8 0-14" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round"/>
    <path fill="#ffba47" d="M48 31q2 12 14 14-12 2-14 15-2-13-14-15 12-2 14-14"/>
    <circle cx="279" cy="44" r="6" fill="#9e8cff"/>
  </svg>;
}

export default function JavaCoach(){
  const [token,setToken]=useState(''),[info,setInfo]=useState<Overview>(),[round,setRound]=useState<Round>();
  const client=useMemo(()=>pairedClient(token),[token]);
  const [mode,setMode]=useState<Mode>('practice'),[q,setQ]=useState(''),[group,setGroup]=useState(location.search.includes('due=1')?'待复习':'全部');
  const [pair,setPair]=useState(location.search.includes('pair=1')),[error,setError]=useState('');
  const [loading,setLoading]=useState(true),[records,setRecords]=useState(false);
  async function load(key:string,initial=false){
    setLoading(true);setError('');
    try {
      if(!key)return;
      const data=await api<Overview>(key);setInfo(data);
      const id=initial?new URLSearchParams(location.search).get('round'):null;
      if(id)setRound(await api<Round>(key,'/rounds/'+encodeURIComponent(id)));
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    let live=true;
    (panel?savedToken():ensureLearningLibrary().then(a=>a.token)).then(key=>{
      if(live){setToken(key);void load(key,true);}
    }).catch(e=>{setError(e.message);setLoading(false);});
    return ()=>{live=false;};
  },[]);
  async function open(p:Problem,id?:string){
    setError('');setLoading(true);
    try{
      const current=await api<Round>(token,id?'/rounds/'+id:'/rounds',id?undefined:{number:p.number,mode});
      setRound(current);
      if(!panel)window.history.replaceState(null,'','/java-practice?round='+current.id);
      window.scrollTo(0,0);
    }catch(e){setError((e as Error).message);}
    finally{setLoading(false);}
  }
  function back(){
    setRound(undefined);
    if(!panel)window.history.replaceState(null,'','/java-practice');
    void load(token);
  }
  async function unlink(){
    await api(token,'/disconnect',{}).catch(()=>null);
    await saveToken('');setToken('');setRound(undefined);setInfo(undefined);setError('');
  }
  const rows=info?.history??[],last=latest(rows),problems=info?.problems??[];
  const passed=[...last.values()].filter(r=>r.finished&&r.verdict==='accepted').length;
  const pending=[...last.values()].filter(due);
  const groups=['全部','待复习','进行中',...new Set(problems.map(p=>p.topic))];
  const filtered=problems.filter(p=>{
    const r=last.get(p.number);
    const match=group==='全部'||group===p.topic||(group==='进行中'&&r&&!r.finished)||(group==='待复习'&&r&&due(r));
    return match&&(p.number+' '+p.title+p.slug).toLowerCase().includes(q.trim().toLowerCase());
  });
  const pick=(p:Problem)=>{
    const r=last.get(p.number);
    void open(p,r&&!r.finished?r.id:undefined);
  };
  const question=problems.find(p=>p.number===round?.number);
  return <main className={'jc'+(panel?' jc-panel':'')}>
    {panel&&!info&&<header className="jc-line jc-brand"><b><CodeXml/>Java 陪练</b>
      {token&&<button onClick={unlink}>断开连接</button>}</header>}
    {error&&<div role="alert">{error} <button onClick={()=>location.reload()}>重试</button></div>}
    {loading&&!round&&<p role="status">正在读取练习记录…</p>}
    {panel&&!token&&!loading&&<Pairing token="" done={key=>{setToken(key);void load(key);}}/>}
    {panel&&info&&token?<Assistant client={client} info={info} options={unlink}/>:info&&round&&question?<Interview key={round.id} initial={round} token={token} problem={question} back={back} configured={info.configured} />:
    info&&<>
      {!panel&&<section className="jc-banner">
        <div><small>JAVA　/　算法面试</small><h2>Hot 100 手撕训练</h2>
          <p>先讲思路，再写 Java。卡住时要一点提示，写完后接受追问。</p>
          <div className="jc-actions"><button className="jc-primary" onClick={()=>setPair(!pair)}><Link2/>{pair?'收起连接步骤':'连接 Chrome 侧栏'}</button>
          <a href="https://leetcode.cn/studyplan/top-100-liked/" target="_blank" rel="noreferrer">力扣题单<ExternalLink/></a></div>
        </div><BannerArt/>
      </section>}
      {!panel&&pair&&<Pairing token={token} done={()=>{}} close={()=>setPair(false)}/>}
      <section className="jc-box">
        <div className="jc-line"><h2>练习进度</h2><button onClick={()=>setRecords(!records)}><History/>{records?'返回题单':'历史复盘'}</button></div>
        <div className="jc-stats"><b>{passed}<small> / 100 通过</small></b><b>{pending.length}<small> 待复习</small></b><b>{rows.filter(r=>r.finished).length}<small> 已复盘</small></b></div>
        <progress value={passed} max={100} aria-label="最近一轮自报通过题数"/>
      </section>
      {!info.configured&&<p role="alert">模型尚未配置，可以独立练习、记录结果。</p>}
      {records?<section className="jc-box"><h2>全部练习记录</h2>{!rows.length&&<p>完成第一次练习后，可以在这里回看思路和追问。</p>}
        {rows.map(r=>{const p=problems.find(x=>x.number===r.number)!;return <button className="jc-row" key={r.id} disabled={loading} onClick={()=>open(p,r.id)}>
          <span><strong>{p.title}</strong><small>{modes[r.mode]} · {fmt(r.seconds)} · 提示 {r.hints} 次</small></span><small>{describe(r)}</small><ChevronRight/></button>;})}</section>:
      <section className="jc-box jc-library">
        <div className="jc-line"><h2>选择训练方式</h2></div>
        <div className="jc-modes">{(Object.keys(modes) as Mode[]).map(m=><button aria-pressed={mode===m} key={m} onClick={()=>setMode(m)}>{modes[m]}</button>)}</div>
        <p>{mode==='mock'?'30 分钟模拟。先口述思路，提交后回答面试官追问。':mode==='solo'?'练习期间保持安静，结束后再给反馈。':'先独立写，需要时再看提示、检查代码或听讲解。'}</p>
        <div className="jc-line jc-filters">
          <label><Search/><input type="search" aria-label="搜索题目" value={q} placeholder="题号或标题" onChange={e=>setQ(e.target.value)}/></label>
          <select aria-label="筛选题目" value={group} onChange={e=>setGroup(e.target.value)}>{groups.map(g=><option key={g}>{g}</option>)}</select>
          <button disabled={!filtered.length||loading} onClick={()=>pick(filtered[Math.floor(Math.random()*filtered.length)])}><Shuffle/>随机</button>
        </div>
        {!filtered.length&&<p>没有符合条件的题目。</p>}
        {filtered.map(p=>{const r=last.get(p.number);return <div className="jc-line jc-item" key={p.number}>
          <button className="jc-row" disabled={loading} onClick={()=>pick(p)}>
            <i>{p.number}</i><span><strong>{p.title}</strong>{mode==='practice'&&<small>{p.topic}</small>}</span>
            {r&&<small>{due(r)?'到期复习':describe(r)}</small>}{r?.verdict==='accepted'&&r.finished?<Check/>:<ChevronRight/>}
          </button>
          <a href={questionUrl(p)} aria-label={'在力扣打开'+p.title} target="_blank" rel="noreferrer"><ExternalLink/></a>
        </div>;})}
      </section>}
    </>}
  </main>;
}
