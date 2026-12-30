// Each transition is committed at the end of playback. No timers answer for a learner.
export const stages=['理解','例题','练习','迁移','总结'];
const index={welcome:0,intro:0,example:1,practice:2,bridge:3,transfer:3,reflection:4,summary:4,done:4};
const clean=s=>s.replace(/[，。！？、,!?\s]/g,'').replace(/^(林)?老师/,'');
const close=/^(请)?(总结下课|结束|下课|结束这节课|总结一下|结束课程|今天先到这里|今天就到这|可以下课了|收尾)$/;
const understood=/^(我)?(听懂了?|懂了?|明白了?|清楚了?|理解了?|会了|跟上了|可以了?|没问题了?|没疑问了?|没有疑问了?|没有了?|没有问题了?|好[的啊]?|继续|继续讲|继续上课|接着讲|来试试|试试|开始练习|下一题|出题考我|可以出题了|听懂了继续|明白了继续|听懂了没问题|听懂了来试试|听懂了没有疑问|懂了继续|继续吧|可以继续了|开始吧|没什么问题|没什么疑问|没有其他问题了|没有了老师|暂时没有|暂时没问题|没有了可以继续|没问题继续|没问题继续吧)$/;
const confused=/没有听懂|没听明白|还不太明白|听不懂|没听懂|没懂|不明白|不理解|没明白|再讲一遍|换个讲法|不太懂|没跟上|换个例子|还不懂|讲慢一点/;
const help=/为什么|怎么做|怎么来的|解释|怎么理解|能不能讲|这一步|请结合我的练习|在实验中|回到第/;
export function initFlow(d){
  if(d.flow)return d.flow;
  const waiting=d.last?.action==='提问';
  return d.flow={next:waiting?'grade':d.count?'example':'welcome',target:'practice',
    attempts:0,assisted:false,results:[],questions:[]};
}
export function position(flow,step){
  const phase=step?.phase||flow.next;
  if(phase==='checkin'&&flow.target==='practice'&&!flow.questions.length)return 1;
  return index[phase]??index[flow.target]??0;
}

export function decide(d,text){
  const f=initFlow(d),t=clean(text);
  if(!t)return;
  f.invite=false;
  if(close.test(t)||t.startsWith('请现在结束这节课')){f.next='summary';return}
  if(f.next==='done'){f.next='answer';f.target='reflection';return}
  if(f.next==='welcome'){
    // A note sent before starting is an opening preference, not a reply to our greeting.
    if(!d.last&&!d.interrupted)return;
    if(/^(你好|老师好|林老师好|老师你好|你好老师|你好林老师|嗨|老师您好|您好)$/.test(t)){
      f.hello=true;return;
    }
    f.hello=false;
    if(/没学|没接触|第一次|零基础|从头|从零|没基础|没听过|^没有$|^不会$/.test(t))d.level='从零开始';
    else if(/直接练|考考我|出题|考前|挑战/.test(t))d.level='考前挑战';
    else if(/学过|接触过|有基础|复习|会一点|听过/.test(t))d.level='巩固理解';
    f.next=d.level==='考前挑战'&&/直接练|考考我|出题/.test(t)?'practice':'intro';
    return;
  }
  if(d.count===0&&!d.interrupted)return;
  if(f.next==='reflection'||f.next==='checkin'){
    if(/^(我)?(还)?有((个|一个|点)?(问题|疑问)(想问)?)?(啊|的|呢)?$/.test(t)){f.invite=true;return}
    if(!confused.test(t)&&(understood.test(t)||/^(嗯|好的?|我)?(听明白了|没了|都懂了|没什么问题了|没啥问题|没有问题|没问题|没有疑问|没有)(老师|继续吧?|可以继续了|开始吧)?$/.test(t))){
      f.next=f.next==='reflection'||f.target==='reflection'?'summary':f.target;
    }else{
      if(f.next==='reflection')f.target='reflection';
      f.next=confused.test(t)?'repair':'answer';
    }
    return;
  }
  if(f.next==='grade'){
    if(/^(我)?(想|要)?(再练一道|再来一道|换一道题|换道题|换一个题|换题|出题考我)$/.test(t)){f.next=f.target;return}
    if(/^(跳过|看解答|直接讲|教我做|讲解这道题)$/.test(t)||confused.test(t)||help.test(t)){
      f.assisted=true;
      f.next='repair';
    }else if(/^(换一道题|再出一题|换一道)$/.test(t)){
      f.next=f.target;
    }
    return;
  }
  if(/^(出题考我|开始练习|来试试)$/.test(t))f.next=f.target==='transfer'?'transfer':'practice';
  else if(!understood.test(t))f.next=confused.test(t)?'repair':'answer';
}

export function welcome(d){
  const topic=d.goal.split(/[，,。？！?！：:\n]/)[0].replace(/^(请|我想|帮我|教我|学一下|学习)+/,'').trim();
  const subject=topic&&topic.length<=26&&!/[\\$^=<>]/.test(topic)?'今天咱们一起看一看，'+topic+'。':'今天咱们一起解决白板上这个问题。';
  const speech=d.flow.hello?'很高兴认识你！你以前学过这个内容吗？':
    '你好，我是林老师。'+subject+'我会带你做一道例题，再陪你自己试一试。你随时可以打断我。先聊聊，你以前学过这个内容吗？';
  return {phase:'welcome',action:'交流',title:'你好，我是林老师',speech,
    board:[d.goal,'先看例题，再自己试一试'],memory:d.memory,sources:[],frames:[],dialogue:true};
}

export function checkpoint(d){
  const f=d.flow,final=f.next==='reflection';
  const speech=f.invite?'好，我在听。你想问的是哪一步？':final?
    '这节课快结束了。你还有什么问题想问我吗？如果没有，我就帮你把今天的方法梳理一遍。':
    d.last?.phase==='repair'||d.last?.phase==='answer'?
    '刚才那一步，你还有什么疑问吗？没有的话，咱们再试一道题。':
    '讲到这里，你还有什么问题吗？有的话直接问我。没有的话，咱们就换一道题试试。';
  return {phase:f.next,action:'交流',title:final?'课末答疑':'还有什么疑问吗？',
    speech,board:d.board||[],memory:d.memory,sources:d.last?.sources||[],readings:d.last?.readings||[],
    frames:[],lab:d.last?.lab||null,dialogue:true};
}

export function directive(d){
  const f=d.flow;
  return {phase:f.next,results:f.results.slice(-6),previous:f.questions.slice(-3)};
}

export function completed(d,step){
  const f=d.flow;
  if(!f||!step.phase)return;
  if(step.action==='结束'){f.next='done';return}
  if(step.dialogue){f.invite=false;return}
  if(step.checked){
    if(step.assisted)f.assisted=true;
    const correct=step.verdict==='correct';
    if(correct){
      f.results.push((f.target==='transfer'?'迁移':'练习')+(f.assisted?'提示或订正后答对':'独立答对'));
      if(f.target==='transfer'){
        const retry=f.assisted&&!f.retested;
        if(retry)f.retested=true;
        f.next=retry?'transfer':'reflection';
      }else{
        f.next='bridge';f.target='transfer';
      }
      f.assisted=false;f.attempts=0;
      return;
    }
    if(step.verdict==='incorrect'||step.verdict==='hint'){
      f.assisted=true;
      if(++f.attempts>=2){
        f.results.push((f.target==='transfer'?'迁移':'练习')+'需要补讲');
        f.next='repair';return;
      }
    }
    f.next='grade';return;
  }
  if(step.action==='提问'){
    if(step.phase==='transfer'||step.phase==='practice')f.target=step.phase;
    f.questions.push(step.board.join(' ').slice(0,240));
    f.questions=f.questions.slice(-3);
    f.attempts=0;f.assisted=false;
    f.next='grade';return;
  }
  switch(step.phase){
    case 'intro': f.next='example';break;
    case 'example': f.next='checkin';break;
    case 'bridge': f.next='transfer';break;
    case 'answer': case 'repair': f.next=f.target==='reflection'?'reflection':'checkin';break;
    default: f.next='checkin';
  }
}

export function needsResponse(d){
  const f=d.flow;
  return (['welcome','checkin','reflection'].includes(f.next)&&d.last?.dialogue)||
    (f.next==='grade'&&d.last?.action==='提问');
}
