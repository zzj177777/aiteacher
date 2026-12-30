import {presenter} from './teaching-tools.js';
import {effects} from './memory.js';
import {autonomous} from './agent.js';
import {stages,position,initFlow} from './lesson-flow.js';
import {matrixAnswer} from './matrix-answer.js';
import {Adaptive,active,visible} from './adaptive.js';
import {el,button,math,fresh,save,library,archive,forget,download} from './learning.js';
import {keepNote,notebook,bill,importCompleted} from './notebook.js';
import {explore,exercise} from './lab.js';

const $=id=>document.getElementById(id);
const samples=[
  ['二次型如何写成对称矩阵','$x^2+4xy+3y^2$','线性代数 · 二次型','x²+4xy+3y²'],
  ['二阶行列式怎么计算','$\\begin{vmatrix}2&-1\\\\3&4\\end{vmatrix}$','线性代数 · 行列式','[[2,-1],[3,4]]'],
  ['二次函数的顶点式','$y=(x-2)^2+1$','初中数学 · 二次函数','y=(x-2)²+1']
];

export function mount(output,config,names,send,off){
  document.body.classList.add('dynamic');
  document.title='B · AI 自主授课';
  const tabs=document.querySelectorAll('.switch a');
  tabs[0].removeAttribute('aria-current');tabs[1].setAttribute('aria-current','page');
  const eyebrow=document.querySelector('.eyebrow'), title=document.querySelector('h1');
  const goal=el('input'),level=el('select'),route=$('route'),intro=document.querySelector('.intro');
  goal.id='goal';goal.maxLength=100;goal.setAttribute('aria-label','学习目标');
  goal.placeholder='输入想弄懂的问题，例如交叉项为什么取半？';
  const topic=i=>samples[i][0]+'，例题 '+samples[i][3];
  goal.value=topic(0);
  level.id='level';level.setAttribute('aria-label','学习起点');
  for(const name of ['从零开始','巩固理解','考前挑战'])level.add(new Option(name,name));
  route.setAttribute('aria-label','学习目标');
  $('pace').replaceChildren(new Option('智能老师 · Agent','agent'),new Option('固定流程','lead'),new Option('自由互动','auto'),new Option('逐段确认','single'));
  const progress=el('ol','','lesson-progress');
  const intent=el('div','','agent-intent');
  route.after(progress,intent);
  const exchange=el('div','','exchange');
  $('board').after(exchange);
  const mic=$('mic');
  const speak=button('开麦上课',async()=>{
    const start=!engine.data.goal;
    if(mic.getAttribute('aria-pressed')!=='true')await mic.onclick();
    if(start&&!engine.data.goal&&mic.getAttribute('aria-pressed')==='true')$('play').click();
  },'speak-start');
  $('play').after(speak);
  function syncMic(){
    speak.hidden=engine.state==='done'||!['agent','lead'].includes($('pace').value)||mic.getAttribute('aria-pressed')==='true';
    speak.disabled=mic.disabled||!config.llm;
    speak.textContent=mic.disabled?'正在连接…':engine.data.goal?'开麦回应':'开麦上课';
    if(engine.state==='waiting'&&visible(engine.data)?.dialogue){
      $('prompt').textContent=mic.getAttribute('aria-pressed')==='true'?'麦克风已开启，直接回答就好。':'开麦后可以直接回答，也可以打字。';
    }
  }
  $('privacy').textContent=$('privacy').textContent.split('。')[0]+'。课堂内容会发给教学模型。连接记忆后，老师可参考相关记忆，并保存学习线索和练习表现。笔记保存在本浏览器。';
  const help=el('details','','voice-help');
  help.append(el('summary','语音口令'),el('span','等我想想　·　继续　·　再说一遍　·　慢一点　·　快一点'));
  $('notice').after(help);
  $('tips').replaceChildren(...['换个例子','给点提示','出题考我'].map(t=>el('button',t)));
  const tools=el('div','','b-tools'),sources=el('div','','refs');
  $('board').after(sources,tools);
  const dialog=el('dialog'),body=el('div','','sheet');
  const close=button('返回课堂',()=>dialog.close());
  document.body.append(dialog);
  const present=presenter(text=>{
    const input=$('question');
    if(input.value.length+text.length+1>input.maxLength)return false;
    input.value=(input.value+' '+text).trim();
    input.focus();
    return true;
  });
  const engine=new Adaptive(output,render);
  importCompleted().catch(()=>{$('notice').textContent='旧笔记导入失败，请检查浏览器存储权限。'});
  const showMatrix=matrixAnswer(engine,send);
  new MutationObserver(syncMic).observe(mic,{attributes:true,attributeFilter:['aria-pressed','disabled']});
  const focusBox=el('div','','focus-box');
  $('prompt').before(focusBox);
  function focusLine(line){
    if(active(engine.state))engine.pause();
    engine.focus=line;
    render(engine);
    $('question').focus();
  }
  function open(heading){
    if(active(engine.state))engine.pause();
    off();
    const top=el('div','','sheet-head');
    top.append(el('strong',heading),close);
    dialog.replaceChildren(top,body);
    body.replaceChildren();
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  function record(text,result){
    const d=engine.data;
    d.practice.push(text);
    // Keep errors and assisted answers until the same exercise is solved independently.
    d.review=(d.review||[]).filter(q=>q.question!==result.question);
    if(!result.independent)d.review.unshift(result);
    d.review=d.review.slice(0,12);
    save(d);
    render(engine);
  }
  function consult(text){
    engine.focus=null;dialog.close();send(text);
  }
  function lab(step){
    open('同题实验 · '+step.title);
    explore(body,step.lab,record,consult);
  }
  function review(){
    open('待巩固 · 独立做对后移出');
    for(const q of engine.data.review){
      const row=el('div','','record');
      row.append(el('strong',q.mark),math(q.question),button('重新挑战',()=>{
        exercise(body,q.kind,q.values,record,consult,true);
      },'primary'));
      body.append(row);
    }
  }
  function myNotes(query=''){
    open('我的笔记');
    notebook(body,(d,search)=>notes(d,search),query);
  }
  $('reset').before(button('我的笔记',()=>myNotes(),'my-notes'));
  function notes(saved,search){
    open(saved?'笔记详情':'课堂笔记');
    const d=saved||engine.data;
    if(saved)body.append(button('← 返回我的笔记',()=>myNotes(search)));
    if(saved||engine.state==='done')body.append(bill(d.id));
    body.append(el('h2',d.goal),button('导出 Markdown',()=>download(d),'primary'));
    const results=d.results||d.flow?.results;
    if(results?.length)body.append(el('h3','课堂表现'),el('p',results.join(' · ')));
    const rows=effects(d);
    if(rows.length)body.append(el('h3','讲法与后续作答'),...rows.map(row=>el('p',row,'record')),
      el('small','仅统计最近 60 段中成功关联的练习。题目难度和已有基础也会影响结果。'));
    if(d.memory)body.append(el('h3','学习摘要 · AI 整理'),math(d.memory));
    if(d.review?.length)body.append(button('重练待巩固的 '+d.review.length+' 题',review));
    if(d.practice.length){
      body.append(el('h3','练习记录'));
      for(const p of d.practice.slice().reverse())body.append(math(p,'record'));
    }
    body.append(el('h3','板书回看 · 最近 60 段'));
    for(const n of d.notes.slice().reverse()){
      const card=el('details'),label=el('summary',n.index+'　'+n.title);
      card.open=n.index===d.count;
      card.append(label,...n.board.map(line=>math(line,'math')),el('p',n.speech));
      if(n.visualTitle)card.append(el('p','课堂演示 · '+n.visualTitle));
      if(n.afterStrategy)card.append(el('p','此前讲法 · '+n.afterStrategy));
      if(n.purpose)card.append(el('p','学习目的 · '+n.purpose));
      if(!saved&&n.lab)card.append(button('进入同题实验',()=>lab(n)));
      if(!saved)card.append(button('追问这一步',()=>{
        engine.focus=null;dialog.close();send(('回到第 '+n.index+' 段「'+n.title+'」，请换种方式解释这一步。'+n.board.join(' ')).slice(0,400));
      }));
      body.append(card);
    }
  }
  function reading(step){
    open('本段参考资料');
    for(const r of step.readings){
      body.append(el('h3',r.title),math(r.text.replace(/\*\*/g,''),'excerpt'));
    }
  }
  function change(d){
    off();engine.cancel();
    engine.focus=null;engine.data=d;engine.restore();
    $('question').value='';$('notice').textContent='';
    goal.value=d.goal||topic(0);level.value=d.level;
    if(d.goal)save(d);
    render(engine);
  }
  function renderLibrary(log){
    log.replaceChildren();
    const saved=library();
    if(saved.length)log.append(el('strong','继续上次的课'));
    for(const d of saved){
      const row=el('div','','saved');
      const resume=button(d.goal,()=>{
        if(save(d)){forget(d.id);change(d)}
      });
      resume.append(el('small',d.level+' · 已听 '+d.count+' 段'+(d.review?.length?' · '+d.review.length+' 题待巩固':'')));
      const remove=button('删除',()=>{
        if(confirm('删除本机课堂存档？已存入「我的笔记」的副本不受影响。')&&forget(d.id))renderLibrary(log);
      });
      row.append(resume,remove);log.append(row);
    }
    if(!saved.length){
      log.append(el('strong','你也可以先告诉我'));
      for(const text of ['我基础比较弱，先帮我补先修知识','我会套公式，但想弄懂为什么','给我一道题，看看我卡在哪里']){
        log.append(button(text,()=>{$('question').value=text;$('question').focus()},'starter'));
      }
    }
  }
  function welcome(){
    const board=$('board');
    const row=el('div','','examples');
    board.replaceChildren(el('strong','选一个问题，试着推导一遍'),row);
    samples.forEach(([name,formula,tag],i)=>{
      const b=button('',()=>{goal.value=topic(i);goal.focus();choose()});
      b.append(el('span',tag),math(formula),el('b',name+' ↗'));
      row.append(b);
    });
    function choose(){[...row.children].forEach((b,i)=>b.setAttribute('aria-pressed',goal.value===topic(i)))}
    goal.oninput=choose;choose();
  }
  let lastLog='',lastBoard='';
  function render(c){
    const d=c.data,step=visible(d),home=!d.goal;
    output.lessonId=d.id;
    const waiting=c.state==='waiting'&&step?.action==='提问';
    const guided=$('pace').value==='lead';
    const talking=step?.dialogue&&c.state==='waiting';
    const agent=autonomous();
    const decision=step?.agent||d.last?.agent;
    const quiz=agent&&step?.action==='提问';
    intent.hidden=!agent||home||quiz||!decision||c.state==='done';
    if(!intent.hidden){
      const purpose=el('span',decision.purpose);
      intent.replaceChildren(el('strong','本步目标'),purpose);
      if(step?.tool)intent.append(el('small',step.tool==='记录观察'?'已提交学习线索':'已'+step.tool));
    }
    if(guided&&!home)initFlow(d);
    progress.hidden=home||quiz||(!guided&&(!agent||!decision?.plan.length||c.state==='done'));
    if(agent&&!progress.hidden){
      progress.setAttribute('aria-label','老师根据本次交流调整的学习计划');
      progress.replaceChildren(...decision.plan.map((value,i)=>{
        const li=el('li',(i?'接下来 · ':'当前 · ')+value);
        if(!i)li.setAttribute('aria-current','step');
        return li;
      }));
    }else if(!progress.hidden){
      const at=position(d.flow,d.pending||d.last);
      progress.replaceChildren(...stages.map((label,i)=>{
        const li=el('li',(i<at||c.state==='done'?'✓ ':i+1+' ')+label);
        if(i===at)li.setAttribute('aria-current','step');
        if(i<at||c.state==='done')li.className='passed';
        return li;
      }));
    }
    exchange.replaceChildren();
    exchange.hidden=!talking&&c.state!=='done';
    const exploring=step?.visual&&!d.retryStep&&!d.pending&&!active(c.state);
    if(exploring){
      exchange.hidden=false;
      exchange.append(el('span',step.visual.tool==='matrix_demo'?'可说「上一步」「下一步」，也可以追问。':'可以动手试试，或随时追问。'),
        button('看懂了，继续',()=>send('看懂了，请继续讲解'),'primary'));
      if(step.visual.demo?.cases)exchange.append(button('换一种解法',()=>send('请用另一种解法演示这道题')));
    }else if(talking){
      const final=step.phase==='reflection';
      const greeting=step.phase==='welcome';
      const ask=()=>{$('question').focus();$('question').scrollIntoView({block:'center'})};
      if(agent&&step.agent){
        exchange.append(...step.agent.replies.map(value=>button(value,()=>send(value))),button('直接输入',ask));
      }else if(greeting){
        exchange.append(button('第一次学',()=>send('我是第一次学')),button('学过，想复习',()=>send('学过，想复习')),button('直接考考我',()=>send('直接考考我')));
      }else exchange.append(button(final?'没有疑问，总结下课':'听懂了，来试试',()=>send(final?'总结下课':'听懂了'),'primary'),
        button('换个讲法',()=>send('换个讲法')),button('我有疑问',ask));
    }else if(c.state==='done'){
      if(mic.disabled||mic.getAttribute('aria-pressed')==='true')off();
      const status=el('span','正在保存笔记…');
      exchange.append(el('strong','本节已结束'),el('span',(d.results||d.flow?.results)?.join(' · ')||'本节未完成独立作答'),
        ...effects(d).map(row=>el('small',row)),bill(d.id),status,button('导出笔记',()=>download(d)));
      keepNote(d).then(saved=>{
        status.textContent=saved?'已保存至「我的笔记」':'笔记已从列表删除';
      }).catch(()=>{status.textContent='保存失败，请先导出笔记。'});

    }
    document.body.classList.toggle('starting',home);
    document.body.classList.toggle('talking',['playing','asking'].includes(c.state));
    $('reset').textContent=home?'清空输入':'存档并新建';
    eyebrow.textContent=home?'B　/　AI 自主授课':d.level+'　/　已听 '+d.count+' 段';
    title.textContent=home?'今天想弄懂什么？':d.goal;
    $('status').textContent=exploring?'互动演示':!config.llm?'未连接':talking?'等你回应':c.state==='waiting'&&!waiting?'等你继续':names[c.state];
    if(home&&!goal.isConnected)route.replaceChildren(goal,level);
    route.hidden=!home;
    $('mode').textContent=config.llm?'实时生成':'未连接';
    intro.textContent=home?'先选起点，也可以在下方告诉老师你的困惑。开始后随时可以打断。':'说「暂停」可以留时间思考，也可以直接提问。';
    if(home&&agent)intro.textContent='林老师会先了解你的目标和基础，再根据回答调整计划。开麦后可以随时插话。';
    if(home&&guided)intro.textContent='选「开麦上课」，林老师会先和你聊聊基础。之后直接说话就能回答、提问或要求换个讲法。';
    intro.hidden=!!d.history.length;
    $('tips').hidden=home||c.state==='done';
    const feedback=c.state==='loading'&&d.pending?.checked?d.pending:null;
    $('heading').textContent=quiz?'随堂练习':feedback?.title||step?.title||(home?'试学选题':'老师正在准备板书');
    const method=(feedback||step)?.method;
    $('count').textContent=({exact:'本地验算',semantic:'独立评阅',unavailable:'未判分'})[method]||(step?step.action+' · 第 '+(d.count+(step!==d.last?1:0))+' 段':'');
    $('caption').textContent=config.llm?c.caption:'请先配置独立课堂的教学模型并重启服务。';
    $('play').disabled=!config.llm;
    $('play').textContent=active(c.state)?'暂停':c.focus?'讲讲这一步':home?'开始上课':c.state==='done'?'查看笔记':talking?'重听问题':waiting?'重听问题':'继续讲解';
    $('prev').hidden=home;$('next').hidden=home;
    $('prev').disabled=!step;$('next').disabled=!step;
    $('send').textContent=waiting?'提交答案':'发送 ↑';
    $('prompt').textContent=talking?'可以直接说出你的困惑，或用上方按钮回应。':waiting?'轮到你了，直接作答或点提示。':'';
    syncMic();
    $('question').placeholder=step?.phase==='welcome'?'例如，学过一点，但交叉项还没搞懂…':home?'告诉老师你的基础或学习要求…':waiting?'写下你的答案和思路…':'打断老师，或输入你的疑问…';
    const board=$('board');
    focusBox.replaceChildren();
    if(c.focus){
      focusBox.append(math(c.focus),button('取消选中',()=>focusLine(null)),button('这一步怎么来的？',()=>send('这一步怎么来的？')));
    }
    const id=JSON.stringify([d.id,home,step?.title,d.board,c.focus]);
    if(id!==lastBoard){
      lastBoard=id;
      if(home)welcome();
      else if(!step)board.replaceChildren(el('strong','从一个小问题开始'),el('span',d.goal));
      else{
        const rows=d.board||step.board;
        board.replaceChildren(...rows.map((line,i)=>{
          const row=math(line,'math'+(i===rows.length-1?' active':''));
          row.title='点选这一行，再向老师提问';
          row.tabIndex=0;row.setAttribute('role','button');
          row.setAttribute('aria-pressed',String(line===c.focus));
          row.onclick=()=>focusLine(line===c.focus?null:line);
          row.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();row.click()}};
          return row;
        }));
      }
    }
    present(step);
    sources.replaceChildren();tools.replaceChildren();
    if(step?.readings?.length&&!(step.action==='提问'&&[ 'asking','waiting','playing'].includes(c.state)))sources.append(button('查阅资料 · '+step.readings.length,()=>reading(step)));
    else if(step&&!step.method&&!step.dialogue)sources.textContent=step.sources?.join(' / ')||'未命中本地资料';
    const filling=showMatrix(c);
    document.body.classList.toggle('filling',filling);
    if((guided||agent)&&waiting)tools.append(button('卡住了，讲讲这题',()=>send('讲解这道题')));
    if(waiting&&!filling)tools.append(button('我要回答',()=>{
      engine.focus=null;render(engine);
      $('question').focus();
      $('question').scrollIntoView({block:'center'});
    },'primary'));
    if(step&&!talking&&!step.dialogue)tools.append(el('span','点板书可追问'));
    if(!home&&step?.phase!=='welcome'){
      const latest=step===d.last&&d.last?.lab?d.notes.at(-1):null;
      if(d.review?.length)tools.append(button('待巩固 · '+d.review.length,review));
      if(latest)tools.append(button('动手试试 · 同题实验',()=>lab(latest),'lab-link'));
      if(d.count)tools.append(button('回看与笔记',()=>notes()));
      if(d.count&&c.state!=='done')tools.append(button('总结下课',()=>send('请现在结束这节课，简短总结方法、我的卡点和下一次练习建议。')));
    }
    const log=$('messages'),logId=JSON.stringify([d.id,home,d.history]);
    if(lastLog!==logId){
      lastLog=logId;
      if(home)renderLibrary(log);
      else{
        const pinned=log.scrollHeight-log.scrollTop-log.clientHeight<50;
        log.replaceChildren(...d.history.map(t=>{
          const msg=el('div',(t.role==='被打断'?'[已打断] ':'')+t.text,t.role==='学生'?'mine':'');
          return msg;
        }));
        if(pinned||d.history.at(-1)?.role==='学生')log.scrollTop=log.scrollHeight;
      }
    }
  }
  $('question').addEventListener('input',()=>{
    if($('question').value.trim()&&['thinking','loading','playing','asking'].includes(engine.state))engine.pause();
  });
  for(const id of ['pace','rate']){
    const control=$(id);
    const pref=id==='pace'?'live.b.teachingMode':'live.b.rate';
    let saved=localStorage.getItem(pref);
    if(id==='pace'&&saved==='lead'&&!localStorage.getItem('live.b.agentVersion'))saved='agent';
    if(id==='pace')try{localStorage.setItem('live.b.agentVersion','1');localStorage.setItem(pref,saved||'agent')}catch{}
    if([...control.options].some(option=>option.value===saved))control.value=saved;
    control.onchange=()=>{try{localStorage.setItem(pref,control.value)}catch{}};
  }
  $('pace').addEventListener('change',()=>{
    if(active(engine.state))engine.pause();
    if(engine.data.goal&&$('pace').value==='lead'){
      const f=initFlow(engine.data);
      if(engine.data.last?.action==='提问')f.next='grade';
      else if(!engine.data.last?.phase)f.next='example';
    }
    render(engine);
  });
  $('prev').textContent='重听本段';$('next').textContent='换个讲法';
  $('play').onclick=()=>{
    if(active(engine.state))engine.pause();
    else if(engine.focus)send('这一步怎么来的？');
    else if(engine.state==='done')notes();
    else if(engine.state==='waiting'&&(engine.data.last?.action==='提问'||engine.data.last?.dialogue))engine.replay();
    else if(!engine.data.goal&&$('question').value.trim())document.querySelector('form').requestSubmit();
    else engine.run();
  };
  goal.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)$('play').click()};
  $('prev').onclick=()=>engine.replay();
  $('next').onclick=()=>send('换个讲法');
  $('reset').onclick=()=>{
    if(engine.data.goal&&!archive(engine.data))return;
    change(fresh());goal.value='';goal.dispatchEvent(new Event('input'));goal.focus();
  };
  if(!config.llm)document.querySelectorAll('.composer button,textarea').forEach(e=>e.disabled=true);
  render(engine);
  return engine;
}
