import type {Bank,Paper,Row} from './ExamBank';

export type GroupMode='chapter'|'kind'|'point';
export type Metric='score'|'count';
export interface Group {
  name:string;
  rows:Row[];
  years:Map<string,Row[]>;
  coverage:number;
  score:number;
  color:string;
}
export const colors=['#6657e8','#13ac9b','#458bee','#f59b42','#e76992','#9b6de6','#4f879a','#809b4b'];
export const yearOf=(p:Paper)=>p.year?.replace(/[—–至]/g,'-')||'学年待定';
export const sum=(rows:Row[])=>rows.reduce((s,r)=>s+(r.i.score??0),0);
export const measure=(rows:Row[],metric:Metric)=>metric==='score'?sum(rows):rows.length;
export const number=(n:number)=>Number(n.toFixed(2)).toLocaleString('zh-CN');
export const percent=(n:number,total:number)=>total?number(n/total*100)+'%':'—';

export function groupRows(rows:Row[],mode:GroupMode,graphs:Bank['graphs']):Group[]{
  const buckets=new Map<string,Row[]>();
  for(const row of rows){
    const a=row.i.analysis!;
    const keys=mode==='point'
      ? [a.main,...a.supporting,...a.steps.map(s=>s.point)].filter(Boolean).map(k=>graphs[row.i.graph]?.[k]||k)
      : [a[mode]];
    // Multiple solution steps may use the same point. Count that question just once per point.
    for(const key of new Set(keys)){
      if(!buckets.has(key))buckets.set(key,[]);
      buckets.get(key)!.push(row);
    }
  }
  return Array.from(buckets,([name,items])=>{
    const years=new Map<string,Row[]>();
    for(const row of items){
      const year=yearOf(row.p);
      if(!years.has(year))years.set(year,[]);
      years.get(year)!.push(row);
    }
    return {name,rows:items,years,coverage:new Set(items.map(r=>r.p.id)).size,score:sum(items),color:''};
  }).sort((a,b)=>b.score-a.score||b.rows.length-a.rows.length||a.name.localeCompare(b.name,'zh'))
    .map((group,n)=>({...group,color:colors[n%colors.length]}));
}

export function collect(papers:Paper[],graphs:Bank['graphs'],approved:boolean){
  const rows=papers.flatMap(p=>p.items.filter(i=>i.analysis&&(!approved||i.approved)).map(i=>({p,i})));
  const years=Array.from(new Set(papers.map(yearOf))).sort((a,b)=>a.localeCompare(b,'zh',{numeric:true}));
  const chapters=groupRows(rows,'chapter',graphs);
  const kinds=groupRows(rows,'kind',graphs);
  const points=groupRows(rows,'point',graphs);
  const repeated=papers.length>1?kinds.filter(g=>g.coverage===papers.length):[];
  return {rows,years,chapters,kinds,points,repeated,score:sum(rows),unknown:rows.filter(r=>r.i.score===null).length};
}

// Keep distant years on the same scale. Areas encode share within the year, not a
// transfer of questions between years. Order each column independently by rank.
export function flows(groups:Group[],years:string[],metric:Metric,height:number){
  const gap=6;
  return years.map(year=>{
    const column=groups.map(group=>{
      const rows=group.years.get(year)||[];
      return {group,year,rows,value:measure(rows,metric)};
    }).sort((a,b)=>b.value-a.value);
    const total=column.reduce((t,d)=>t+d.value,0);
    const active=column.filter(d=>d.value>0).length;
    const space=height-gap*(active-1);
    let y=0,rank=1;
    return column.map((d,index)=>{
      const size=total?space*d.value/total:0;
      if(index&&column[index-1].value!==d.value)rank=index+1;
      const segment={...d,rank,total,y,size};
      y+=size+(size?gap:0);
      return segment;
    });
  });
}
