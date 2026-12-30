import {useState} from 'react';
import RichText from './RichText';
import './matrix-demo.css';

type Cells=string[][];
type Frame={label:string;values:Cells;source:number|null;target:number|null};
type Sample={value:string|null;rank:number;det:string|null;frames:Frame[];
  minor:{rows:number[];cols:number[];value:string}|null};
type Derivation={steps:{title:string;note:string;formulas:string[]}[]};
export type MatrixData=Derivation|NumericDemo;
type NumericDemo={method?:"reduce"|"expand"|"minor"|"diagonal";diagonals?:{cols:number[];sign:number;value:string}[];parameter:string;original:Cells;start:number;cases:Sample[];
  expansion:{byRow?:boolean;formula:string;col:number;terms:{row:number;col?:number;value?:string;coefficient:string;minor:string}[]}|null};

function Matrix({cells,mark,det=false}:{cells:Cells;mark?:(r:number,c:number)=>string;det?:boolean}){
 return <table aria-label={det?'子式':'演示矩阵'} className={det?'mx-grid mx-det':'mx-grid'}><tbody>
  {cells.map((row,r)=><tr key={r}>{row.map((v,c)=>
   <td key={c} className={mark?.(r,c)}><RichText text={'$'+v+'$'}/></td>)}</tr>)}
 </tbody></table>;
}

type Props={data:MatrixData;title:string;onDraft?:(text:string)=>boolean};

export default function MatrixDemo({data,title,onDraft}:Props){
 if('steps' in data)return <OriginalSteps steps={data.steps} onDraft={onDraft}/>;
 return <NumericSteps data={data} title={title} onDraft={onDraft}/>;
}

function OriginalSteps({steps,onDraft}:Derivation&Pick<Props,'onDraft'>){
 const [index,move]=useState(0),[error,warn]=useState('');
 const step=steps[index],last=index===steps.length-1;
 function ask(){
  const draft='在「原题推导」中，我看到第 '+(index+1)+' 步「'+step.title+'」，当前数据为'+step.formulas.map(f=>'$'+f+'$').join('，')+'。请讲清这一步的依据。';
  warn(onDraft?.(draft)?'':'输入框空间不足，请精简后再试。');
 }
 return <section className="mx-demo mx-proof" data-index={index} aria-label="矩阵运算演示">
  <header><strong>原题推导</strong><small>第 {index+1} / {steps.length} 步</small></header>
  <progress max={steps.length} value={index+1} aria-label="推导进度"/>
  <div className="mx-lesson">
   <div className="mx-controls">
    <button type="button" disabled={!index} onClick={()=>move(index-1)}>上一步</button>
    <button type="button" disabled={!index} onClick={()=>move(0)}>复位</button>
    <button type="button" disabled={last} onClick={()=>move(index+1)}>下一步</button>
   </div>
   <div aria-live="polite" aria-atomic="true" className="mx-proof-body">
    <strong>{step.title}</strong>
    <div>{step.note}</div>
    {step.formulas.map((f,i)=><div key={index+'-'+i} className="mx-equation"><RichText text={'$'+f+'$'}/></div>)}
   </div>
   {error&&<small role="alert">{error}</small>}
  </div>
  {onDraft&&<footer><button type="button" onClick={ask}>带入提问</button></footer>}
 </section>;
}

function NumericSteps({data,title,onDraft}:Omit<Props,'data'>&{data:NumericDemo}){
 const {parameter,original,expansion,cases}=data;
 const [sample,choose]=useState(data.start),[index,move]=useState(0);
 const [mode,show]=useState(data.method??(expansion?'expand':'reduce'));
 const [error,warn]=useState('');
 const selected=cases[sample],{frames,rank,minor,det,value}=selected;
 const diagonals=data.diagonals??[],diagonal=diagonals[index-1];
 const count=mode==='diagonal'?diagonals.length+2:mode==='expand'?(expansion?.terms.length??0)+2:mode==='minor'?(minor?3:2):frames.length+1;
 const last=index===count-1;
 const frame=frames[Math.min(index,frames.length-1)];
 const part=expansion?.terms[index-1],col=part?.col??expansion?.col??0;
 const direction='第 '+((expansion?.col??0)+1)+(expansion?.byRow?' 行':' 列');
 const swaps=frames.slice(0,index+1).filter(f=>f.label.includes('leftrightarrow')).length;
 const diag=frame.values.map((r,i)=>'('+r[i]+')').join(' × ');
 function change(next:typeof mode){show(next);move(0);warn('')}
 const numbers=(xs:number[])=>xs.map(x=>x+1).join('、');
 const suffix=parameter?parameter+' = '+value+' 时，':'';
 const reading=suffix+(det!==null?'行列式 = '+det+'，':'')+'秩 = '+rank;
 function reset(n:number){choose(n);move(0);warn('');}
 function ask(){
  const step=mode==='diagonal'?'对角线法':mode==='reduce'?frame.label:mode==='expand'?'沿'+direction+'展开':'验证非零子式';
  const draft='在「'+title+'」中，当前数据为'+reading+'。我在看第 '+(index+1)+' 步「'+step+'」，请再解释这一步的依据。';
  if(!onDraft?.(draft))warn('输入框空间不足，请精简后再试。');
 }
 return <section className="mx-demo" data-method={mode} data-index={index} aria-label="矩阵运算演示">
  <header><strong>{title}</strong><small>精确计算 · SymPy</small></header>
  <div className="mx-tabs">
   {expansion&&<button type="button" aria-pressed={mode==='expand'} onClick={()=>change('expand')}>行列式展开</button>}
   {diagonals.length>0&&<button type="button" aria-pressed={mode==='diagonal'} onClick={()=>change('diagonal')}>对角线法</button>}
   <button type="button" aria-pressed={mode==='minor'} onClick={()=>change('minor')}>非零子式</button>
   <button type="button" aria-pressed={mode==='reduce'} onClick={()=>change('reduce')}>逐步消元</button>
  </div>
  {parameter&&mode!=="expand"&&mode!=="diagonal"&&<div className="mx-samples"><span>代入 {parameter}</span>
    {cases.map((s,n)=><button type="button" key={n} aria-label={parameter+' = '+s.value} aria-pressed={sample===n} onClick={()=>reset(n)}>{s.value}</button>)}
  </div>}
  <div className="mx-lesson">
   <div className="mx-progress" aria-live="polite">第 {index+1} / {count} 步　{mode==='diagonal'?'对角线法':mode==='expand'?'沿'+direction+'展开':mode==='reduce'?'逐步消元':'验证非零子式'}</div>
   {mode==='diagonal'&&expansion&&<>
    <div className="mx-pair"><Matrix cells={original} det mark={(r,c)=>diagonal?.cols[r]===c?(diagonal.sign>0?'mx-keep':'mx-source'):''}/></div>
    {!index&&<div>先算从左上到右下的乘积，再减去反向乘积。{original.length===3?'越过边界时从另一侧接着取。':''}</div>}
    {diagonal&&<div>{diagonal.sign>0?'加上':'减去'}高亮元素的乘积　<RichText text={'$'+(diagonal.sign<0?'-':'')+diagonal.cols.map((c,r)=>'('+original[r][c]+')').join('\\cdot ')+'='+diagonal.value+'$'}/></div>}
    {last&&<RichText text={'$\\det A='+diagonals.map(d=>'('+d.value+')').join('+')+'='+expansion.formula+'$'}/>}
   </>}
   {mode==='expand'&&expansion&&<>
    <div className="mx-pair">
     <Matrix cells={original} mark={(r,c)=>part?(r===part.row&&c===col?'mx-key':r===part.row||c===col?'mx-cut':'mx-keep'):
       (expansion.byRow?r:c)===expansion.col?'mx-source':''}/>
     {part&&<><span>→</span><Matrix det cells={original.filter((_,r)=>r!==part.row).map(row=>row.filter((_,c)=>c!==col))}/></>}
    </div>
    {!index&&<div>观察高亮的{direction}，有 {expansion.terms.length} 个非零项。系数为零的项可以跳过。</div>}
    {part&&<><div>取第 {part.row+1} 行、第 {col+1} 列的元素，划去所在行和列。余子式为 <RichText text={'$'+part.minor+'$'}/>。</div>
     <div>本项　<RichText text={'$('+part.coefficient+')\\cdot(-1)^{'+(part.row+1)+'+'+(col+1)+'}\\cdot('+part.minor+')'+(part.value?'='+part.value:'')+'$'}/></div></>}
    {last&&<strong>{expansion.terms.length?'合并各项':'所选行或列全为零'}　<RichText text={'$\\det A='+(expansion.terms.length>1&&expansion.terms.every(t=>t.value)?expansion.terms.map(t=>'('+t.value+')').join('+')+'=':'')+expansion.formula+'$'}/></strong>}
   </>}
   {mode==='minor'&&<>
    <div className="mx-pair">
      <Matrix cells={frames[0].values} mark={(r,c)=>minor?.rows.includes(r)&&minor.cols.includes(c)?'mx-keep':'mx-cut'}/>
      {minor&&index>0&&<><span>→</span><Matrix det cells={minor.rows.map(r=>minor.cols.map(c=>frames[0].values[r][c]))}/><b>= {minor.value}</b></>}
    </div>
    {!index?<div>先观察矩阵，寻找非零子式。</div>:minor?<div>取第 {numbers(minor.rows)} 行、第 {numbers(minor.cols)} 列。这个 {rank} 阶子式非零，说明秩至少为 {rank}。</div>:<div>每个元素都为零，所以秩为零。</div>}
    {last&&minor&&<strong>{rank===Math.min(original.length,original[0].length)?'已达到矩阵能有的最大秩。':
      det==='0'&&rank===original.length-1?'整个行列式为零，秩至多为 '+rank+'。上下界相同，秩恰为 '+rank+'。':'切换到逐步消元，数阶梯形矩阵的非零行，核对秩的上界。'}</strong>}
   </>}
   {mode==='reduce'&&<>
    <div className="mx-pair">
     <Matrix cells={frame.values} mark={r=>r===frame.target?'mx-keep':r===frame.source?'mx-source':''}/>
     {!last&&<div><RichText text={frame.label}/></div>}
    </div>
    {!last?<div>{!index?'寻找主元，用行变换消去主元下方的元素。':frame.label.includes('leftrightarrow')?'交换两行，行列式变号，秩不变。':'将紫色行的倍数加到绿色行，秩和行列式都不变。'}</div>:
     <div>已化为阶梯形，非零行共 {rank} 行，所以秩为 {rank}。
      {det!==null&&<div>换行 {swaps} 次，原行列式 = {swaps%2?'−':''}{diag} = {det}。</div>}</div>}
   </>}
   <div className="mx-controls"><button type="button" disabled={!index} onClick={()=>move(index-1)}>上一步</button>
     <button type="button" onClick={()=>move(0)}>复位</button>
     <button type="button" disabled={last} onClick={()=>move(index+1)}>下一步</button></div>
  </div>
  {onDraft&&<footer><button type="button" onClick={ask}>带入提问</button></footer>}
  {error&&<small role="alert">{error}</small>}
 </section>;
}
