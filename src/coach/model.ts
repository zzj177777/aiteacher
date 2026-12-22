import {site} from './bridge';

export type Problem={number:number;title:string;topic:string;slug:string};
export const modes={practice:'自由陪练',mock:'模拟面试',solo:'独立训练'};
export type Mode=keyof typeof modes;
export const tracks={algorithm:'算法追问',java:'八股追问',mixed:'综合面试'};
export type Track=keyof typeof tracks;
export type Verdict='unknown'|'failed'|'accepted';
export type Summary={id:string;number:number;mode:Mode;seconds:number;hints:number;assisted:boolean;verdict:Verdict;finished:boolean;due:string|null};
export type Round=Summary&{revision:number;plan:string;code:string;result:string;warning:string;
  messages:{kind:string;label:string;text:string;reply:string;track?:Track;focus?:Exclude<Track,'mixed'>;technologies?:string[]}[]};
export type Dashboard={attempts:number;passed:number;due:number;recent:(Summary&{title:string})[]};
export type Overview={problems:Problem[];history:Summary[];configured:boolean};
export const questionUrl=(p:Problem)=>'https://leetcode.cn/problems/'+p.slug+'/';
export const fmt=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
export const due=(r:Summary)=>!!r.due&&Date.parse(r.due)<=Date.now();
export function describe(r:Summary){
  if(!r.finished)return '进行中';
  if(r.verdict==='accepted')return r.assisted?'辅助通过':'自报通过';
  return r.verdict==='failed'?'待攻克':'已复盘';
}
export function latest(rows:Summary[]){
  const byId=new Map<number,Summary>();
  rows.forEach(row=>{if(!byId.has(row.number))byId.set(row.number,row);});
  return byId;
}
export async function api<T>(token:string,path='',body?:unknown):Promise<T>{
  let res:Response;
  try {
    res=await fetch(site+'/api/java-coach'+path,{
      headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{}),cache:'no-store'
    });
  }catch{throw Error('请检查 AI 私教是否已在本机 8012 端口启动。');}
  if(!res.ok){
    const detail=await res.json().then(r=>r.detail).catch(()=>null);
    throw Error(typeof detail==='string'?detail:'请求失败，请检查输入或刷新后重试。');
  }
  return res.headers.get('content-type')?.startsWith('audio/')?res.blob() as Promise<T>:res.json();
}
