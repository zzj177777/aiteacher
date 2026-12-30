import {el,button,save} from './learning.js';

const digit='零一二三四五六七八九';
const numeric=/^-?\d{1,5}(?:\.\d{1,5}|\/[1-9]\d{0,4})?$/;
function normalize(text){
  return text.normalize('NFKC').replace(/[零一二三四五六七八九]/g,c=>digit.indexOf(c))
    .replace(/[两]/g,'2').replace(/[负−]/g,'-').replace(/点(?=\d)/g,'.')
    .replace(/(\d?)十(\d?)/g,(_,a,b)=>String(Number(a||1)*10+Number(b||0)))
    .replace(/(\d+)分之(\d+)/g,'$2/$1').replace(/\s*([./-])\s*/g,'$1').trim();
}
function numbers(raw,n){
  const text=raw.replace(/^[\s,:、。;]+|[\s,:、。;]+$/g,'');
  const values=text.split(/[\s,、和与;。]+/);
  if(values.length===n&&values.every(v=>numeric.test(v)))return values;
  if(n>1&&text.length===n&&/^\d+$/.test(text))return [...text];
  return null;
}

export function command(raw,rows,cols,selected){
  const s=normalize(raw).replace(/[。!?.，,]+$/,'').replace(/^(?:请)?(?:帮我)?(?:把)?/,'');
  if(/^(?:提交|提交答案|提交矩阵|确认提交)$/.test(s))return {submit:true};
  if(/^(清空|清空矩阵|全部清空|重新填写)$/.test(s))return {clear:true};
  if(/^(撤销|撤回|撤销上一步)$/.test(s))return {undo:true};
  const text=s.replace(/左上角?/g,'1行1列').replace(/右上角?/g,'1行'+cols+'列')
    .replace(/左下角?/g,rows+'行1列').replace(/右下角?/g,rows+'行'+cols+'列')
    .replace(/第\s*(?=\d)/g,',').replace(/(\d)\s*([行列])/g,'$1$2');
  const labels=[...text.matchAll(/(\d+)行(?:\s*[,、]?\s*(\d+)列)?/g)];
  const edits=[];
  if(labels.length){
    if(!/^(?:我写的|我的)?(?:答案|矩阵)?(?:是|为|填|写)?[\s:,]*$/.test(text.slice(0,labels[0].index)))return null;
    for(const [i,m] of labels.entries()){
      const r=Number(m[1])-1,c=m[2]?Number(m[2])-1:0;
      const value=text.slice(m.index+m[0].length,labels[i+1]?.index)
        .replace(/^[\s:,、]*(?:改成|改为|改到|填入|填上|写成|写上|是|为|填|写)?/,'');
      const values=numbers(value,m[2]?1:cols);
      if(r<0||c<0||r>=rows||c>=cols||!values){
        return /为什么|怎么|对吗|多少|如何|解释|提示/.test(raw)?null:{invalid:true};
      }
      values.forEach((v,j)=>edits.push([r*cols+c+j,v]));
    }
  }else{
    const groups=text.split(/[\s,、;。]+/);
    const values=groups.length===rows&&groups.every(g=>numbers(g,cols))
      ?groups.flatMap(g=>numbers(g,cols)):numbers(text,rows*cols);
    if(values)values.forEach((v,i)=>edits.push([i,v]));
    else if(numeric.test(text)&&selected>=0)edits.push([selected,text]);
    else if(/^[\d\s,、;。./-]+$/.test(text))return {invalid:true};
    else return null;
  }
  return {edits};
}

function shape(step){
  if(step?.action!=='提问')return null;
  if(step.matrix_size)return step.matrix_size;
  if(step.question?.kind&&step.question.kind!=='auto')return null;
  const text=step.title+' '+step.speech;
  if(!/写出|填出|填写|写成|写一次|给出|矩阵是|矩阵为|独立写/.test(text))return null;
  if(/只填|只写|哪个位置|第.行第.列|右上角|左下角|几个元素/.test(text))return null;
  const size=normalize(text).match(/([234])阶|([234])\s*[×x乘]\s*([234])/);
  if(size&&text.includes('矩阵'))return size[1]?[+size[1],+size[1]]:[+size[2],+size[3]];
  if(/对称矩阵/.test(text)){
    const board=step.board.join(' ');
    if(/x_?\{?3|z\^?2|三元/.test(board))return [3,3];
    if(/xy|x_?\{?1.*x_?\{?2|二元/.test(board))return [2,2];
  }
  return null;
}

export function matrixAnswer(engine,send){
  const host=el('section','','matrix-answer');
  host.hidden=true;
  document.getElementById('board').after(host);
  const mic=document.getElementById('mic');
  const voice=button('语音填数',()=>mic.click(),'matrix-voice');
  const syncMic=()=>{
    voice.disabled=mic.disabled;
    voice.textContent=mic.getAttribute('aria-pressed')==='true'?'关闭麦克风':'语音填数';
  };
  new MutationObserver(syncMic).observe(mic,{attributes:true,attributeFilter:['aria-pressed','disabled']});
  syncMic();
  const hint=el('p','','matrix-hint');
  hint.setAttribute('role','status');
  let step,rows,cols,inputs=[],selected=-1,previous;
  function message(text){hint.textContent=text}
  function persist(){
    step.draft=inputs.map(e=>e.value);save(engine.data);
  }
  function update(values){
    previous=inputs.map(e=>e.value);
    inputs.forEach((input,i)=>{input.value=values[i];input.removeAttribute('aria-invalid')});
    persist();
  }
  function submit(){
    if(host.hidden)return;
    const cells=inputs.map(e=>normalize(e.value));
    const invalid=cells.findIndex(v=>!numeric.test(v));
    if(invalid>=0){
      inputs[invalid].focus();inputs[invalid].setAttribute('aria-invalid','true');
      message('请填完整，支持整数、小数和分数，例如 -2 或 3/2。');return;
    }
    const matrix=Array.from({length:rows},(_,r)=>'['+cells.slice(r*cols,(r+1)*cols).join(',')+']');
    engine.focus=null;
    send('['+matrix.join(',')+']');
  }
  function apply(op){
    if(op.submit){submit();return}
    if(op.invalid){message('没听清，未改动。请说「第一行，二，三」或「右上角改成三」。');return}
    if(op.undo){
      if(previous){update(previous);message('已撤销上一次填写。')}
      else message('暂无可撤销的填写。');
      return;
    }
    const next=inputs.map(i=>i.value);
    if(op.clear)next.fill('');
    else for(const [i,v] of op.edits)next[i]=v;
    update(next);
    message(next.every(v=>numeric.test(v))?'请核对，确认后点击或说「提交答案」。':'已填 '+next.filter(Boolean).length+' / '+next.length+' 格，可继续输入。');
  }
  engine.voiceInput=raw=>{
    if(host.hidden)return false;
    const op=command(raw,rows,cols,selected);
    if(!op)return false;
    if(engine.state==='listening')engine.set('waiting',step.speech);
    apply(op);return true;
  };
  function build(){
    selected=-1;previous=null;
    const grid=el('div','','matrix-cells');
    grid.style.gridTemplateColumns='repeat('+cols+', minmax(0,1fr))';
    grid.style.width='min(100%,'+(cols*84+24)+'px)';
    inputs=Array.from({length:rows*cols},(_,i)=>{
      const input=el('input');
      input.type='text';input.maxLength=12;input.autocomplete='off';input.placeholder='·';
      input.setAttribute('aria-label','第'+(Math.floor(i/cols)+1)+'行第'+(i%cols+1)+'列');
      input.value=step.draft?.[i]||'';
      input.onfocus=()=>{selected=i;input.select()};
      input.onbeforeinput=()=>{previous=inputs.map(e=>e.value)};
      input.oninput=()=>{input.removeAttribute('aria-invalid');persist();message('')};
      input.onkeydown=e=>{
        if(e.key==='Enter'&&!e.isComposing){
          e.preventDefault();
          if(i+1<inputs.length)inputs[i+1].focus();else submit();
        }
      };
      grid.append(input);return input;
    });
    const entry=el('div','','matrix-entry');
    entry.append(el('span','A ='),grid);
    const buttons=el('div','','matrix-buttons');
    buttons.append(voice,button('清空',()=>apply({clear:true})),button('提交矩阵',submit,'primary'));
    const guide=el('p','可按行说「第一行，一，二」，也可说「右上角改成五」。');
    const controls=el('div','','matrix-guide');
    controls.append(el('strong','填写 '+rows+' × '+cols+' 矩阵'),guide,buttons,hint);
    host.replaceChildren(entry,controls);
    message(step.draft?.some(Boolean)?'已保留填写内容，可直接修改。':'');
  }
  return c=>{
    const question=c.data.last;
    const size=shape(question);
    host.hidden=!size||c.data.pending||c.data.interrupted||c.data.history.at(-1)?.role!=='老师'||
      !['waiting','listening','paused'].includes(c.state);
    if(!host.hidden&&question!==step){
      step=question;[rows,cols]=size;build();
    }
    return !host.hidden;
  };
}
