import {Classroom} from './engine.js';
import {Narrator,ask,browserListen,cloudListen} from './audio.js';
const $=id=>document.getElementById(id);
const notice=text=>$('notice').textContent=text;
const names={reflect:'想一想',asking:'老师提问',ready:'准备就绪',loading:'准备声音',playing:'正在讲解',paused:'已暂停',listening:'正在听',thinking:'正在思考',answering:'正在答疑',waiting:'等你作答',done:'已完成'};
let stopMic,timer,live=false;
async function setup(){
  const dynamic=new URLSearchParams(location.search).get('mode')==='b';
  const config=await (await fetch(dynamic?'/config':'/lesson')).json();
  const {beats}=config;
  $('mode').textContent=config.llm?'AI 答疑':'内置答疑';
  $('voice').options[1].disabled=!config.voice;
  if(config.voice)$('voice').options[1].text='豆包 · '+config.voice;
  $('privacy').textContent=(config.asr?'开启麦克风后由豆包识别':'开启麦克风后由浏览器识别')+'，建议戴耳机。'+(config.llm?'自由提问将发送给教学模型。':'');
  if(config.native){
    $('voice').add(new Option('本机 · 婷婷','native'),0);
    $('voice').value='native';
  }
  const output=new Narrator($('voice'),$('rate'),notice);
  let engine;
  if(dynamic){
    const {connectMemory}=await import('./memory.js');
    await connectMemory(config.memory_origin);
    const {mount}=await import('./dynamic.js');
    engine=mount(output,config,names,send,off);
  }else{
    engine=mountScripted();
  }
  function mountScripted(){
    const controls=beats.map((b,i)=>({b,i})).filter(({b,i})=>!i||b.section!==beats[i-1].section);
    const key='live.quadratic.v1';
    const saved=Number(localStorage.getItem(key));
    const cursor=Number.isInteger(saved)&&beats[saved]?saved:0;
    const engine=new Classroom(beats,output,ask,render,cursor);
    const paceKey='live.pace', rateKey='live.rate';
    $('pace').value=localStorage.getItem(paceKey)||'guided';
    const pace=()=>{engine.interactive=$('pace').value==='guided'};
    pace();
    $('rate').value=localStorage.getItem(rateKey)||(engine.interactive?'.9':'1');
    $('pace').onchange=()=>{
      pace();localStorage.setItem(paceKey,$('pace').value);
      if(!localStorage.getItem(rateKey))$('rate').value=engine.interactive?'.9':'1';
      if(engine.check&&!engine.interactive)engine.play(engine.at+1);
      else if(['reflect','playing','loading'].includes(engine.state))engine.play(engine.at);
      else render(engine);
    };
    controls.forEach(({b,i})=>{
      const btn=document.createElement('button');
      btn.textContent=b.title;
      btn.onclick=()=>engine.play(i);
      $('route').append(btn);
    });
    const running=()=>['reflect','asking','loading','playing','thinking','answering','listening'].includes(engine.state);
    let prev=-1;
    function render(c){
      const beat=beats[c.at];
      if(prev!==c.at){
        prev=c.at;
        localStorage.setItem(key,String(c.at));
        $('heading').textContent=beat.title;
        $('count').textContent='第 '+(c.at+1)+' / '+beats.length+' 步';
        [...$('route').children].forEach((btn,i)=>{
          btn.setAttribute('aria-current',String(i===beat.section));
          btn.classList.toggle('past',i<beat.section);
        });
        const board=$('board');
        board.replaceChildren();
        const lines=beats.slice(0,c.at+1).filter((v,i)=>v.section===beat.section||i===0&&beat.section===1||i===6&&beat.section===2||i===11&&beat.section===4);
        lines.forEach((line,index)=>{
          const row=document.createElement('div');
          row.className='math'+(index===lines.length-1?' active':'');
          window.katex.render(line.formula,row,{displayMode:true,throwOnError:false,trust:false});
          board.append(row);
        });
      }
      $('status').textContent=names[c.state];
      $('caption').textContent=c.caption;
      document.body.classList.toggle('talking',['playing','asking','answering'].includes(c.state));
      $('play').textContent=running()?'暂停':c.state==='done'?'再听一遍':c.state==='ready'&&!c.at?'开始上课':c.state==='waiting'?'重听问题':'继续讲解';
      $('play').disabled=false;
      $('prev').disabled=c.at===0;
      $('next').disabled=c.at===beats.length-1;
      $('next').textContent=c.check?'看解答':'下一步';
      const choices=$('choices');
      choices.replaceChildren();
      choices.hidden=!c.check||!['waiting','asking','listening'].includes(c.state);
      if(!choices.hidden){
        for(const text of [...c.check.choices,'提示']){
          const button=document.createElement('button');
          button.textContent=text==='提示'?(c.hints?'再提示一次':'给点提示'):text;
          button.onclick=()=>send(text);
          choices.append(button);
        }
      }
      $('prompt').textContent=c.state==='waiting'?'请回答练习题，也可以点「看解答」。':'';
      const log=$('messages');
      log.replaceChildren();
      c.history.forEach(([who,text])=>{
        const p=document.createElement('div');
        p.textContent=text;
        if(who==='我')p.className='mine';
        log.append(p);
      });
      log.scrollTop=log.scrollHeight;
    }
    if(cursor)engine.caption='已定位到上次的板书。点击继续，从这一句开始。';
    render(engine);
    $('play').onclick=()=>running()?engine.pause():engine.resume();
    $('prev').onclick=()=>engine.play(engine.at-1);
    $('next').onclick=()=>engine.check?send('看解答'):engine.play(engine.at+1);
    $('reset').onclick=()=>{
      engine.pause();engine.check=null;engine.history=[];engine.at=0;
      engine.set('ready','点击开始，老师会逐步讲解。');notice('');
    };
    $('voice').onchange=$('rate').onchange=e=>{
      if(e.target===$('rate'))localStorage.setItem(rateKey,$('rate').value);
      if(['playing','loading'].includes(engine.state))engine.resume();
    };
    return engine;
  }
  function send(text){
    clearTimeout(timer);notice('');
    engine.answer(text);
  }
  $('tips').onclick=e=>{if(e.target.tagName==='BUTTON')send(e.target.textContent)};
  document.querySelector('form').onsubmit=e=>{
    e.preventDefault();const text=$('question').value.trim();
    if(text){$('question').value='';send(text)}
  };
  $('question').onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();document.querySelector('form').requestSubmit()}
  };
  function off(){
    live=false;stopMic?.();stopMic=null;clearTimeout(timer);
    $('mic').setAttribute('aria-pressed','false');$('mic').textContent='开启麦克风';
    if(engine.state==='listening')engine.pause();
  }
  let beforeSpeech;
  function start(){
    if(engine.state!=='listening')beforeSpeech=engine.state;
    engine.interrupt();
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(engine.state!=='listening')return;
      if(dynamic&&['agent','lead'].includes($('pace').value)){
        // A failed transcription isn't a request to pause or skip a question.
        if(beforeSpeech==='waiting'){
          engine.set('waiting',engine.data.last.speech);
          notice('没听清，可以接着说。');
          return;
        }
        if(['playing','asking','loading','thinking'].includes(beforeSpeech)){
          if($('question').value.trim())return engine.pause();
          notice('没听清，老师从刚才那句接着讲。');
          return engine.run();
        }
      }
      engine.pause();notice('没有收到完整语句，请重新提问或说「继续」。');
    },7000);
  }
  $('mic').onclick=async()=>{
    if(live){off();notice('');return}
    $('mic').disabled=true;live=true;
    const cb={start,partial(text){
      if(!/^[嗯啊哦，。 ]+$/.test(text)){start();$('caption').textContent=text}
    },final(text){
      if(!text.trim())return;
      clearTimeout(timer);
      if(!engine.voiceInput?.(text))send(text);
    },error(text){off();notice(text)}};
    try{
      const stop=config.asr?await cloudListen(cb,engine.data?.id):browserListen(cb);
      if(!live){stop();return}
      stopMic=stop;
      $('mic').setAttribute('aria-pressed','true');$('mic').textContent='关闭麦克风';notice('');
    }catch(e){cb.error(e.message)}
    finally{$('mic').disabled=false}
  };
  window.addEventListener('pagehide',()=>{off();engine.pause()});
}
setup().catch(()=>notice('课堂未加载成功，请检查独立服务后刷新页面。'));
