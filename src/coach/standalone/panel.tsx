import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CodeXml,ExternalLink,KeyRound,ShieldCheck,Trash2,X} from 'lucide-react';
import Assistant from '../extension/Assistant';
import {clearPractice,connection,localClient,problems,setConnection,storage} from './local';
import {models,type Connection} from './deepseek';
import '../coach.css';
import '../extension/assistant.css';
import './settings.css';

function Settings({close,cleared}:{close:()=>void;cleared:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [model,setModel]=useState<Connection['model']>(models[0]);
  const [hasKey,setHasKey]=useState(false),[value,setValue]=useState(''),[note,setNote]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    dialog.current?.showModal();
    connection().then(auth=>{if(auth){setModel(auth.model);setHasKey(true);}});
  },[]);
  async function apply(){
    setBusy(true);setNote('');
    try{
      const key=value.trim()||(await connection())?.key;
      if(!key||!/^[!-~]{10,256}$/.test(key)){setNote('请填写完整的 API 密钥。');return;}
      await setConnection({key,model});close();
    }catch{setNote('未能保存，请重试。');}
    finally{setBusy(false);}
  }
  async function clear(){
    if(!confirm('清空此浏览器中的全部陪练对话和代码？操作无法撤销。'))return;
    await clearPractice();cleared();setNote('本机对话和代码已清空。');
  }
  return <dialog className="local-settings" ref={dialog} onCancel={close} aria-labelledby="settings-title">
    <div className="jc-line"><b><CodeXml/>Java 陪练</b><button aria-label="关闭设置" onClick={close}><X/></button></div>
    <h2 id="settings-title">{hasKey?'模型设置':'连接你自己的 DeepSeek'}</h2>
    <p>无需配对或启动服务。模型费用由你的 DeepSeek 账户承担。</p>
    <form onSubmit={e=>{e.preventDefault();void apply();}}>
      <label>模型<select value={model} onChange={e=>setModel(e.target.value as Connection['model'])}>
        <option value={models[0]}>DeepSeek Flash</option>
        <option value={models[1]}>DeepSeek V4 Pro</option>
      </select></label>
      <div className="jc-line"><label htmlFor="key"><KeyRound/>API 密钥</label>
        <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">获取密钥<ExternalLink/></a>
      </div>
      <input id="key" type="password" autoComplete="off" spellCheck={false} maxLength={256}
        placeholder={hasKey?'已设置，留空可保留当前密钥':'粘贴你的 DeepSeek API 密钥'} value={value} onChange={e=>setValue(e.target.value)}/>
      <small>密钥只保留在本次浏览器会话中，重启浏览器或重新加载扩展后需重新填写。</small>
      <button className="jc-primary" disabled={busy||(!hasKey&&!value.trim())}>{hasKey?'保存设置':'保存并开始'}</button>
    </form>
    {hasKey?<button className="local-alt" onClick={async()=>{await setConnection();setHasKey(false);setValue('');setNote('密钥已移除。');}}>移除密钥</button>:
      <button className="local-alt" onClick={close}>暂不配置，仅在本机记录代码</button>}
    <section>
      <b><ShieldCheck/>数据与隐私</b>
      <small>每题的最新代码和最近 60 条对话保存在当前浏览器。主动提问时发送题目信息和相关对话，八股和综合面试会附带技术名称。仅点击「分析」时附带编辑器源码。语音由浏览器处理。</small>
      <button onClick={clear}><Trash2/>清空本机练习记录</button>
    </section>
    {note&&<p role="status">{note}</p>}
  </dialog>;
}

function Standalone(){
  const [configured,setConfigured]=useState<boolean>(),[settings,setSettings]=useState(false);
  const [epoch,setEpoch]=useState(0);
  useEffect(()=>{
    connection().then(auth=>{setConfigured(!!auth);setSettings(!auth);});
    const refresh=(changed:Record<string,unknown>,area:string)=>{
      if(area==='session'&&'connection' in changed)connection().then(auth=>setConfigured(!!auth));
    };
    storage.onChanged.addListener(refresh);
    return ()=>storage.onChanged.removeListener(refresh);
  },[]);
  return <main className="jc jc-panel">
    {configured!==undefined&&<Assistant key={epoch} info={{problems,configured}} client={localClient} options={()=>setSettings(true)}/>}
    {settings&&<Settings close={()=>setSettings(false)} cleared={()=>setEpoch(i=>i+1)}/>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<Standalone/>);
