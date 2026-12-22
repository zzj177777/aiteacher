import {useRef} from 'react';

// Students retain the last word. Append to an unsent draft and never submit a model result.
export default function useObservationDraft(input:string,setInput:(text:string)=>void,reveal:()=>void){
  const composer=useRef<HTMLTextAreaElement>(null);
  function insertObservation(text:string){
    const next=input?[input,text].join('\n'):text;
    if(next.length>4000)return false;
    reveal();
    setInput(next);
    requestAnimationFrame(()=>{
      const box=composer.current;
      if(!box)return;
      box.focus({preventScroll:true});
      box.setSelectionRange(next.length,next.length);
      box.scrollIntoView({block:'nearest'});
    });
    return true;
  }
  return {composer,insertObservation};
}
