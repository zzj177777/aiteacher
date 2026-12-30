import {scope} from './memory.js';
import {el,button,library} from './learning.js';

// Completed lessons outlive the rotating list of resumable sessions.
function transact(mode,run){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('live-classroom-notes'+scope(),1);
    req.onupgradeneeded=()=>req.result.createObjectStore('lessons',{keyPath:'id'});
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction('lessons',mode);
      let value;
      tx.oncomplete=()=>resolve(value);
      tx.onabort=()=>reject(tx.error);
      run(tx.objectStore('lessons'),result=>{value=result});
      db.close();
    };
  });
}

export function keepNote(d){
  const {id,goal,stamp,count,level,notes,memory,practice,flow}=d;
  const copy=structuredClone({id,goal,stamp,count,level,notes,memory,practice,results:d.results||flow?.results||[]});
  return transact('readwrite',(store,done)=>{
    const previous=store.get(id);
    previous.onsuccess=()=>{
      // A deleted note stays deleted when an old classroom is reopened.
      if(!previous.result||previous.result.count<count)store.put(copy);
      else if(previous.result.deleted)return done(false);
      done(true);
    };
  });
}

export function importCompleted(){
  return Promise.all(library().filter(d=>d.last?.action==='结束'&&d.notes?.length).map(keepNote));
}

export async function notebook(container,view,query=''){
  const host=el('div','','notebook');
  container.append(host);
  try{
    const entries=await transact('readonly',(store,done)=>{
      const all=store.getAll();
      all.onsuccess=()=>done(all.result.filter(d=>!d.deleted).sort((a,b)=>b.stamp-a.stamp));
    });
    const search=el('input'),list=el('div');
    search.type='search';
    search.value=query;
    search.placeholder='搜索课题、板书或老师的讲解';
    search.setAttribute('aria-label','搜索笔记');
    host.append(search,el('p','已结课笔记保存在当前浏览器。清除站点数据前请先导出。'),list);
    function render(){
      const keyword=search.value.trim().toLowerCase();
      list.replaceChildren();
      for(const d of entries){
        if(d.deleted)continue;
        const text=[d.goal,d.memory,...d.practice,...d.notes.flatMap(n=>[n.title,n.speech,...n.board])];
        if(keyword&&!text.join(' ').toLowerCase().includes(keyword))continue;
        const row=el('div','','note-entry');
        const read=button('',()=>view(d,search.value));
        const date=new Date(d.stamp).toLocaleDateString('zh-CN');
        read.append(el('span',date+'　·　'+d.level+'　·　'+d.notes.length+' 段'),
          el('strong',d.goal),el('div',d.memory||d.notes.at(-1)?.speech));
        const remove=button('删除',async()=>{
          if(!confirm('从「我的笔记」删除《'+d.goal+'》？课堂存档不受影响。'))return;
          try{
            await transact('readwrite',store=>store.put({id:d.id,count:d.count,deleted:true}));
            d.deleted=true;render();
          }catch{remove.textContent='删除失败'}
        });
        row.append(read,remove);list.append(row);
      }
      if(!list.childElementCount)list.append(el('p',keyword?'没有匹配的笔记，试试其他关键词。':'还没有笔记。完成一节课后，笔记会自动存到这里。'));
    }
    search.oninput=render;
    render();
  }catch{host.append(el('p','无法读取本机笔记。请检查浏览器存储权限。'))}
}

const amount=value=>value==null?'未计价':value>0&&value<.0001?'低于 ¥0.0001':'¥'+value.toFixed(4);
export function bill(id){
  const box=el('div','正在汇总本节费用…','lesson-bill');
  box.setAttribute('aria-live','polite');
  async function load(round=0){
    try{
      const response=await fetch('/lesson-bill',{method:'POST',headers:{'X-Live':'1','X-Lesson':id},
        signal:AbortSignal.timeout(5000)});
      if(!response.ok)throw Error();
      const b=await response.json();
      if(!box.isConnected)return;
      if(!b.calls){box.textContent='本节暂无可查的计费记录';return}
      const headline=el('div','','bill-total');
      headline.append(el('b',b.pending||b.unpriced?'已计价部分估算':'本节预估费用'),el('strong',amount(b.cost)));
      const detail=el('details');
      detail.open=!!box.querySelector('details[open]');
      detail.append(el('summary','费用明细'));
      const row=(label,value)=>{const line=el('div','','bill-line');line.append(el('span',label),el('b',value));detail.append(line)};
      row('授课 '+b.lesson+' 次 · 含重试 '+b.retry+' 次',b.lesson?amount(b.lesson_cost):'—');
      row('开放题评阅 '+b.review+' 次',b.review?amount(b.review_cost):'—');
      row('云朗读 · '+b.chars+' 计费字符',b.chars?amount(b.tts_cost):'—');
      row('云识别 · '+b.seconds.toFixed(1)+' 秒',b.seconds?amount(b.asr_cost):'—');
      detail.append(el('p','输入 '+b.incoming+' tokens，含已知缓存命中 '+b.hit+'，输出 '+b.outgoing+' tokens。'+
        (b.cache_unknown?'未报告缓存的输入按未命中估算。':'')+b.models.join(' · ')));
      detail.append(el('p','按公开按量单价估算，未扣除套餐和赠送额度。节假日折扣可能有差异，以服务商账单为准。'));
      box.replaceChildren(headline,detail);
      if(b.unpriced)box.append(el('p',b.unpriced+' 次请求缺少用量或单价，未计入金额。'));
      if(b.pending){
        box.append(el('p',b.pending+' 次请求尚未结算。'));
        if(round<6)setTimeout(()=>{if(box.isConnected)load(round+1)},1000*(round+1));
        else box.append(button('刷新费用',()=>load()));
      }
    }catch{
      box.replaceChildren(el('span','暂时无法查询费用。'),button('重新查询',()=>load()));
    }
  }
  load();
  return box;
}
