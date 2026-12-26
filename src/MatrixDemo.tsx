import {useState} from 'react';
import RichText from './RichText';
import './matrix-demo.css';

type Cells=string[][];
type Frame={label:string;values:Cells;source:number|null;target:number|null};
type Sample={value:string|null;rank:number;det:string|null;frames:Frame[];
  minor:{rows:number[];cols:number[];value:string}|null};
export type MatrixData={parameter:string;original:Cells;start:number;cases:Sample[];
  expansion:{formula:string;col:number;terms:{row:number;coefficient:string;minor:string}[]}|null};

function Matrix({cells,mark,det=false}:{cells:Cells;mark?:(r:number,c:number)=>string;det?:boolean}){
 return <table aria-label={det?'子式':'演示矩阵'} className={det?'mx-grid mx-det':'mx-grid'}><tbody>
  {cells.map((row,r)=><tr key={r}>{row.map((v,c)=>
   <td key={c} className={mark?.(r,c)}><RichText text={'$'+v+'$'}/></td>)}</tr>)}
 </tbody></table>;
}

export default function MatrixDemo({data,title,onDraft}:{data:MatrixData;title:string;onDraft?:(text:string)=>boolean}){
 const {parameter,original,expansion,cases}=data;
 const [sample,choose]=useState(data.start),[index,move]=useState(0);
 const [mode,show]=useState(expansion?'expand':'reduce');
 const [term,pick]=useState(0),[error,warn]=useState('');
 const selected=cases[sample],{frames,rank,minor,det,value}=selected;
 const frame=frames[index],last=index===frames.length-1;
 const part=expansion?.terms[term],col=expansion?.col??0;
 const numbers=(xs:number[])=>xs.map(x=>x+1).join('、');
 const suffix=parameter?parameter+' = '+value+' 时，':'';
 const reading=suffix+(det!==null?'行列式 = '+det+'，':'')+'秩 = '+rank;
 function reset(n:number){choose(n);move(0);warn('');}
 function ask(){
  const step=mode==='reduce'?frame.label:mode==='expand'?'沿第 '+(col+1)+' 列展开':'验证非零子式';
  const draft='在「'+title+'」中，当前数据为'+reading+'。我在看「'+step+'」，请再解释这一步的依据。';
  if(!onDraft?.(draft))warn('输入框空间不足，请精简后再试。');
 }
 return <section className="mx-demo" aria-label="矩阵运算演示">
  <header><strong>{title}</strong><small>精确计算 · SymPy</small></header>
  <div className="mx-tabs">
   {expansion&&<button type="button" aria-pressed={mode==='expand'} onClick={()=>show('expand')}>行列式展开</button>}
   <button type="button" aria-pressed={mode==='minor'} onClick={()=>show('minor')}>非零子式</button>
   <button type="button" aria-pressed={mode==='reduce'} onClick={()=>show('reduce')}>逐步消元</button>
  </div>
  {parameter&&<div className="mx-samples"><span>代入 {parameter}</span>
    {cases.map((s,n)=><button type="button" key={n} aria-label={parameter+' = '+s.value} aria-pressed={sample===n} onClick={()=>reset(n)}>{s.value}</button>)}
  </div>}
  <div className="mx-lesson">
   {mode==='expand'&&expansion&&<>
    <div className="mx-pair">
     <Matrix cells={original} mark={(r,c)=>r===part?.row&&c===col?'mx-key':r===part?.row||c===col?'mx-cut':'mx-keep'}/>
     {part&&<><span>→</span><Matrix det cells={original.filter((_,r)=>r!==part.row).map(row=>row.filter((_,c)=>c!==col))}/></>}
    </div>
    <div>沿第 {col+1} 列展开。{part?'划去所选元素的行和列，留下它的余子式。':'整列为零，行列式为零。'}</div>
    {expansion.terms.length>1&&<div className="mx-samples"><span>选择非零项</span>{expansion.terms.map((t,n)=>
     <button type="button" key={t.row} aria-pressed={term===n} onClick={()=>pick(n)}>第 {t.row+1} 行</button>)}</div>}
    {part&&<div>本项为 <RichText text={'$('+part.coefficient+')\\cdot(-1)^{'+(part.row+1)+'+'+(col+1)+'}\\cdot('+part.minor+')$'}/></div>}
    <strong>各项之和　<RichText text={'$\\det A='+expansion.formula+'$'}/></strong>
   </>}
   {mode==='minor'&&<>
    <div className="mx-pair">
      <Matrix cells={frames[0].values} mark={(r,c)=>minor?.rows.includes(r)&&minor.cols.includes(c)?'mx-keep':'mx-cut'}/>
      {minor&&<><span>→</span><Matrix det cells={minor.rows.map(r=>minor.cols.map(c=>frames[0].values[r][c]))}/><b>= {minor.value}</b></>}
    </div>
    {minor?<div>取第 {numbers(minor.rows)} 行、第 {numbers(minor.cols)} 列。这个 {rank} 阶子式非零，说明秩至少为 {rank}。</div>:<div>每个元素都为零，所以秩为零。</div>}
    {minor&&<strong>{rank===Math.min(original.length,original[0].length)?'已达到矩阵能有的最大秩。':
      det==='0'&&rank===original.length-1?'整个行列式为零，秩至多为 '+rank+'。上下界相同，秩恰为 '+rank+'。':'切换到逐步消元，数阶梯形矩阵的非零行，核对秩的上界。'}</strong>}
   </>}
   {mode==='reduce'&&<>
    <div className="mx-pair">
     <Matrix cells={frame.values} mark={r=>r===frame.target?'mx-keep':r===frame.source?'mx-source':''}/>
     <div><small>第 {index} / {frames.length-1} 步</small><div><RichText text={frame.label}/></div></div>
    </div>
    <div>{last?'已化为阶梯形，非零行共 '+rank+' 行，所以秩为 '+rank+'。':'行交换和倍加不改变秩。下一步　'}{!last&&<RichText text={frames[index+1].label}/>}</div>
    <div className="mx-controls"><button type="button" disabled={!index} onClick={()=>move(index-1)}>上一步</button>
     <button type="button" onClick={()=>move(0)}>复位</button>
     <button type="button" disabled={last} onClick={()=>move(index+1)}>下一步消元 →</button></div>
   </>}
  </div>
  <footer><strong aria-live="polite">{reading}</strong>{onDraft&&<button type="button" onClick={ask}>带入提问</button>}</footer>
  {error&&<small role="alert">{error}</small>}
 </section>;
}
