import {useEffect,useRef,useState} from 'react';
import type {Dispatch,SetStateAction} from 'react';

type Recognition={
  lang:string;start:()=>void;stop:()=>void;abort:()=>void;continuous:boolean;
  onresult:(e:{resultIndex:number;results:ArrayLike<{0:{transcript:string};isFinal:boolean}>})=>void;
  onerror:(e:{error:string})=>void;onend:()=>void;
};
type MicWindow=Window&{SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
// Keep Java examples literal and render the small set of formatting used in coach replies.
function prose(text:string){
  return text.replace(/^#{1,6}[ \t]+(.+)$/gm,'**$1**')
    .split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((token,i)=>{
      if(i%2===0)return token;
      return token.startsWith('`')?<code key={i}>{token.slice(1,-1)}</code>:<strong key={i}>{token.slice(2,-2)}</strong>;
    });
}

export function Reply({value}:{value:string}){
  return <div className="jc-reply">{value.split('```').map((part,i)=>i%2
    ?<pre key={i}>{part.replace(/^java\s*/i,'').trimEnd()}</pre>:<span key={i}>{prose(part.replace(/\n{1,2}$/,""))}</span>)}</div>;
}

export function useVoice(setText:Dispatch<SetStateAction<string>>, setError:(s:string)=>void, loadAudio?:(i:number)=>Promise<Blob>){
  const [listening,setListening]=useState(false),[playing,setPlaying]=useState(-1);
  const utterance=useRef<SpeechSynthesisUtterance|null>(null);
  const voice=useRef<Recognition|null>(null),audio=useRef<HTMLAudioElement|null>(null);
  useEffect(()=>()=>{voice.current?.abort();stopAudio();},[]);
  function record(){
    if(listening){voice.current?.stop();return;}
    const w=window as MicWindow,Ctor=w.SpeechRecognition||w.webkitSpeechRecognition;
    if(!Ctor){setError('此浏览器未提供语音识别，请使用 Chrome 或系统听写。');return;}
    try{
      setError('');stopAudio();
      const rec=new Ctor();voice.current=rec;rec.lang='zh-CN';rec.continuous=true;
      rec.onresult=e=>{
        for(let i=e.resultIndex;i<e.results.length;i++){
          const r=e.results[i];
          if(r.isFinal)setText(old=>(old+r[0].transcript).slice(0,2500));
        }
      };
      rec.onend=()=>setListening(false);
      rec.onerror=e=>{if(e.error!=='aborted')setError('听写未完成，请检查麦克风权限与网络，也可用系统听写。');setListening(false);};
      rec.start();setListening(true);
    }catch{setError('无法启用麦克风，请用系统听写或键盘输入。');setListening(false);}
  }
  function stopAudio(){
    if(utterance.current){utterance.current=null;window.speechSynthesis.cancel();}
    if(audio.current){audio.current.pause();URL.revokeObjectURL(audio.current.src);audio.current=null;}
    setPlaying(-1);
  }
  async function speak(i:number,text=''){
    if(playing!==-1){stopAudio();return;}
    setPlaying(i);setError('');
    if(!loadAudio){
      if(!window.speechSynthesis){setPlaying(-1);setError('此浏览器未提供朗读功能。');return;}
      const first=text.split('```')[0].replace(/[#*`]/g,'').trim().slice(0,350);
      if(!first){setPlaying(-1);setError('没有可朗读的文字。');return;}
      const part=new SpeechSynthesisUtterance(first);
      part.lang='zh-CN';utterance.current=part;
      part.onend=part.onerror=()=>{if(utterance.current===part){utterance.current=null;setPlaying(-1);}};
      window.speechSynthesis.speak(part);return;
    }
    const player=new Audio();audio.current=player;
    try{
      const blob=await loadAudio(i);
      if(audio.current!==player)return;
      player.src=URL.createObjectURL(blob);player.onended=stopAudio;await player.play();
    }catch(e){stopAudio();setError((e as Error).message);}
  }

  return {listening,playing,record,speak,stopAudio,stopListening:()=>voice.current?.stop()};
}
