// Only this short-lived, memory-only ticket leaves the main site. Never persist it.
let ticket='',space='',renew;
export const scope=()=>space?'.'+space:'';
export const headers=()=>ticket?{'X-Memory-Ticket':ticket}:{};
const labels={
  connected:'学习记忆已连接',paused:'学习记忆已暂停',missing:'请先打开学习档案',
  unavailable:'记忆暂不可用 · 仅本机',local:'仅本机 · 原有笔记'
};
const status=document.createElement('span');
export function updateMemory(state){
  if(!labels[state])return;
  status.textContent=labels[state];
  if(state==='unavailable')renew?.();
}

export async function connectMemory(origin){
  if(!origin)return;
  const main=new URL(origin);
  main.hostname=location.hostname;
  const local=new URLSearchParams(location.search).has('local');
  const bar=document.createElement('div');
  bar.className='memory-link';
  const manage=document.createElement('a'),toggle=document.createElement('a');
  manage.href=main.origin+'/learning-profile#memory-title';
  manage.target='_blank';manage.rel='noopener';manage.textContent='学习档案';
  toggle.href=local?'/?mode=b':'/?mode=b&local=1';
  toggle.textContent=local?'连接记忆':'仅本机';
  toggle.title=local?'使用主系统的学习空间':'不读写长期记忆，查看原有本机课程与笔记';
  bar.append(status,manage,toggle);
  document.querySelector('.sidehead').after(bar);
  if(local){updateMemory('local');return}
  const frame=document.createElement('iframe');
  frame.hidden=true;
  frame.src=main.origin+'/live-memory-link';
  await new Promise(resolve=>{
    let ready=false;
    const finish=()=>{
      ready=true;
      clearTimeout(timer);
      resolve();
    };
    const timer=setTimeout(()=>{
      renew=null;
      frame.remove();
      removeEventListener('message',receive);
      updateMemory('unavailable');
      finish();
    },1500);
    function receive(e){
      if(e.source!==frame.contentWindow||e.origin!==main.origin||e.data?.type!=='live-memory')return;
      const result=e.data;
      if(result.changed||(ready&&result.space&&space!==result.space)){
        ticket='';
        location.reload();
        return;
      }
      if(result.ticket&&result.space){
        ticket=result.ticket;
        space=result.space;
        updateMemory(result.enabled?'connected':'paused');
        if(!ready)setInterval(()=>renew?.(),45*60*1000);
      }else{
        ticket='';
        status.textContent=labels[result.missing?'missing':'unavailable'];
      }
      finish();
    }
    addEventListener('message',receive);
    renew=()=>frame.contentWindow?.postMessage('live-memory-connect',main.origin);
    frame.onload=renew;
    document.body.append(frame);
  });
}

// Attach only the last completed teaching action to the next nearby exercise.
export function delivered(d,step){
  if(step.action==='提问'){
    if(d.method&&d.count-d.method.index<=2)step.precededBy=d.method;
    delete d.method;
    const normalize=value=>value.normalize('NFKC').replace(/[\s$，。？！?!]+/g,'');
    const board=normalize(step.board.join(' '));
    // A reworded prompt with the same visible exercise is not a fresh test.
    const repeated=d.notes.some(n=>n.board?.some(line=>normalize(line)===board));
    if(step.checked||step.hint_given||repeated)step.helped=true;
  }else if(['讲解','举例','补讲','答疑'].includes(step.action)&&!step.checked){
    const strategy=step.agent?.strategy||(step.action==='举例'?'举例示范':null);
    d.method=strategy?{strategy,taught:step.title,index:d.count+1}:null;
  }else if(step.action==='结束'||step.observation)delete d.method;
}

export function trace(d,last,question,guide){
  if(!ticket)return;
  const info={topic:last?.title||'',turn:d.turnId};
  if(!question)return info;
  const guided=guide?.phase==='grade'&&['practice','transfer'].includes(last.phase);
  const assisted=last.helped||d.interrupted||last.checked?true:
    guided?d.flow.assisted:(last.agent?.assisted??null);
  const method=!d.interrupted&&last.precededBy;
  return {...info,assisted,strategy:method?.strategy,taught:method?.taught};
}

export function effects(d){
  const groups=new Map();
  for(const n of d.notes){
    if(!n.afterStrategy||!['correct','incorrect'].includes(n.verdict))continue;
    const counts=groups.get(n.afterStrategy)||[0,0,0,0];
    const i=n.assisted===false?0:2;
    counts[i]+=Number(n.verdict==='correct');
    counts[i+1]++;
    groups.set(n.afterStrategy,counts);
  }
  return [...groups].map(([name,[a,b,c,e]])=>name+' · '+[
    b?'独立新题答对 '+a+'/'+b:'',
    e?'提示、重试或独立性待确认 '+c+'/'+e:''
  ].filter(Boolean).join('，'));
}
