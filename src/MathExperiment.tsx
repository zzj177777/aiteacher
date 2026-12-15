import {useState} from 'react';

function RowEffects(){
  const [swap,setSwap]=useState(false),[scale,setScale]=useState(1),[multiple,setMultiple]=useState(0);
  const [a,b,c,d]=swap?[3,4,2,-1]:[2,-1,3,4];
  const first=[a*scale,b*scale],second=[c+multiple*first[0],d+multiple*first[1]];
  const determinant=first[0]*second[1]-first[1]*second[0];
  return <div className="math-experiment">
    <strong>试一试 · 哪些操作会改变行列式？</strong>
    <svg viewBox="0 0 300 94" role="img" aria-label={'当前行列式值 '+determinant}>
      <path d="M23 10v74 M148 10v74" stroke="#355d4c" strokeWidth="2"/>
      {[first,second].map((row,i)=>row.map((v,j)=><text key={i+':'+j} textAnchor="middle" x={55+60*j} y={37+i*33} fontSize="20" fill={i?'#266950':'#70548f'}>{v}</text>))}
      <text x={170} y={56} fontSize="22" fill="#24483d">= {determinant}</text>
    </svg>
    <label><input type="checkbox" checked={swap} onChange={e=>setSwap(e.target.checked)}/> ① 交换两行</label>
    <label>② 第一行乘 {scale} <input type="range" min={1} max={4} value={scale} onChange={e=>setScale(+e.target.value)}/></label>
    <label>③ 第二行加上第一行的 {multiple} 倍 <input type="range" min={-3} max={3} value={multiple} onChange={e=>setMultiple(+e.target.value)}/></label>
    <p>原值 11 × {swap?'(−1)':'1'} × {scale} = {determinant}。拖动第三个控件，观察结果。</p>
  </div>;
}

function Vertex(){
  const [h,move]=useState(1),[a,flip]=useState(1);
  const x=150+24*h;
  return <div className="math-experiment">
    <strong>试一试 · 拖动对称轴</strong>
    <svg viewBox="0 0 300 190" aria-label="抛物线及其对称轴" role="img">
      <path d="M8 95H292M150 5V185" stroke="#7a9488"/>
      <g transform={'translate('+x+',95)'}>
        <path d="M0 -90V90" stroke="#a57228" strokeDasharray="5 3"/>
        <path d={'M-72 '+(-216*a)+' Q0 '+(216*a)+' 72 '+(-216*a)} fill="none" stroke="#27674d" strokeWidth="2.5"/>
        <circle r="4" fill="#b74d29"/>
      </g>
    </svg>
    <label>对称轴 x = {h} <input type="range" min={-4} max={4} value={h} onChange={e=>move(+e.target.value)}/></label>
    <label><input type="checkbox" checked={a<0} onChange={e=>flip(e.target.checked?-1:1)}/> 改为开口向下</label>
    <p>y = {a<0?'−':''}{h===0?'x':'(x '+(h>0?'−':'+')+' '+Math.abs(h)+')'}²，顶点为 ({h}, 0)。</p>
  </div>;
}

export default function MathExperiment({point}:{point:string}){
  if(['determinantProperties','determinant2x2','determinantTriangular'].includes(point))return <RowEffects/>;
  if(['vertex','parabola','properties','convert'].includes(point))return <Vertex/>;
  return null;
}
