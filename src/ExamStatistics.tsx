import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowUpRight, BookOpen, ChevronRight, CircleHelp, FileStack, Grid2x2, Layers3,
  MousePointerClick, PieChart, Search, Shapes, Waves, X} from 'lucide-react';
import type {Bank, Paper, Row} from './ExamBank';
import {collect, flows, measure, number, percent, sum, yearOf} from './examStats';
import type {Group,GroupMode,Metric} from './examStats';
import './exam-statistics.css';

type Props={papers:Paper[];graphs:Bank['graphs'];profile:Bank['profile'];open:(row:Row)=>void};
type Selection={title:string;rows:Row[];subtitle?:string};
type Pick=(s:Selection)=>void;
type Segment=ReturnType<typeof flows>[number][number];
const unit=(metric:Metric)=>metric==='count'?'题':'分';
const modes:{id:GroupMode;name:string;heading:string}[]=[
  {id:'kind',name:'题型分布',heading:'题型'},
  {id:'chapter',name:'主章节分值',heading:'主章节'},
  {id:'point',name:'知识点频次',heading:'知识点'},
];

function QuestionSheet({selection,open,close}:{selection:Selection;open:Props['open'];close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  const {title,subtitle,rows}=selection;
  const byPaper=new Map<Paper,Row[]>();
  for(const r of rows){
    if(!byPaper.has(r.p))byPaper.set(r.p,[]);
    byPaper.get(r.p)!.push(r);
  }
  return <dialog className="es-sheet" ref={ref} aria-labelledby="es-sheet-title" onCancel={close}
    onClick={e=>{if(e.target===ref.current)close();}}>
    <div>
      <header><div><small>{subtitle||'关联真题'}</small><h2 id="es-sheet-title">{title}</h2>
        <p>{byPaper.size} 份试卷　·　{rows.length} 题　·　{number(sum(rows))} 分{rows.some(r=>r.i.score===null)&&'（仅已知分值）'}</p></div>
        <button aria-label="关闭题目列表" onClick={close}><X size={18}/></button></header>
      {Array.from(byPaper).sort(([a],[b])=>yearOf(b).localeCompare(yearOf(a))).map(([p,list])=>
        <section key={p.id}><h3>{p.title}</h3>
          {list.map(r=><button key={r.i.id} onClick={()=>open(r)}><span>第 {r.i.label||'?'} 题</span>
            <div><b>{r.i.analysis!.kind}</b><small>{r.i.analysis!.focus}</small></div>
            <strong>{r.i.score??'—'} 分</strong><ChevronRight size={15}/></button>)}
        </section>)}
    </div>
  </dialog>;
}

function Ring({groups,metric,active,highlight,pick}:{groups:Group[];metric:Metric;active:string;highlight:(s:string)=>void;pick:Pick}){
  const total=groups.reduce((n,g)=>n+measure(g.rows,metric),0);
  const current=groups.find(g=>g.name===active);
  let start=0;
  return <section className="es-card es-distribution">
    <div className="es-heading"><h3><PieChart/>章节占比</h3><small>累计{metric==='count'?'题量':'分值'}</small></div>
    <div className="es-wheel">
      <svg viewBox="0 0 180 180" aria-hidden="true">
        <circle cx="90" cy="90" r="73" stroke="#f3f4fa" strokeWidth="21" fill="none"/>
        {groups.map(g=>{
          const weight=measure(g.rows,metric)/(total||1)*100;
          const offset=start;
          start+=weight;
          const gap=weight===100?0:Math.min(.65,weight/5);
          return weight>0&&<circle key={g.name} cx="90" cy="90" r="73" pathLength={100} transform="rotate(-90 90 90)"
            stroke={g.color} strokeWidth={active===g.name?27:21} fill="none" opacity={active&&active!==g.name?0.24:1}
            strokeDasharray={(weight-gap)+' '+(100-weight+gap)} strokeDashoffset={-offset-gap/2}
            onMouseEnter={()=>highlight(g.name)} onMouseLeave={()=>highlight('')} onClick={()=>pick({title:g.name,rows:g.rows})}/>;
        })}
      </svg>
      <div><strong style={{color:current?.color}}>{number(current?measure(current.rows,metric):total)}</strong>
        <small>{current?<>{current.name}<br/>{percent(measure(current.rows,metric),total)}</>:metric==='count'?'总题量 · 题':'总分值 · 分'}</small></div>
    </div>
    <div className="es-legend">{groups.map(g=><button key={g.name} data-hot={g.name===active}
      onMouseEnter={()=>highlight(g.name)} onMouseLeave={()=>highlight('')} onFocus={()=>highlight(g.name)} onBlur={()=>highlight('')}
      onClick={()=>pick({title:g.name,rows:g.rows})}><i style={{background:g.color}}/><span>{g.name}</span>
      <b>{number(measure(g.rows,metric))}</b><small>{percent(measure(g.rows,metric),total)}</small></button>)}</div>
  </section>;
}

function River({groups,years,metric,change,hover,highlight,pick}:{groups:Group[];years:string[];metric:Metric;change:(m:Metric)=>void;
  hover:string;highlight:(s:string)=>void;pick:Pick}){
  const frame=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(600);
  const [tip,setTip]=useState<Segment>();
  useEffect(()=>{
    const ro=new ResizeObserver(entries=>setWidth(entries[0].contentRect.width));
    ro.observe(frame.current!);
    return ()=>ro.disconnect();
  },[]);
  const tight=width<480;
  const inset=tight?27:45;
  const w=Math.max(width,2*inset+(years.length-1)*(tight?68:110));
  const dx=(w-2*inset)/Math.max(1,years.length-1);
  const height=Math.max(260,groups.length*44);
  const chart=flows(groups,years,metric,height);
  const x=(index:number)=>inset+dx*index;
  const active=hover||tip?.group.name||'';
  const selected=groups.find(g=>g.name===active);
  const report=selected?years.map(y=>selected.years.has(y)?number(measure(selected.years.get(y)!,metric)):'—').join(' → '):'';
  const choice=(g:Group)=>pick({title:g.name,rows:g.rows});
  const detail=(s:Segment)=>pick({title:s.group.name,subtitle:s.year+' · 第 '+s.rank+' 位',rows:s.rows});
  const focus=(s:Segment)=>{setTip(s);highlight(s.group.name);};
  const clear=()=>{setTip(undefined);highlight('');};
  const ribbon=(a:Segment,b:Segment,i:number)=>{
    const l=x(i),r=x(i+1),mid=(l+r)/2;
    return 'M'+l+' '+a.y+' C'+mid+' '+a.y+' '+mid+' '+b.y+' '+r+' '+b.y+
      ' V'+(b.y+b.size)+' C'+mid+' '+(b.y+b.size)+' '+mid+' '+(a.y+a.size)+' '+l+' '+(a.y+a.size)+' Z';
  };
  return <section className="es-card es-river">
    <div className="es-heading"><h3><Waves/>{years.length>1?'章节排名变化':'章节分布'}</h3>
      <div className="es-segment">{(['score','count'] as const).map(m=><button key={m} aria-pressed={metric===m}
        disabled={m==='score'&&!groups.some(g=>g.score>0)} onClick={()=>{clear();change(m);}}>{m==='count'?'题量':'分值'}</button>)}</div>
    </div>
    <div ref={frame} className="es-frame">
      {years.length===1?<div className="es-bars">{chart[0].map(s=><button key={s.group.name}
        onMouseEnter={()=>focus(s)} onMouseLeave={clear} onClick={()=>choice(s.group)}>
        <span>{s.group.name}</span><i><i style={{background:s.group.color,width:100*s.value/(chart[0][0].value||1)+'%'}}/></i>
        <b>{number(s.value)} {unit(metric)}</b></button>)}</div>:
      <div className="es-canvas" style={{width:w,height:height+36}} onMouseLeave={clear}>
        <svg width={w} height={height} aria-hidden="true">
          {[...groups].sort((a,b)=>Number(a.name===active)-Number(b.name===active)).map(g=>
            <g key={g.name} fill={g.color} opacity={!active?0.37:active===g.name?0.78:0.085}
              onMouseEnter={()=>{setTip(undefined);highlight(g.name);}} onMouseLeave={clear} onClick={()=>choice(g)}>
              {chart.slice(0,-1).map((col,j)=>{
                const from=col.find(s=>s.group===g)!;
                const to=chart[j+1].find(s=>s.group===g)!;
                if(!from.size||!to.size)return null;
                return <path key={j} d={ribbon(from,to,j)}><title>{g.name} · {from.year} {number(from.value)} {unit(metric)} → {to.year} {number(to.value)} {unit(metric)}</title></path>;
              })}
            </g>)}
        </svg>
        {chart.map((col,j)=><div className="es-column" key={years[j]} style={{left:x(j)}}>
          <span>{tight?years[j].replace(/20(\d\d)/g,'$1'):years[j]}</span>
          {!col[0]?.total&&<small>暂无数据</small>}
          {col.map(s=>s.size>0&&<button key={s.group.name}
            aria-label={s.year+' '+s.group.name+' '+number(s.value)+unit(metric)+'，查看真题'}
            onClick={()=>detail(s)} onMouseEnter={()=>focus(s)} onMouseLeave={clear} onFocus={()=>focus(s)} onBlur={clear}
            style={{top:s.y,height:s.size,background:s.group.color,opacity:!active||s.group.name===active?1:.34}}>
            {s.size>=14&&number(s.value)}</button>)}
        </div>)}
      </div>}
    </div>
    <div className="es-keys">{groups.map(g=><button key={g.name} data-active={active===g.name} onMouseEnter={()=>highlight(g.name)}
      onMouseLeave={clear} onFocus={()=>highlight(g.name)} onBlur={clear} onClick={()=>choice(g)}><i style={{background:g.color}}/>{g.name}</button>)}</div>
    <small className="es-caption" aria-live="polite">{tip?<><b style={{color:tip.group.color}}>{tip.group.name}</b>　{tip.year} · {number(tip.value)} {unit(metric)} · 占 {percent(tip.value,tip.total)} · 第 {tip.rank} 位</>:
      selected&&years.length>1?<><b>{selected.name}</b> {report} {unit(metric)}</>:
      <><MousePointerClick size={14}/>{years.length>1?'按各学年占比从高到低排列，带宽表示占比。点击查看真题。':'点击章节查看关联真题。'}</>}</small>
  </section>;
}

function Heatmap({data,pick}:{data:ReturnType<typeof collect>;pick:Pick}){
  const [mode,setMode]=useState<GroupMode>('kind');
  const [query,setQuery]=useState('');
  const [onlyRepeated,repeat]=useState(false);
  const [sort,sortBy]=useState('coverage');
  const [limit,setLimit]=useState(10);
  const [metric,setMetric]=useState<Metric>('score');
  const {years,kinds,chapters,points,repeated}=data;
  const perPoint=mode==='point';
  const measureBy=perPoint||!data.score?'count':mode==='chapter'?'score':metric;
  const groups=mode==='chapter'?chapters:perPoint?points:onlyRepeated?repeated:kinds;
  const value=(rs:Row[])=>measure(rs,measureBy);
  const filtered=groups.filter(g=>g.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>(sort==='coverage'?b.coverage-a.coverage:0)||value(b.rows)-value(a.rows));
  const max=Math.max(1,...groups.map(g=>Math.max(0,...Array.from(g.years.values(),value))));
  function tile(rows:Row[],g:Group,year:string){
    const amount=value(rows);
    const unknown=measureBy==='score'&&rows.some(r=>r.i.score===null);
    const scale=amount/max;
    const bg=scale>.75?'#6251d9':scale>.55?'#8879ec':scale>.35?'#b4aaf8':scale>.15?'#d6d0fc':'#ece9ff';
    const display=unknown&&!amount?'?':number(amount)+(unknown?'+':'');
    return <td key={year}>{rows.length?<button style={{background:bg,color:scale>.55?'white':'#372a81'}}
      onClick={()=>pick({title:g.name,rows,subtitle:year})}
      aria-label={g.name+' '+year+' '+display+unit(measureBy)+'，查看真题'}>{display}</button>:<span>—</span>}</td>;
  }
  return <section className="es-card es-heat">
    <div className="es-heading"><h3><Grid2x2/>历年考点热力图</h3>
      <div className="es-segment">{modes.map(m=><button key={m.id} aria-pressed={mode===m.id}
        onClick={()=>{setMode(m.id);setQuery('');setLimit(10);}}>{m.name}</button>)}</div>
    </div>
    <div className="es-options">
      <label className="es-search"><Search size={15}/><input aria-label="筛选热力图" placeholder={'搜索'+modes.find(m=>m.id===mode)!.heading} value={query} onChange={e=>{setQuery(e.target.value);setLimit(10);}}/></label>
      <select aria-label="热力图排序" value={sort} onChange={e=>sortBy(e.target.value)}><option value="coverage">按覆盖卷数</option><option value="amount">按累计{measureBy==='score'?'分值':'题量'}</option></select>
      {mode==='kind'&&!!data.score&&<select aria-label="热力图指标" value={metric} onChange={e=>setMetric(e.target.value as Metric)}><option value="score">分值</option><option value="count">题量</option></select>}
      {mode==='kind'&&repeated.length>0&&<label><input type="checkbox" checked={onlyRepeated} onChange={e=>repeat(e.target.checked)}/>每卷都考</label>}
      <small>低 <i/><i/><i/><i/><i/> 高</small>
    </div>
    {filtered.length?<div className="es-table"><table><thead><tr><th>{modes.find(m=>m.id===mode)!.heading} · {filtered.length}</th>
      {years.map(y=><th key={y}><span className="es-full-year">{y}</span><span className="es-short-year">{y.replace(/20(\d\d)/g,'$1')}</span></th>)}<th>合计 / {unit(measureBy)}</th><th>覆盖试卷</th></tr></thead>
      <tbody>{filtered.slice(0,limit).map(g=><tr key={g.name}>
        <th><button onClick={()=>pick({title:g.name,rows:g.rows})}>{g.name}<ChevronRight size={13}/></button>
        <small>{number(value(g.rows))} {unit(measureBy)} · {g.coverage} 份卷</small></th>
        {years.map(y=>tile(g.years.get(y)||[],g,y))}
        <td><b>{number(value(g.rows))}{measureBy==='score'&&g.rows.some(r=>r.i.score===null)?'+':''}</b></td>
        <td>{g.coverage} 份</td>
      </tr>)}</tbody></table></div>:<p className="es-empty">{perPoint&&!points.length?'当前题目尚未关联图谱知识点。':'没有匹配项，试试其他关键词或筛选条件。'}</p>}
    <div className="es-foot"><small>{perPoint?'同题同一知识点只计一次，一道题可涉及多个知识点。':'按每道题的主类别统计，点击色块查看对应学年的原题。'}
      {measureBy==='score'&&!!data.unknown&&'“?” 表示分值待定，“+” 表示仅计已知分值。'}</small>
      {filtered.length>10&&<button onClick={()=>setLimit(limit===10?filtered.length:10)}>{limit===10?'展开全部 '+filtered.length+' 项':'收起'}</button>}</div>
  </section>;
}

export default function ExamStatistics({papers,graphs,profile,open}:Props){
  const [approved,restrict]=useState(false);
  const [metric,setMetric]=useState<Metric>('score');
  const [hover,setHover]=useState('');
  const [selection,pick]=useState<Selection>();
  const data=useMemo(()=>collect(papers,graphs,approved),[papers,graphs,approved]);
  const {chapters,repeated,rows,score,kinds,unknown,years}=data;
  const repeatedRows=repeated.flatMap(g=>g.rows);
  const repeatedScore=sum(repeatedRows);
  const actual=score?metric:'count';
  const all=papers.reduce((n,p)=>n+p.items.length,0);
  const review=rows.filter(({i})=>i.analysis?.answer&&i.check?.status!=='conflict'&&(!i.missing.length&&!i.analysis.missing.length)
    &&(i.approved||i.analysis.confidence!=='低')&&profile.some(t=>t.graph_id===i.graph&&['needs_practice','uncertain'].includes(t.status)&&
      [i.analysis!.main,...i.analysis!.steps.map(s=>s.point)].includes(t.point_id)));
  const scope=Array.from(new Set(papers.map(p=>p.subject)));
  const ready=papers.length>1&&!!repeatedRows.length;
  const lead=ready?repeatedRows:chapters[0]?.rows||[];
  const share=score?percent(sum(lead),score):percent(lead.length,rows.length);
  const leadLabel=ready?'每卷都考的题型':chapters[0]?.name||'主章节';
  const byScore=!!score;
  const chartGroups=chapters.length<=8?chapters:[...chapters.slice(0,7),{
    name:'其他章节',color:'#949eb6',rows:chapters.slice(7).flatMap(g=>g.rows),
    years:new Map(years.map(y=>[y,chapters.slice(7).flatMap(g=>g.years.get(y)||[])])),
    score:sum(chapters.slice(7).flatMap(g=>g.rows)),coverage:0,
  }];
  const select=(s:Selection)=>{setHover('');pick(s);};
  return <div className="es-dashboard">
    <div className="es-title">
      <h2>{scope.length===1?scope[0]+' · ':''}历年统计</h2>
      <span>{papers.length} 份试卷</span>
      <label><input type="checkbox" checked={approved} onChange={e=>{restrict(e.target.checked);setHover('');}}/>只看人工审核通过的题</label>
    </div>
    {!rows.length?<section className="es-card es-empty"><FileStack size={30}/><h3>{approved?'当前范围还没有人工审核通过的题目':'当前范围还没有分析结果'}</h3>
      {approved?<button onClick={()=>restrict(false)}>查看全部分析</button>:<p>完成逐题分析后，这里会展示章节占比和考点分布。</p>}</section>:
    <>
      <div className="es-metrics">
        <button className="es-feature" onClick={()=>select({title:leadLabel,rows:lead,subtitle:ready?repeated.length+' 类 · 覆盖全部 '+papers.length+' 份试卷':'累计占比最高的主章节'})}>
          <svg viewBox="0 0 320 120" preserveAspectRatio="none" aria-hidden="true">{Array.from({length:23},(_,n)=>
            <path key={n} d={'M50 '+(140+n*2)+' C170 '+(110-n*5)+' 205 '+(5+n*7)+' 350 '+(-10+n*2)}/>)}</svg>
          <span>{ready?'每卷都考的题型':leadLabel} · {byScore?'分值':'题量'}占比</span><ArrowUpRight size={18}/>
          <strong>{share}</strong>
          <small>{ready?repeated.length+' 类题型':'占比最高的章节'}　·　{lead.length} 题{byScore?'　·　'+number(ready?repeatedScore:sum(lead))+' 分':''}</small>
        </button>
        <div className="es-facts">
          <div><span><FileStack/>统计题量</span><strong>{rows.length}<em> 题</em></strong><small>题库共 {all} 题</small></div>
          <div><span><Layers3/>累计分值</span><strong>{number(score)}<em> 分</em></strong>
            <small>{unknown?unknown+' 题分值待定':'来自 '+papers.length+' 份试卷'}</small></div>
          <div><span><Shapes/>覆盖题型</span><strong>{kinds.length}<em> 类</em></strong><small>涉及 {chapters.length} 个主章节</small></div>
        </div>
      </div>
      {review.length>0&&<button className="es-review" onClick={()=>select({title:'建议复习',rows:review,subtitle:'根据学习档案中的作答记录'})}>
        <BookOpen size={16}/>有 {review.length} 道题涉及需要复习的知识点 <ChevronRight size={15}/></button>}
      <div className="es-charts">
        <River groups={chartGroups} years={years} metric={actual} change={setMetric} hover={hover} highlight={setHover} pick={select}/>
        <Ring groups={chartGroups} metric={actual} active={hover} highlight={setHover} pick={select}/>
      </div>
      <Heatmap data={data} pick={select}/>
      <small className="es-note"><CircleHelp size={14}/>{!approved&&'统计包含待核对的分析。'}{unknown>0&&'占比按已知分值计算。'}仅统计所选试卷的已分析题目，历年频次不能预测下次考试。</small>
    </>}
    {selection&&<QuestionSheet selection={selection} close={()=>pick(undefined)} open={open}/>}
  </div>;
}
