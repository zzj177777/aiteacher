import {useEffect,useRef,type MutableRefObject} from 'react';

/** A self-contained classroom portrait driven by the same audio meter as Live2D. */
export default function BuiltinTeacher({mouth,speaking}:{mouth:MutableRefObject<number>;speaking:boolean}){
 const lips=useRef<SVGPathElement>(null);
 useEffect(()=>{
  let frame=0;
  function draw(){
   const open=speaking?Math.max(0,Math.min(1,mouth.current)):0;
   lips.current?.setAttribute('d','M111 136 Q120 '+(142-8*open)+' 129 136 Q120 '+(143+15*open)+' 111 136');
   if(speaking)frame=requestAnimationFrame(draw);
  }
  draw();
  return()=>cancelAnimationFrame(frame);
 },[mouth,speaking]);
 return <svg className="builtin-teacher" viewBox="0 0 240 222" role="img" aria-label="林老师动态形象">
  <defs>
   <linearGradient id="teacher-coat" x2=".8" y2="1"><stop stopColor="#a1dbca"/><stop offset="1" stopColor="#519a99"/></linearGradient>
   <linearGradient id="teacher-hair" x2=".3" y2="1"><stop stopColor="#594254"/><stop offset="1" stopColor="#251f36"/></linearGradient>
   <radialGradient id="teacher-blush"><stop stopColor="#ef9782"/><stop offset="1" stopColor="#ffceb0" stopOpacity="0"/></radialGradient>
  </defs>
  <circle cx="120" cy="124" r="96" fill="#b5a9f8" opacity=".16"/>
  <g fill="#ffdda1"><path d="M34 49l3 10 9 3-9 3-3 10-3-10-9-3 9-3Z"/><path d="M208 125l2 7 7 2-7 2-2 7-2-7-7-2 7-2Z"/></g>
  <g className="teacher-head">
   <path fill="url(#teacher-hair)" d="M47 107C37 45 78 8 119 12C161 3 200 43 193 106Q190 141 201 161C180 190 66 192 39 162Q51 143 47 107Z"/>
   <path fill="#edaa90" d="M103 145h34v49h-34z"/>
   <g fill="#ffc5a8"><ellipse cx="63" cy="108" rx="12" ry="16"/><ellipse cx="177" cy="108" rx="12" ry="16"/></g>
   <path fill="#ffd6b8" d="M62 78Q62 30 122 29Q180 31 178 86L174 118C168 151 130 162 120 162S72 150 66 118Z"/>
   <path fill="url(#teacher-hair)" d="M56 96Q37 22 117 18Q182 9 186 98Q152 81 143 49Q128 78 80 85Q95 76 102 63Q80 85 56 96Z"/>
   <path d="M66 61Q84 28 118 30M154 30Q171 41 176 55" fill="none" stroke="#836177" strokeWidth="5" opacity=".45" strokeLinecap="round"/>
   <path d="M167 66l12-7m-8 14 11-6" stroke="#ffc477" strokeWidth="4" strokeLinecap="round"/>
   {[90,150].map(x=><g key={x} transform={'translate('+x+' 0)'}>
    <ellipse cx="0" cy="121" rx="20" ry="11" fill="url(#teacher-blush)" opacity=".7"/>
    <path d="M-11 89Q0 84 11 89" fill="none" stroke="#603843" strokeWidth="3" strokeLinecap="round"/>
    <g className="teacher-eyes"><ellipse cy="105" rx="6" ry="9" fill="#302939"/><circle cx="2" cy="102" r="2.3" fill="white"/></g>
    <circle cy="106" r="22" fill="#fff" fillOpacity=".05" stroke="#423047" strokeWidth="3"/>
    <path d="M-16 104Q-15 96-9 93" stroke="white" strokeWidth="3" fill="none" opacity=".8"/>
   </g>)}
   <path d="M112 105Q120 100 128 105M57 102l11 3m104 0 11-3" stroke="#423047" strokeWidth="3" fill="none"/>
   <path d="M119 114l-3 6 5 1" stroke="#d18e7a" strokeWidth="2" fill="none" strokeLinecap="round"/>
   <path ref={lips} strokeWidth="2.1" stroke="#954e50" fill="#863e49" strokeLinejoin="round"/>
   <g fill="#ffda8a"><circle cx="59" cy="125" r="4"/><circle cx="181" cy="125" r="4"/></g>
  </g>
  <path fill="url(#teacher-coat)" d="M23 223Q28 181 99 171L120 186L141 171Q212 181 217 223Z"/>
  <path fill="#fff9e9" d="M96 163L120 183L144 163L157 174L120 230L83 174Z"/>
  <path fill="#39656b" d="M115 186l-14 30 12-4 7-20 7 20 12 4-14-30z"/>
  <path d="M81 176l-7 16 29 30M159 176l7 16-29 30" fill="none" stroke="#3e8484" strokeWidth="2"/>
  <circle cx="120" cy="186" r="7" fill="#efad55" stroke="#ffdf92" strokeWidth="2"/>
 </svg>;
}
