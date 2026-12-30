// A journal of delivered actions and observed answers. No predicted next action.
export const autonomous=()=>document.getElementById('pace').value==='agent';
export const interactive=step=>step?.dialogue||step?.action==='提问';
const stop=/^(?:林?老师)?请?(?:总结下课|下课|结束这节课|结束课程|今天先到这里|今天就到这|可以下课了|收尾)$|^请现在结束这节课/;

export function context(d){
  const journal=d.tutor||{};
  const turn=d.history.at(-1);
  const input=turn?.role==='学生'?turn.text:'';
  return {
    opening:!d.count&&!d.interrupted,
    finish:stop.test(input.replace(/[，。！？、,!?\s]/g,'')),
    plan:journal.plan||[],recent:journal.recent||[],observations:journal.observations||[],
    invited:!!(input&&d.last?.agent?.closing&&!d.interrupted),
    has_attempt:!!journal.attempted,
    streak:input?0:journal.streak||0
  };
}

export function commit(d,step){
  const j=d.tutor??={plan:[],recent:[],observations:[],streak:0};
  j.recent=[...j.recent,step.action+' · '+step.title].slice(-6);
  if(step.agent)j.plan=step.agent.plan;
  const turn=d.history.at(-1);
  if(turn?.role==='学生'||interactive(step))j.streak=0;
  if(step.observation){
    const q=step.assessed;
    j.observations=[...j.observations,{
      problem:[q.prompt,...q.board].join(' ').slice(0,240),answer:turn.text,
      verdict:step.verdict,method:step.method,feedback:step.speech,assisted:step.assisted
    }].slice(-6);
    if(['correct','incorrect'].includes(step.verdict)){
      j.attempted=true;
      d.results??=[...(d.flow?.results||[])];
      const mark=step.verdict==='incorrect'?'待订正':step.assisted?'提示、重试或独立性待确认时答对':'答对';
      d.results.push(mark+' · '+(d.last?.title||'课堂练习'));
      d.results=d.results.slice(-12);
    }
  }else if(!interactive(step)){
    j.streak=Math.min(3,j.streak+1);
  }
}
