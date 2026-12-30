import {scope,effects} from './memory.js';
const key='live.dynamic.v1'+scope(), shelves='live.b.library'+scope();
export const fresh=()=>({goal:'',history:[],memory:'',last:null,pending:null,count:0,
  id:crypto.randomUUID(),level:'从零开始',notes:[],practice:[],stamp:Date.now()});

export function read(name, fallback){
  try{return JSON.parse(localStorage.getItem(name))??fallback}catch{return fallback}
}
function write(name,value){
  try{localStorage.setItem(name,JSON.stringify(value));return true}
  catch{
    document.getElementById('notice').textContent='浏览器存储空间不足，进度未保存。请先导出笔记。';
    return false;
  }
}
export function current(){
  const data=read(key,null);
  if(!data?.goal||!Array.isArray(data.history))return fresh();
  const d={...fresh(),...data};
  if(!data.notes&&data.last)d.notes=[{...data.last,index:d.count}];
  return d;
}
export function save(d){
  d.history=d.history.slice(-12);
  d.notes=d.notes.slice(-60);
  d.practice=d.practice.slice(-18);
  d.stamp=Date.now();
  return write(key,d);
}
export const library=()=>read(shelves,[]).filter(d=>d?.goal&&Array.isArray(d.history));
export function archive(d){
  if(!d.goal)return true;
  const items=[d,...library().filter(x=>x.id!==d.id)];
  if(items.length>8&&!confirm('本机已保存 8 节课。继续将移除最早的存档，是否继续？'))return false;
  if(!write(shelves,items.slice(0,8)))return false;
  localStorage.removeItem(key);
  return true;
}
export function forget(id){
  return write(shelves,library().filter(x=>x.id!==id));
}
export function download(d){
  const lines=['# '+d.goal,'',d.level+' · '+d.count+' 段','', '## 课堂摘要',d.memory];
  const results=d.results||d.flow?.results;
  if(results?.length)lines.push('','## 课堂表现',...results.map(text=>'- '+text));
  const rows=effects(d);
  if(rows.length)lines.push('','## 讲法与后续作答（仅供参考）',...rows.map(text=>'- '+text));
  for(const n of d.notes){
    lines.push('','## '+n.index+' · '+n.title,'',...n.board,'',n.speech);
    if(n.sources?.length)lines.push('','参考资料 · '+n.sources.join(' / '));
  }
  if(d.practice.length)lines.push('','## 随堂练习',...d.practice.map(p=>'- '+p));
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/markdown'}));
  link.download=d.goal.replace(/[^\p{L}\d]/gu,'_')+'.md';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),3000);
}

export function el(tag,text='',cls=''){
  const e=document.createElement(tag);
  e.textContent=text;e.className=cls;
  return e;
}
export function button(label,fn,cls=''){
  const b=el('button',label,cls);
  b.type='button';b.onclick=fn;
  return b;
}
export function math(text,cls=''){
  const row=el('div','',cls);
  const line=text.replace(/\\\((.+?)\\\)/g,(_,x)=>'$'+x+'$').replace(/\$\$(.+?)\$\$/gs,(_,x)=>'$'+x+'$');
  for(const [i,part] of line.split(/(\$[^$]+\$)/g).entries()){
    if(!(i%2)){row.append(document.createTextNode(part));continue}
    const span=el('span');
    try{
      window.katex.render(part.slice(1,-1),span,{displayMode:line===part,throwOnError:true,trust:false,maxSize:8,maxExpand:300});
    }catch{span.textContent=part.slice(1,-1)}
    row.append(span);
  }
  return row;
}
