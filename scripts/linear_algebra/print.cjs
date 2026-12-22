const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:960}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.resolve(process.argv[2])).href);
 await page.evaluate(async()=>{
  document.querySelectorAll('article').forEach(a=>a.hidden=false);
  document.querySelectorAll('details').forEach(a=>a.open=true);
  render(document.querySelector('#book'));
  document.body.offsetHeight;await document.fonts.ready;
 });
 await page.addStyleTag({content:'@page{size:A4;margin:0}'+require('fs').readFileSync(path.join(__dirname,'print.css'),'utf8')});
 const summary=await page.evaluate(async()=>{
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n};
 const originals=Array.from(document.querySelectorAll('article'));
 const pages=[],toc=[],warn=[];
 const addPage=(chapter,head)=>{
   const box=el('div','sheet'),top=el('div','running'),mid=el('div','folio'),base=el('div','page-end');
   top.append(el('b','','大学线性代数   /   '+chapter),el('span','',head));
   base.append(el('span','','概念、方法与习题'),el('b','',String(pages.length+1).padStart(2,'0')));
   box.append(top,mid,base);document.body.append(box);pages.push(box);return mid;
 };
 document.querySelector('.bar').remove();
 const cover=addPage('学习手册','全书目录');
 for(const [i,a] of originals.entries()){
  const ch=a.querySelector('h1').textContent, intro=a.querySelector('header');
  const row={title:ch,from:pages.length+1,lesson:[],index:i};
  toc.push(row);
  let dest;
  const start=head=>{dest=addPage(ch,head)};
  const fit=list=>{
    dest.append(...list);
    if(dest.scrollHeight>dest.clientHeight+1){
      list.forEach(x=>x.remove());return false
    }
    return true;
  };
  const assemble=(units,head)=>{
    const blocks=[];
    for(const el of units){
     if(['UL','OL'].includes(el.tagName)){
      [...el.children].forEach((li,j)=>{const b=el.cloneNode(false);b.start=j+1;b.append(li);blocks.push(b)});
     }else blocks.push(el)
    }
    for(let j=0;j<blocks.length;j++){
      const pack=[blocks[j]];
      if(/^H[23]$/.test(blocks[j].tagName)&&blocks[j+1]){
        while(blocks[j+1]?.classList.contains('callout'))pack.push(blocks[++j]);
        if(blocks[j+1])pack.push(blocks[++j]);
      }
      if(blocks[j+1]?.classList.contains('eq')&&pack.at(-1).textContent.length<90)pack.push(blocks[++j]);
      if(!fit(pack)){
        start(head);
        if(!fit(pack))throw Error('Too long '+pack[0].textContent.slice(0,25));
      }
    }
  };
  start('知识讲解');intro.id='ch'+i;dest.append(intro);
  for(const section of [...a.querySelectorAll('section:not(.practice)')]){
    const h=section.querySelector('h2');h.id=section.id;
    row.lesson.push(h.textContent.replace(/^\d\.\d\s/,''));
    assemble([...section.children],h.textContent);
  }
  const items=[...a.querySelectorAll('.item')];if(items.length){
    for(const sol of [false,true]){
      const hd=sol?'参考解答':'分层习题',type=sol?'a':'q';
      row[type]=pages.length+1;start(hd);dest.append(el('h1','',hd));
      if(!sol)dest.append(el('p','callout','先独立作答，再按题号核对。点击题目可跳至解析，点击解析标题可返回原题。'));
      for(const [number,item] of items.entries()){
        if(number===6){start(hd);dest.append(el('h1','',hd+' · 续'))}
        const part=el('div',sol?'task key':'task drill'),link=el('a','',item.querySelector('h3').textContent);
        const id=item.id.slice(1);part.id=type+id;link.href='#'+(sol?'q':'a')+id;
        part.append(link);
        const targets=sol?item.querySelectorAll('details > :not(summary)'):item.querySelectorAll(':scope > p,:scope > .eq');
        for(const node of targets)part.append(node.cloneNode(true));
        assemble([part],hd);
      }
    }
  }
 }
 document.querySelector('.layout').replaceChildren();
 const hero=el('div','front');hero.append(el('small','','大学数学    /    基础课程'),el('h1','','线性代数'),el('p','','六章笔记　·　38 个分节例题　·　72 道分层习题与解析'));
 const legend=el('div','legend');legend.append(el('span','','章节与要点'),el('span','','起始页　/　习题页　/　解答页'));cover.append(hero,legend);
 for(const r of toc){
   const line=el('a','tocline');line.href='#ch'+r.index;
   line.append(el('b','',(r.index>0&&r.index<7?'0'+r.index+'　':'')+r.title),
    el('span','',[r.from,r.q,r.a].filter(Boolean).map(x=>String(x).padStart(2,'0')).join('　/　')));
   if(r.q)line.append(el('small','',r.lesson.join(' · ')));
   cover.append(line);
 }
 document.body.offsetHeight;await document.fonts.ready;
 for(const [i,s] of pages.entries()){
   const f=s.querySelector('.folio');
   if(f.scrollHeight>f.clientHeight+1)warn.push([i+1,'height',f.scrollHeight-f.clientHeight]);
   for(const m of f.querySelectorAll('.block,.eq,p,li,.katex-display,.task'))if(m.scrollWidth>m.clientWidth+3)warn.push([i+1,m.className,m.scrollWidth-m.clientWidth,m.textContent.slice(0,20)]);
 }
 return {pages:pages.length,nav:toc.map(r=>[r.title,r.from,r.q,r.a]),warn,math:document.querySelectorAll('.katex').length,
   short:pages.map((s,i)=>[i+1,Math.round(s.querySelector('.folio').lastElementChild.getBoundingClientRect().bottom-s.getBoundingClientRect().top)]).filter(x=>x[1]<390)};
 });
 console.log(JSON.stringify(summary));assert.deepEqual(errors,[]);assert.deepEqual(summary.warn,[]);
 await page.pdf({path:path.resolve(process.argv[3]),printBackground:true,preferCSSPageSize:true,outline:true,tagged:true});
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
