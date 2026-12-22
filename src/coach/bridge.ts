// This function is serialized by Chrome. It must not close over extension state.
export function readEditor() {
  const slug = location.pathname.match(/^\/problems\/([a-z0-9-]+)(?:\/description)?\/?$/)?.[1];
  if (location.origin!=='https://leetcode.cn'||!slug) return null;
  type Model = {getLanguageId():string; getValue():string};
  type Editor = {getModel(): Model|null; getDomNode():HTMLElement|null};
  const monaco = (window as Window & {monaco?:{editor?:{getEditors?:()=>Editor[];getModels?:()=>Model[]}}}).monaco?.editor;
  const root = document.querySelector('.monaco-editor:not(.original)');
  let available = false, code = '', status = '未找到完整 Java 编辑器，请手动粘贴。';
  const editors = monaco?.getEditors?.().filter(e=>e.getDomNode()?.getBoundingClientRect().width)??[];
  const models = editors.length?editors.map(e=>e.getModel()):root?monaco?.getModels?.()??[]:[];
  if (models.length===1 && models[0]) {
    const model=models[0];
    if (model.getLanguageId()==='java') {
      const value=model.getValue();
      if (typeof value==='string'&&value.length<=20000) {available=true;code=value;status='已读取 Java 编辑器';}
      else status='代码超过 20,000 字符，请手动分享关键部分。';
    } else status='请在力扣选择 Java。';
  }
  return {slug,code,status,available};
}

declare const chrome: {
  tabs:{query:(q:{active:boolean;currentWindow:boolean})=>Promise<Array<{id?:number;url?:string}>>};
  scripting:{executeScript:(options:{target:{tabId:number};world:'MAIN';func:typeof readEditor})=>Promise<{result:ReturnType<typeof readEditor>}[]>};
  storage:{local:{get:(key:string)=>Promise<{coachKey?:string}>;set:(item:{coachKey:string})=>Promise<void>;remove:(key:string)=>Promise<void>}};
};
export const panel = location.protocol==='chrome-extension:';
export const site = panel?'http://127.0.0.1:8012':'';
export const savedToken = async()=> (await chrome.storage.local.get('coachKey')).coachKey||'';
export const saveToken = (coachKey:string)=>coachKey?chrome.storage.local.set({coachKey}):chrome.storage.local.remove('coachKey');

export async function currentTab(){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  const url=new URL(tab?.url||'about:blank');
  const slug=url.pathname.match(/^\/problems\/([a-z0-9-]+)(?:\/description)?\/?$/)?.[1];
  if(!tab?.id||url.origin!=='https://leetcode.cn'||!slug)throw Error('请打开力扣中国站的普通练习题页。');
  return {id:tab.id,slug};
}

export async function capture(slug:string, bound?:number){
  const tab=await currentTab();
  if(tab.slug!==slug || (bound!==undefined&&tab.id!==bound))throw Error('练习页已切换，请回到当前题，或重新连接。');
  const [item]=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:readEditor});
  const data=item?.result;
  if(data?.slug!==slug||typeof data.code!=='string'||data.code.length>20000||
     typeof data.available!=='boolean'||typeof data.status!=='string')throw Error('未获取当前题的编辑器内容。');
  return {...data,tab:tab.id};
}
