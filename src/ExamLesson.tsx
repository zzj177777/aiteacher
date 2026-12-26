import {useLayoutEffect,useRef} from 'react';
import {ChevronDown,Pin} from 'lucide-react';
import RichText from './RichText';
import './exam-lesson.css';

export type ExamLesson = {
  stage:'worked'|'method'|'practice'|'done';
  kind:string;
  number:string;
  paper_id:string;
  item_id:string;
  revision:number;
  checked:boolean;
  approved:boolean;
  issue?:boolean;
};

export function originalLink(lesson:ExamLesson){
  return '/exam-analysis?'+new URLSearchParams({bank:lesson.paper_id,question:lesson.item_id});
}

export function lessonNext(stage:ExamLesson['stage']){
  if(stage==='worked')return {label:'提炼通用方法 →',event:'chat_continue'};
  return {label:stage==='method'?'做一道变式':'再练一道变式',event:'study_transfer'};
}

export function QuestionPin({source,lesson,place}:{
  source:{id:string;text:string};lesson:ExamLesson;place:'chat'|'board'|'experiment';
}){
  const ref=useRef<HTMLDetailsElement>(null);
  // Reserve exactly the visible question height when jumping to a later explanation.
  useLayoutEffect(()=>{
    const card=ref.current,parent=card?.parentElement;
    if(!card||!parent||place!=='chat')return;
    const measure=()=>parent.style.setProperty('--question-height',card.offsetHeight+'px');
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(card);
    return ()=>{observer.disconnect();parent.style.removeProperty('--question-height');};
  },[place]);
  return <details ref={ref} className={'question-pin question-pin-'+place} open={lesson.stage!=='practice'}
    data-lesson-kind="original" data-message-id={source.id}>
    <summary>
      <span><Pin size={14}/>原题 · 第 {lesson.number||'?'} 题</span>
      <span className="pin-action"><span className="pin-hide">收起</span><span className="pin-show">展开原题</span><ChevronDown size={15}/></span>
    </summary>
    <div className="question-pin-body" tabIndex={0} aria-label="原题内容"><RichText text={source.text}/></div>
  </details>;
}

function jumpTo(section:string){
  if(section==='original'){
    const pin=document.querySelector<HTMLDetailsElement>('.question-pin-chat');
    if(pin){
      pin.open=true;
      pin.querySelector('.question-pin-body')?.scrollTo(0,0);
      pin.scrollIntoView({block:'nearest'});
      return;
    }
  }
  const cards=document.querySelectorAll<HTMLElement>('[data-lesson-kind="'+section+'"]');
  cards[cards.length-1]?.scrollIntoView({block:'start'});
}

export function LessonActions({lesson,disabled,send}:{
  lesson:ExamLesson;disabled:boolean;send:(kind:string)=>void;
}){
  const {stage}=lesson;
  const next=lessonNext(stage);
  return <div className="teaching-shortcuts lesson-actions">
    {stage==='practice'?
      <button type="button" disabled={disabled} onClick={()=>send('chat_example')}>给点提示</button>:
      <>
        <button type="button" className="lesson-next" disabled={disabled}
          onClick={()=>send(next.event)}>
          {next.label}
        </button>
        <button type="button" disabled={disabled} onClick={()=>send('chat_example')}>换个例子讲</button>
      </>}
    <button type="button" onClick={()=>jumpTo('original')}>回看原题</button>
  </div>;
}

export function LessonRoute({lesson}:{lesson:ExamLesson}){
  const steps=[
    ['original','原题'],
    ['worked','读题与推导'],
    ['method','提炼通用方法'],
    ['practice','变式练习']
  ];
  const current=lesson.issue?0:lesson.stage==='done'?steps.length:steps.findIndex(([k])=>k===lesson.stage);
  return <nav className="lesson-route" aria-label="小课导航">
    <strong>讲题小课</strong>
    {steps.map(([key,title],i)=>
      <button type="button" key={key} disabled={i>current} aria-current={i===current?'step':undefined}
        onClick={()=>jumpTo(key)}>
        <span>{i===0?'题':'0'+i}</span>{title}
      </button>)}
    <small>只有变式作答会计入学习档案。使用提示后，会标记为在帮助下完成。</small>
  </nav>;
}
