/// <reference types="vite/client" />
import catalog from '../../../backend/resources/java_hot100.tsv?raw';
import type {CoachClient} from '../extension/client';
import type {Problem,Round} from '../model';
import {respond,type Connection} from './deepseek';

type Area={
  get:(key:string)=>Promise<Record<string,unknown>>;
  set:(pairs:Record<string,unknown>)=>Promise<void>;
  remove:(key:string)=>Promise<void>;
  clear:()=>Promise<void>;
};
declare const chrome:{storage:{local:Area;session:Area;onChanged:{
  addListener:(listener:(changes:Record<string,unknown>,area:string)=>void)=>void;
  removeListener:(listener:(changes:Record<string,unknown>,area:string)=>void)=>void;
}}};
export const storage=chrome.storage;
export const problems:Problem[]=[];
let topic='';
for(const line of catalog.trim().split(/\r?\n/)){
  if(!/^\d/.test(line)){topic=line;continue;}
  const [n,title,slug]=line.trim().split(/\s+/);
  problems.push({number:Number(n),title,slug,topic});
}
export async function connection(){
  return (await storage.session.get('connection')).connection as Connection|undefined;
}
export function setConnection(value?:Connection){
  return value?storage.session.set({connection:value}):storage.session.remove('connection');
}
const recordKey=(number:number)=>'practice.'+number;
async function read(number:number){
  const k=recordKey(number);
  return (await storage.local.get(k))[k] as Round|undefined;
}
const exclusive=<T,>(fn:()=>Promise<T>)=>navigator.locks.request('coach-data',fn);
export const clearPractice=()=>exclusive(()=>storage.local.clear());
export const localClient:CoachClient={
  resume:problem=>read(problem.number),
  start:problem=>exclusive(async()=>{
    const saved=await read(problem.number);
    if(saved)return saved;
    const fresh:Round={id:crypto.randomUUID(),number:problem.number,mode:'practice',seconds:0,hints:0,assisted:false,
      verdict:'unknown',finished:false,due:null,revision:0,plan:'',code:'',result:'',warning:'',messages:[]};
    await storage.local.set({[recordKey(problem.number)]:fresh});
    return fresh;
  }),
  async submit(round,turn){
    const next={...round,revision:round.revision+1,seconds:turn.seconds};
    if(turn.action==='save')next.code=turn.code??'';
    else{
      const auth=await connection();
      if(!auth)throw Error('请在设置中填写自己的 DeepSeek 密钥。');
      const problem=problems.find(p=>p.number===round.number);
      if(!problem)throw Error('题目不存在。');
      const reply=await respond(auth,problem,round,turn);
      next.messages=[...round.messages,reply].slice(-60);
    }
    return exclusive(async()=>{
      const latest=await read(round.number);
      if(!latest||latest.id!==round.id||latest.revision!==turn.revision)throw Error('本题记录已在其他窗口更新，请重新打开侧栏。');
      try{await storage.local.set({[recordKey(round.number)]:next});}
      catch{throw Error('本机存储失败，请检查扩展的剩余空间。');}
      return next;
    });
  }
};
