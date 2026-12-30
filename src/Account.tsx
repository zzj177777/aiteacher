import {useEffect, useState, type FormEvent} from 'react';
import {ensureLearningLibrary, type LearningLibraryAccess} from './learningLibraryAccess';
import {libraryRequest} from './study';
import './learning-profile.css';

const libraryKey='aiteacher.learning.library.v1';
const guestKey='aiteacher.guest.backup';
const keys=[libraryKey,'aiteacher.learning.navigation.v1','aiteacher.digital.sessions.v1','aiteacher.digital.active.v1',
  'aiteacher.chat.sessions.v1','aiteacher.teacher-styles.token.v1'];

function switchSpace(mode:string,access?:LearningLibraryAccess){
  if(mode==='login')localStorage.setItem(guestKey,JSON.stringify(keys.map(k=>localStorage.getItem(k))));
  for(const key of keys)if(mode!=='register'||key!=='aiteacher.teacher-styles.token.v1')localStorage.removeItem(key);
  for(const key of Object.keys(sessionStorage))if(key.startsWith('aiteacher.'))sessionStorage.removeItem(key);
  if(access)localStorage.setItem(libraryKey,JSON.stringify(access));
  else{
    const guest=JSON.parse(localStorage.getItem(guestKey)||'[]');
    keys.forEach((k,i)=>{if(guest[i])localStorage.setItem(k,guest[i]);});
    localStorage.removeItem(guestKey);
  }
  location.assign('/?home');
}

export default function Account(){
  const [access,setAccess]=useState<LearningLibraryAccess>();
  const [register,setRegister]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{ensureLearningLibrary().then(setAccess).catch(e=>setError(e.message));},[]);
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError('');
    const body=Object.fromEntries(new FormData(e.currentTarget));
    const mode=register?'register':'login';
    try{switchSpace(mode,await libraryRequest<LearningLibraryAccess>(mode,body));}
    catch(e){setError((e as Error).message);setBusy(false);}
  }
  async function logout(){
    setBusy(true);
    try{await libraryRequest('logout',{});switchSpace('logout');}
    catch{setBusy(false);setError('退出未完成，请检查网络后重试。');}
  }
  return <main className="learning-profile account-page">
    <header><h2>{access?.username||'登录学习空间'}</h2><p>在连接同一台服务的设备上，继续学习课程、专项练习和复习任务。</p></header>
    <div className="study-tools"><a href="/learn?saved">收藏讲义</a><a href="/learn?reports">反馈与回复</a></div>
    {access?.username?<><p>当前设备登录有效期为 30 天。退出只会结束本设备的登录，学习记录仍然保留。</p>
      <div className="study-tools"><button onClick={logout} disabled={busy}>退出当前账号</button></div></>:
      <form onSubmit={submit}>
        <div className="study-tools"><button type="button" disabled={busy} aria-pressed={!register} onClick={()=>setRegister(false)}>登录</button>
        <button type="button" disabled={busy} aria-pressed={register} onClick={()=>setRegister(true)}>注册并保留学习记录</button></div>
        <p>{register?'将当前匿名空间绑定到新账号。请记好密码，暂不支持自助找回。':'登录后进入已有账号，退出后可回到本设备原来的匿名空间。'}</p>
        <label>用户名<input name="name" autoComplete="username" required minLength={2} maxLength={40}/></label>
        <label>密码，至少 10 位<input name="password" type="password" autoComplete={register?'new-password':'current-password'} minLength={10} maxLength={128} required/></label>
        <button className="study-start" disabled={!access||busy}>{busy?'请稍候…':register?'创建账号并绑定':'登录学习空间'}</button>
      </form>}
    {error&&<p role="alert">{error}</p>}
  </main>;
}
