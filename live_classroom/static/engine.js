import {checks,evaluate} from './checks.js';

function pauseFor(ms,signal){
  return new Promise(resolve=>{
    const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve()};
    const timer=setTimeout(done,ms);
    signal.addEventListener('abort',done,{once:true});
  });
}

// One writer owns the lesson cursor. Audio completion, not synthesis, advances it.
export class Classroom {
  constructor(beats, output, ask, render, cursor=0) {
    this.beats=beats; this.output=output; this.ask=ask; this.render=render;
    this.at=cursor; this.state='ready'; this.generation=0; this.history=[];
    this.interactive=true; this.check=null; this.hints=0;
    this.caption='点击开始，老师会逐步讲解。'; this.hold=false;
  }
  set(state, caption) {
    this.state=state;
    if(caption!==undefined) this.caption=caption;
    this.render(this);
  }
  cancel() {
    this.generation++;
    this.abort?.abort();
    this.output.stop();
    this.abort=new AbortController();
    return this.generation;
  }
  pause() {
    this.cancel();
    this.set('paused');
  }
  interrupt() {
    if(this.state==='listening') return;
    this.hold=['paused','ready','done'].includes(this.state);
    this.cancel();
    this.set('listening','我在听…');
  }
  async prompt(){
    const token=this.cancel();
    const q=this.check;
    this.set('asking',q.question);
    await this.output.say(q.question,this.abort.signal,()=>{});
    if(token===this.generation) this.set('waiting',q.question);
  }
  async play(from=this.at) {
    this.check=null;this.hints=0;
    const token=this.cancel();
    this.hold=false;
    for(let i=from;i<this.beats.length;i++){
      const b=this.beats[i];
      this.set('loading');
      const signal=this.abort.signal;
      const q=this.interactive?checks[i]:null;
      const speech=b.wait?(q?q.question:'我们来看看两个问号应该填多少。'):b.speech;
      await this.output.say(speech,signal,()=>{
        if(token!==this.generation) return;
        this.at=i;
        if(q&&b.wait)this.check=q;
        this.set(this.check?'asking':'playing',speech);
        const next=this.beats[i+1];
        if(q&&!b.wait)this.output.prepare(q.question);
        if(!q&&next&&!next.wait)this.output.prepare(next.speech);
      });
      if(token!==this.generation) return;
      if(q&&b.wait)return this.set('waiting');
      if(this.interactive&&i+1<this.beats.length){
        this.set('reflect');
        await pauseFor(1800,signal);
        if(token!==this.generation)return;
        if(q){this.check=q;return this.prompt()}
      }
    }
    this.set('done','本节结束。可以回看任意一步，或继续提问。');
  }
  resume(){
    if(this.check)return this.prompt();
    return this.play(this.state==='done'?0:this.at);
  }
  async answer(raw) {
    const text=raw.trim().slice(0,400);
    if(!text) return;
    const command=text.replace(/[，。！？、,!?\s]/g,'').replace(/\.$/,'');
    if(/^(老师)?(暂停|等一下|停一下|先停一下|停|稍等)$/.test(command)) return this.pause();
    if(/^(老师)?(继续|继续上课|接着讲|继续讲|重听|再讲一遍|重复一下)$/.test(command)) return this.resume();
    if(/^(嗯+|啊|哦+|好|好的)$/.test(command)){
      if(this.state==='listening') return this.hold?this.pause():this.resume();
      return;
    }
    const check=this.check;
    if(check&&/^(跳过|直接讲|下一步)$/.test(command))return this.play(this.at+1);
    const reveal=check&&command==='看解答';
    const score=check?evaluate(check,command):null;
    const wantsHint=check&&/^(提示|给点提示|给我提示|不知道|不会|我不会|不确定|没想好)$/.test(command);
    const hold=this.state==='listening'?this.hold:['paused','ready','done'].includes(this.state);
    const token=this.cancel(), signal=this.abort.signal;
    const history=this.history.map(m=>m.join('：')).join('\n').slice(-1800);
    this.history.push(['我',text]);
    this.set('thinking','正在结合这一步回答…');
    let feedback=null;
    if(reveal)feedback='答案是'+check.answer+'。'+check.explain;
    else if(score===true)feedback='答对了。'+check.explain;
    else if(score===false||wantsHint){
      const hint=check.hints[Math.min(this.hints++,check.hints.length-1)];
      feedback=(wantsHint?'':'再想一想。')+hint;
    }
    let received=false;
    try {
      const context=check?(history+'\n当前随堂问题：'+check.question).slice(-1800):history;
      const stream=feedback?[feedback]:this.ask({text,step:this.at,history:context},signal);
      for await(const phrase of stream){
        if(token!==this.generation) return;
        if(!phrase) continue;
        received=true;
        await this.output.say(phrase,signal,()=>{
          if(token===this.generation) this.set('answering',phrase);
        });
        if(token!==this.generation) return;
        this.history.push(['老师',phrase]);
      }
      if(!received) throw Error();
    } catch {
      if(token===this.generation) this.set('paused','答疑连接中断，请重试或继续听课。');
      return;
    }
    if(token!==this.generation) return;
    this.history=this.history.slice(-18);
    if(score===true||reveal) return this.play(this.at+1);
    if(check) return this.set('waiting',check.question);
    if(hold) return this.set('paused');
    return this.play(this.at);
  }
}
