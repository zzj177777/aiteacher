import {previousDemo,navigateDemo} from './teaching-tools.js';
import {autonomous,interactive,context,commit} from './agent.js';
import {initFlow,decide,welcome,checkpoint,directive,completed,needsResponse} from './lesson-flow.js';
import {Classroom} from './engine.js';
import {headers,trace,delivered,updateMemory} from './memory.js';
import {current,save} from './learning.js';

export const active=state=>['thinking','loading','playing','asking','listening'].includes(state);
export const visible=d=>d.pending?.shown?d.pending:(d.interrupted||d.last);
export const lines=step=>step.frames?.length?step.frames:[{say:step.speech}];
const $=id=>document.getElementById(id);
const leading=()=>$('pace').value==='lead';
const directed=()=>autonomous()||leading();
const rest=d=>d.retryStep||d.pending||d.interrupted||d.history.at(-1)?.role!=='老师'?'paused':
  d.last?.action==='结束'?'done':(d.last?.agent||d.last?.observation)&&!interactive(d.last)?'paused':'waiting';

const failures={
  '429':'本机课堂请求过于频繁，请稍等片刻。',
  local:'无法连接本机课堂，请确认服务正在运行。',
  '503':'未配置教学模型，请检查独立课堂配置。',
  '422':'课堂数据格式异常，请刷新后重试。',
  '502':'教学服务响应异常，请稍后重试。',
  auth:'教学模型拒绝访问，请检查密钥和权限。',
  billing:'模型服务返回支付错误，请检查账户余额和计费状态。',
  busy:'模型服务请求过于频繁，请稍后重试。',
  config:'模型服务拒绝了请求，请检查模型名称、接口地址和参数。',
  timeout:'等待教学模型超时，请稍后重试。',
  network:'课堂服务连不上模型，请检查网络。',
  provider:'模型服务暂时不可用，请稍后重试。',
  filtered:'模型未返回这段内容，请换个问法。',
  length:'这段讲解被截断了。',
  format:'这段板书或授课步骤未通过检查。',
  calculation:'这段板书的计算未通过核对。'
};

export class Adaptive extends Classroom {
  constructor(output,render){
    super([],output,null,render);
    this.data=current();
    this.restore();
  }
  set(state,caption){
    clearTimeout(this.reminder);
    super.set(state,caption);
    const step=this.data.last;
    if(state!=='waiting'||!directed()||!step?.dialogue||step.reminded)return;
    this.reminder=setTimeout(()=>{
      if(document.hidden||this.state!=='waiting'||this.data.last!==step||!directed()||
          $('question').value.trim()||document.querySelector('dialog[open]'))return;
      step.reminded=true;
      const mic=$('mic').getAttribute('aria-pressed')==='true';
      const tip=step.agent?'不用着急，我在听。你可以直接说，也可以让我换个讲法。':step.phase==='welcome'?'你可以告诉我，是第一次学，还是想复习一下？':
        step.phase==='reflection'?'还有问题要问我吗？说“没有”，我就带你做个总结。':
        '有哪里想再听一遍吗？如果没有问题，说“继续”就好。';
      const line=mic?tip:'我还在这儿。可以打字回答，也可以开启麦克风跟我说。';
      const token=this.cancel();
      super.set('loading',line);
      this.output.say(line,this.abort.signal,()=>super.set('asking',line)).then(()=>{
        if(token===this.generation)super.set('waiting',step.speech);
      });
    },25000);
  }
  restore(){
    this.state=this.data.goal?rest(this.data):'ready';
    this.caption=this.data.retryStep?.message||visible(this.data)?.heard||visible(this.data)?.speech||
      (this.data.goal?'上次的进度已保存，点继续。':'写下目标，选好起点，随时都可以打断我。');
  }
  pause(){
    this.cancel();
    this.set('paused',visible(this.data)?.heard||visible(this.data)?.speech||'已暂停，点击继续。');
  }
  answer(raw){
    const text=raw.trim().slice(0,400);
    const command=text.replace(/[，。！？、,!?\s]/g,'');
    if(!text)return;
    const local=command.replace(/^(老师|林老师)?(请)?/,'');
    if(visible(this.data)?.visual&&navigateDemo(local)){
      if(this.state==='listening')this.set('waiting',visible(this.data).speech);
      return;
    }
    if(directed()&&visible(this.data)?.dialogue&&/^(嗯+|啊+|哦+)$/.test(local)){
      if(this.data.pending)return this.run();
      return this.set('waiting',this.data.last.speech);
    }
    if(/^(暂停|停|等一下|先?停一下|稍等|等我想想|我想想|我再想想|让我想想|我还没想好|先别说|先别告诉我答案|给我一点时间|嗯+|啊+|哦+)$/.test(local)){
      this.pause();
      $('notice').textContent='留给你思考，准备好后直接回答或说「继续」。';
      return;
    }
    if(this.data.retryStep&&/^(重试|再试一次|继续|继续上课|接着讲|继续讲)$/.test(local))return this.run();
    if(directed()&&visible(this.data)?.dialogue&&/^(继续|继续上课|接着讲|继续讲)$/.test(local))return this.run(text);
    if(/^(继续|继续上课|接着讲|继续讲)$/.test(local)){
      if(this.data.last?.action==='提问'&&rest(this.data)==='waiting')return this.replay();
      return this.run();
    }
    if(/^(重听|重复一下|再说一遍|再读一遍)$/.test(local)){
      if(!visible(this.data))return this.pause();
      return this.replay();
    }
    if(/^(讲|说|语速)?(慢|快)(一?点|一些)$/.test(local)){
      const rate=$('rate');
      rate.selectedIndex=Math.max(0,Math.min(rate.options.length-1,
        rate.selectedIndex+(local.includes('慢')?-1:1)));
      rate.dispatchEvent(new Event('change'));
      $('notice').textContent='朗读速度已设为 '+rate.selectedOptions[0].text;
      if(this.data.pending?.shown)return this.run();
      if(visible(this.data))return this.replay();
      return this.pause();
    }
    return this.run(text);
  }
  async replay(){
    const d=this.data,step=visible(d);
    if(!step)return;
    const token=this.cancel();
    this.set('loading');
    const speech=step.heard||step.speech;
    await this.output.say(speech,this.abort.signal,()=>this.set('playing',speech));
    if(token===this.generation)this.set(rest(d));
  }
  async request(consecutive,signal){
    const {goal,level,history,memory,board=[],practice}=this.data;
    const last=this.data.interrupted||this.data.last;
    const agent=autonomous()?context(this.data):undefined;
    const guide=leading()?directive(this.data):undefined;
    if(guide?.phase==='welcome')return welcome(this.data);
    if(guide&&['checkin','reflection'].includes(guide.phase))return checkpoint(this.data);
    const answering=(!guide||guide.phase==='grade')&&history.at(-1)?.role==='学生'&&last?.action==='提问';
    const question=answering?(last.question||{prompt:last.heard||last.speech,board:last.board,size:last.matrix_size}):null;
    const previous=previousDemo(last);
    if(previous)this.data.lastDemo=previous;
    const body=JSON.stringify({previous_demo:agent?(previous||this.data.lastDemo):undefined,trace:trace(this.data,last,question,guide),goal,level,history,memory,board,agent,guide,question,question_bound:true,focus:this.data.target,practice:practice.slice(-4),consecutive});
    const step=await this.fetchStep(body,signal);
    updateMemory(step.memory_status);
    if(agent&&step.observation){
      step.assessed=question;
      step.assisted??=last.agent?.assisted??null;
    }
    if(guide){
      step.phase=guide.phase;
      // A hint or correction also needs an audible handoff to the learner.
      const retry=step.checked&&['incorrect','hint'].includes(step.verdict)&&this.data.flow.attempts>=1;
      if(step.action==='提问'&&!retry&&!/[？?]$/.test(step.speech)){
        const cue=step.checked?'你想再试试吗？也可以让我讲一遍。':'你会怎么回答呢？';
        if(step.speech.length+cue.length<=240){
          step.speech+=cue;
          if(step.frames?.length)step.frames.at(-1).say+=cue;
        }
      }
    }
    return step;
  }
  async fetchStep(body,signal){
    // Only replay a local rejection before generation. The server owns upstream retries.
    for(let attempt=0;attempt<2;attempt++){
      const slow=setTimeout(()=>{
        if(!signal.aborted)this.set('thinking','还在等老师回复，短暂故障会自动重试，无需重复发送。');
      },5000);
      const timeout=AbortSignal.timeout(42000);
      let response;
      try{
        response=await fetch('/dynamic',{
          method:'POST',headers:{'Content-Type':'application/json','X-Live':'1','X-Lesson':this.data.id,...headers()},
          signal:AbortSignal.any([signal,timeout]),body
        });
        if(response.ok)return await response.json();
      }catch(error){
        if(signal.aborted)throw error;
        throw Error(timeout.aborted?'timeout':'local');
      }finally{
        clearTimeout(slow);
      }
      const wait=Number(response.headers.get('Retry-After'));
      if(response.status===429&&!attempt&&wait>0&&wait<=10){
        signal.throwIfAborted();
        this.set('thinking','课堂请求较多，'+wait+' 秒后自动继续…');
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,wait*1000);
          signal.addEventListener('abort',()=>{clearTimeout(timer);resolve()},{once:true});
        });
        signal.throwIfAborted();
        continue;
      }
      const data=await response.json().catch(()=>null);
      const code=data?.detail?.code;
      const error=Error(Object.hasOwn(failures,code)?code:String(response.status));
      error.retried=data?.detail?.retried===true;
      throw error;
    }
  }
  async narrate(step,token){
    const d=this.data,frames=lines(step),signal=this.abort.signal;
    // Resume from the current phrase. Never count an unfinished phrase as progress.
    for(let i=step.cursor||0;i<frames.length;i++){
      const frame=frames[i];
      if(!i||!step.shown)this.set('loading',step.checked?step.speech:'正在准备朗读…');
      await this.output.say(frame.say,signal,()=>{
        if(token!==this.generation)return;
        step.shown=true;d.interrupted=null;
        step.cursor=i;
        step.heard=frames.slice(0,i+1).map(f=>f.say).join('');
        d.board=frame.write?step.board.slice(0,i+1):step.board;
        save(d);
        this.set(step.action==='提问'?'asking':'playing',frame.say);
        if(frames[i+1])this.output.prepare(frames[i+1].say);
      });
      if(token!==this.generation)return;
    }
    if(step.action==='提问'&&d.last?.draft&&(step.checked||
      (step.agent&&JSON.stringify(d.last.question?.board)===JSON.stringify(step.board)&&
       JSON.stringify(d.last.matrix_size)===JSON.stringify(step.matrix_size))))step.draft=d.last.draft;
    if(step.observation&&step.verdict==='incorrect')step.draft=d.last?.draft;
    if(!step.visual&& !['答疑','交流'].includes(step.action))delete d.lastDemo;
    delivered(d,step);
    if(step.agent||step.observation)commit(d,step);
    else completed(d,step);
    d.last=step;d.pending=null;d.count++;
    d.memory=step.memory;
    d.history.push({role:'老师',text:step.speech});
    const {title,board,speech,sources,lab,action,method,verdict}=step;
    d.notes.push({index:d.count,visualTitle:step.visual?.title,title,board,speech,sources,lab,action,method,verdict,purpose:step.agent?.purpose,tool:step.tool,
      afterStrategy:step.after_strategy,assisted:step.assisted});
    save(d);
  }
  async run(text=''){
    const d=this.data;
    if(!d.goal){
      d.goal=$('goal').value.trim();d.level=$('level').value;
      if(!d.goal){$('goal').focus();return this.set('ready','请先填写学习目标。')}
    }
    // Do not send the same turn twice while its response is already in flight.
    if(this.state==='thinking'&&text&&d.history.at(-1)?.role==='学生'&&d.history.at(-1).text===text)return;
    const token=this.cancel(),signal=this.abort.signal;
    if(text){
      delete d.retryStep;
      d.target=this.focus||null;
      if(d.pending?.shown){
        d.interrupted=d.pending;
        d.history.push({role:'被打断',text:d.pending.heard||d.pending.speech});
      }
      d.pending=null;
      d.turnId=crypto.randomUUID();
      d.history.push({role:'学生',text});
    }
    if(autonomous()&&!text&&!d.pending&&!d.retryStep&&d.history.at(-1)?.role==='老师'&&interactive(d.last))return this.replay();
    if(leading()){
      initFlow(d);
      decide(d,text);
      if(!text&&!d.pending&&d.history.at(-1)?.role==='老师'&&needsResponse(d))return this.replay();
    }
    this.focus=null;
    save(d);
    // Between two student turns, a guided lesson can have feedback, a bridge and a question.
    for(let consecutive=0;consecutive<4;consecutive++){
      try{
        if(!d.pending){
          this.set('thinking',d.last?.action==='提问'&&d.history.at(-1)?.role==='学生'?'正在核对这道题…':'正在结合当前进度准备下一步…');
          const step=await this.request(d.retryStep?.consecutive??Math.min(2,consecutive),signal);
          if(token!==this.generation)return;
          delete d.retryStep;
          d.pending=step;
        }
        d.target=null;
        const step=d.pending;
        await this.narrate(step,token);
        if(token!==this.generation)return;
        if(step.action==='结束')return this.set('done',step.speech);
        if(autonomous()){
          if(interactive(step)||step.visual)return this.set('waiting',step.speech);
          if(consecutive===3)throw Error('format');
          continue;
        }
        if(leading()&&step.phase){
          if(needsResponse(d))return this.set('waiting',step.speech);
          if(consecutive===3){
            d.flow.next='checkin';
            d.pending=checkpoint(d);
            await this.narrate(d.pending,token);
            if(token===this.generation)this.set('waiting',d.last.speech);
            return;
          }
          continue;
        }
        if(step.checked||step.action==='提问'||(step.lab&&d.level==='从零开始')||consecutive===2||$('pace').value==='single')return this.set('waiting',step.speech);
      }catch(error){
        if(token!==this.generation)return;
        const reason=Object.hasOwn(failures,error.message)?failures[error.message]:'课堂连接或播放中断，请点继续重试。';
        const prefix=error.retried?'已自动重试，仍未成功。':'';
        const message=prefix+reason+' 已保留进度，可稍后说「继续」或点继续讲解。';
        if(!d.pending){
          d.retryStep={consecutive:d.retryStep?.consecutive??Math.min(2,consecutive),message};
          save(d);
        }
        this.set('paused',message);
        return;
      }
    }
  }
}
