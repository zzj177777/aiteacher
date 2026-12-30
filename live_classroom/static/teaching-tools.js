// Lazy-load the same validated visual components as the main lesson reader.
let loading;
function widget(){
  if(!loading){
    const css=document.createElement('link');
    css.rel='stylesheet';css.href='/teaching-tools/style.css';
    document.head.append(css);
    loading=import('/teaching-tools/widget.js').catch(error=>{
      css.remove();loading=null;throw error;
    });
  }
  return loading;
}

export function presenter(onDraft){
  const host=document.createElement('div');
  host.className='visual-host digital-classroom';
  host.hidden=true;
  document.getElementById('board').after(host);
  let current,unmount;
  return step=>{
    const spec=step?.visual;
    const key=spec?.id||step?.visual_warning;
    if(current===key)return;
    current=key;
    unmount?.();
    unmount=null;
    host.replaceChildren();
    host.hidden=!key;
    document.getElementById('room').classList.toggle('with-visual',!!spec);
    if(!key)return;
    host.textContent=spec?'正在准备演示…':step.visual_warning;
    if(!spec)return;
    widget().then(module=>{
      if(key!==current)return;
      host.replaceChildren();
      unmount=module.mount(host,spec,onDraft);
    }).catch(()=>{
      if(key===current)host.textContent='演示暂时无法打开，可以继续听讲。';
    });
  };
}

export function previousDemo(step){
  if(!step?.visual?.stem)return;
  const view=document.querySelector('.visual-host .mx-demo');
  return {stem:step.visual.stem,method:view?.dataset.method||step.visual.demo.method,
    index:Number(view?.dataset.index||0)};
}

export function navigateDemo(command){
  if(!['上一步','下一步','复位'].includes(command))return false;
  const buttons=document.querySelectorAll('.visual-host .mx-controls button');
  const button=Array.from(buttons).find(el=>el.textContent===command);
  if(!button)return false;
  button.click();
  return true;
}
