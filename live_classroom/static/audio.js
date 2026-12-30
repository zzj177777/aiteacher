const post=(path,data,signal,lesson)=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Live':'1',...(lesson?{'X-Lesson':lesson}:{})},body:JSON.stringify(data),signal});

export async function* ask(body,signal){
  const r=await post('/ask',body,signal);
  if(!r.ok) throw Error();
  const reader=r.body.pipeThrough(new TextDecoderStream()).getReader();
  let text='';
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      const lines=(text+value).split('\n');
      text=lines.pop();
      for(const line of lines)if(line)yield JSON.parse(line);
    }
  } finally { await reader.cancel(); }
}

function delay(ms,signal){
  return new Promise(resolve=>{
    const timer=setTimeout(resolve,ms);
    signal.addEventListener('abort',()=>{clearTimeout(timer);resolve()},{once:true});
  });
}
export class Narrator {
  constructor(voice,rate,notice){
    this.voice=voice;this.rate=rate;this.notice=notice;this.cache=new Map();
  }
  stop(){
    if(this.utterance) speechSynthesis.cancel();
    this.audio?.pause();
    this.utterance=null;
  }
  prepare(text){
    const mode=this.voice.value;
    if(!['native','cloud'].includes(mode)||text.length>240) return;
    const key=mode+text;
    if(!this.cache.has(key)){
      if(this.cache.size>24)this.cache.delete(this.cache.keys().next().value);
      const task=post(mode==='native'?'/native':'/voice',{text},AbortSignal.timeout(20000),this.lessonId)
        .then(res=>res.ok?res.blob():null).catch(()=>null);
      this.cache.set(key,task);
    }
    return this.cache.get(key);
  }
  async say(text,signal,onStart){
    if(signal.aborted)return;
    const speed=Number(this.rate.value);
    let started=false;
    const start=()=>{if(!started&&!signal.aborted){started=true;onStart()}};
    const mode=this.voice.value;
    if(['native','cloud'].includes(mode)){
      const blob=await this.prepare(text);
      if(signal.aborted)return;
      if(blob){
        const url=URL.createObjectURL(blob);
        const audio=this.audio=new Audio(url);
        audio.playbackRate=speed;
        const finished=await new Promise(resolve=>{
          const timer=setTimeout(()=>{audio.pause();resolve(false)},Math.max(16000,text.length*650/speed));
          const finish=ok=>{clearTimeout(timer);resolve(ok)};
          audio.onplaying=start;
          audio.onended=()=>finish(true);
          audio.onerror=()=>finish(false);
          signal.addEventListener('abort',()=>{audio.pause();finish(true)},{once:true});
          audio.play().catch(()=>finish(false));
        });
        URL.revokeObjectURL(url);
        if(finished||signal.aborted)return;
      }
      this.cache.delete(mode+text);
      this.voice.value='local';
      this.notice('音频合成不可用，已切换浏览器朗读。');
    }
    if(this.voice.value==='local' && window.speechSynthesis){
      const utterance=this.utterance=new SpeechSynthesisUtterance(text);
      utterance.lang='zh-CN';utterance.rate=speed;
      const finished=await new Promise(resolve=>{
        const timer=setTimeout(()=>{if(!started){finish(false);speechSynthesis.cancel()}},4000);
        const limit=setTimeout(()=>{finish(false);speechSynthesis.cancel()},Math.max(14000,text.length*520/speed));
        function finish(ok){clearTimeout(timer);clearTimeout(limit);resolve(ok)}
        utterance.onstart=start;
        utterance.onend=()=>finish(true);
        utterance.onerror=()=>finish(false);
        signal.addEventListener('abort',()=>finish(true),{once:true});
        speechSynthesis.speak(utterance);
      });
      if(finished||signal.aborted)return;
      this.notice('系统朗读不可用，已切换静音字幕。');
      this.voice.value='mute';
    }
    start();
    await delay(Math.max(1700,text.length*220)/speed,signal);
  }
}

export function browserListen(cb){
  const Recognizer=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognizer)throw Error('请使用支持语音识别的 Chrome，或配置豆包 ASR。');
  const rec=new Recognizer();
  rec.lang='zh-CN';rec.interimResults=true;rec.continuous=true;
  let stopped=false;
  rec.onresult=e=>{
    if(stopped)return;
    for(let i=e.resultIndex;i<e.results.length;i++){
      const r=e.results[i],text=r[0].transcript.trim();
      if(!text)continue;
      if(r.isFinal)cb.final(text);
      else cb.partial(text);
    }
  };
  rec.onerror=e=>{if(!stopped&&e.error!=='no-speech')cb.error('浏览器识别不可用，请检查麦克风权限和网络，或使用打字。')};
  rec.onend=()=>{if(!stopped)setTimeout(()=>{if(!stopped)try{rec.start()}catch{cb.error('麦克风已断开。')}},250)};
  rec.start();
  return ()=>{stopped=true;rec.abort()};
}

export async function cloudListen(cb,lesson){
  const capture=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}});
  let context,wire,stopped=false;
  const stop=()=>{
    stopped=true;
    capture.getTracks().forEach(t=>t.stop());
    context?.close();
    if(wire?.readyState===1)wire.send('end');
    else wire?.close();
  };
  try{
    context=new AudioContext({sampleRate:16000});
    await context.resume();
    await context.audioWorklet.addModule('/pcm.js');
    const work=new AudioWorkletNode(context,'capture');
    wire=new WebSocket('ws://'+location.host+'/listen'+(lesson?'?lesson_id='+encodeURIComponent(lesson):''));
    wire.onmessage=e=>{
      if(stopped)return;
      const data=JSON.parse(e.data);
      if(data.type==='ready'){
        work.port.onmessage=({data})=>{if(!stopped&&wire.readyState===1)wire.send(data)};
        context.createMediaStreamSource(capture).connect(work);
        work.connect(context.destination);
      }else cb[data.type]?.(data.text);
    };
    wire.onclose=()=>{if(!stopped)cb.error('豆包识别连接中断，请检查 ASR 权限，或改用打字。')};
    return stop;
  }catch(e){stop();throw e}
}
