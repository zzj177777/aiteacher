import {el,button,math} from './learning.js';

const signed=x=>x<0?String(x):'+'+x;
const mul=x=>x<0?'('+x+')':String(x);
const matrix=(a,b,c,d,env='pmatrix')=>'\\begin{'+env+'}'+a+'&'+b+'\\\\'+c+'&'+d+'\\end{'+env+'}';
const hi=x=>'\\textcolor{#6351df}{'+x+'}';
const formula=(kind,[a,b,c,d])=>({
  form:a+'x^2'+signed(b)+'xy'+signed(c)+'y^2',
  det:matrix(a,b,c,d,'vmatrix'),
  vertex:'y='+a+'(x'+signed(-b)+')^2'+signed(c)
})[kind];

function graph([a,h,k]){
  const canvas=el('canvas');
  canvas.width=840;canvas.height=320;
  const p=canvas.getContext('2d');
  const scale=Math.min(26,120/(Math.abs(k)+1));
  const x=t=>420+t*scale, y=t=>160-t*scale;
  function line(x1,y1,x2,y2,color,width=1){
    p.strokeStyle=color;p.lineWidth=width;p.beginPath();p.moveTo(x1,y1);p.lineTo(x2,y2);p.stroke();
  }
  for(let i=-50;i<=50;i++){
    line(x(i),0,x(i),320,i?'#e7e8f5':'#777c96',i?1:2);
    line(0,y(i),840,y(i),i?'#e7e8f5':'#777c96',i?1:2);
  }
  p.setLineDash([7,5]);line(x(h),0,x(h),320,'#da7c35',2);p.setLineDash([]);
  for(let j=0;j<=840;j++)line(j,y(a*((j-420)/scale-h)**2+k),j+1,y(a*((j+1-420)/scale-h)**2+k),'#604be0',4);
  p.fillStyle='#da7c35';p.beginPath();p.arc(x(h),y(k),7,0,Math.PI*2);p.fill();
  p.font='22px system-ui';p.fillText('('+h+', '+k+')',x(h)+12,y(k)-9);
  canvas.setAttribute('aria-label','抛物线顶点 ('+h+','+k+')，'+(a>0?'开口向上':'开口向下'));
  return canvas;
}
function derive(kind,[a,b,c,d]){
  if(kind==='form')return [
    ['把平方项系数放在对角线',matrix(hi(a),'?','?',hi(c))],
    ['两个位置各贡献一次', 'a_{12}=a_{21}=\\frac{'+b+'}{2}='+hi(b/2)],
    ['展开核对交叉项', matrix(a,hi(b/2),hi(b/2),c)+'\\quad ('+b/2+signed(b/2)+')xy='+b+'xy']
  ];
  if(kind==='det')return [
    ['主对角线相乘',matrix(hi(a),b,c,hi(d),'vmatrix')+'\\quad '+mul(a)+'\\times'+mul(d)+'='+a*d],
    ['副对角线相乘',matrix(a,hi(b),hi(c),d,'vmatrix')+'\\quad '+mul(b)+'\\times'+mul(c)+'='+b*c],
    ['主对角线乘积减去副对角线乘积',a*d+'-'+mul(b*c)+'='+hi(a*d-b*c)]
  ];
  return [['让括号内等于零','x'+signed(-b)+'=0\\implies x='+b],['代入得到顶点','('+b+','+c+')'],[a>0?'开口向上，顶点最低':'开口向下，顶点最高','x='+b+'\\quad y_{'+(a>0?'min':'max')+'}='+c]];
}
export function explore(host,lab,record,ask){
  const {kind,values}=lab;
  let v=[...values],at=0;
  const output=el('div','','experiment'), sliders=el('div','','sliders');
  const controls=el('div','','lab-actions');
  const back=button('上一步',()=>{at--;draw()}),next=button('下一步',()=>{at++;draw()},'primary');
  const progress=el('span');
  controls.append(back,progress,next,button('还原原题',()=>{v=[...values];at=0;init();draw()}));
  function init(){
    sliders.replaceChildren();
    const labels={form:['平方项 x²','交叉项 xy','平方项 y²'],vertex:['开口 a','平移 h','平移 k'],det:['左上','右上','左下','右下']}[kind];
    v.forEach((n,i)=>{
      const label=el('label',labels[i]),value=el('b',n),s=el('input');
      s.type='range';s.min=-12;s.max=12;s.value=n;
      s.oninput=()=>{
        if(kind==='vertex'&&!i&&!Number(s.value))s.value=v[i]>0?-1:1;
        v[i]=Number(s.value);value.textContent=v[i];draw();
      };
      label.append(value,s);sliders.append(label);
    });
  }
  function draw(){
    const [why,line]=derive(kind,v)[at];
    output.replaceChildren(math('$'+formula(kind,v)+'$','math'));
    if(kind==='vertex')output.append(graph(v));
    output.append(el('strong',why),math('$'+line+'$','math active'));
    progress.textContent=(at+1)+' / 3';back.disabled=!at;next.disabled=at===2;
  }
  host.replaceChildren(output,controls,sliders,
    button('用当前参数问老师',()=>ask('我在实验中把题目调成了 $'+formula(kind,v)+'$，请解释第 '+(at+1)+' 步。')),
    button('做一道变式',()=>exercise(host,kind,v,record,ask),'primary'));
  init();draw();
}

export function exercise(host,kind,values,record,ask,repeat=false){
  const v=[...values];
  const i=kind==='det'?0:1;
  const candidates=[-7,-6,-4,-3,-2,-1,1,2,3,4,6,7].filter(x=>x!==v[i]);
  if(!repeat)v[i]=candidates[Math.floor(Math.random()*candidates.length)];
  if(kind==='det'&&!v[3])v[3]=2;
  const [a,b,c,d]=v;
  const [question,result,hints]={
    form:['对称矩阵右上角填多少？',b/2,['看看展开时有几项包含 xy。','两个对称位置的和应该等于 '+b+'。']],
    det:['这个行列式等于多少？',a*d-b*c,['分开算两条对角线的乘积。','主对角线乘积为 '+a*d+'，再减去副对角线乘积。']],
    vertex:['顶点的横坐标是多少？',b,['顶点处，平方项应该为零。','让 x'+signed(-b)+' 等于零。']]
  }[kind];
  const expression='$'+formula(kind,v)+'$',input=el('input'),feedback=el('p');
  input.placeholder='输入整数、小数或分数';input.setAttribute('aria-label','变式答案');
  const actions=el('div','','lab-actions');
  let used=0,tries=0;
  const hint=button('给点提示',()=>{
    feedback.textContent=hints[used++];hint.disabled=used===hints.length;
  });
  const submit=button('核对答案',()=>{
    const raw=input.value.trim().replace(/−/g,'-');
    if(!/^[+-]?(?:\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})(?:\/[1-9]\d{0,5})?$/.test(raw)){
      feedback.textContent='请填写数值，例如 -2 或 3/2。';return;
    }
    const [n,den=1]=raw.split('/').map(Number);
    const ok=n/den===result;
    const mark=ok?(used?'提示后答对':tries?'订正后答对':'独立答对'):'答错';
    tries++;
    record(expression+' '+question+' 作答 '+raw+'，'+mark+'，使用提示 '+used+' 次',{kind,values:v,independent:mark==='独立答对',question:expression+' '+question,mark});
    if(!ok){
      feedback.textContent=kind==='form'&&n/den===b?'两个位置都这样填，展开会得到两倍的交叉项。再试一次。':'还差一步。检查符号，或点提示。';
      input.select();return;
    }
    feedback.textContent=mark+'。'+derive(kind,v)[2][0]+'，答案是 '+result+'。';
    input.disabled=true;
    actions.replaceChildren(button('再练一题',()=>exercise(host,kind,v,record,ask),'primary'));
  },'primary');
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit.click()};
  actions.append(hint,submit);
  host.replaceChildren(el('strong',repeat?'错题重练':'迁移练习'),math(expression,'math'),el('p',question),input,actions,feedback,
    button('请老师讲这道题',()=>ask('请结合我的练习记录讲解这道变式 '+expression+' '+question)));
  input.focus();
}
