'use strict';
const $=s=>document.querySelector(s);
const all=s=>Array.from(document.querySelectorAll(s));
const articles=all('article'),groups=all('nav details'),search=$('input'),results=$('#results');
function render(root){
  for(const el of root.querySelectorAll('[data-tex]:not([data-ready])')){
    katex.render(el.dataset.tex,el,{displayMode:el.classList.contains('block'),throwOnError:true,trust:false,strict:'error'});
    el.dataset.ready='1';
  }
}
const index=all('section:not(.practice),.item').map(el=>({
 id:el.id, title:el.firstElementChild.textContent,body:el.textContent.toLowerCase(),
 chapter:el.closest('article').querySelector('h1').textContent
}));
function openBook(){
 const id=location.hash.slice(1);
 const target=document.getElementById(id);
 const active=target?.closest('article')||articles[0];
 const i=articles.indexOf(active);
 search.value='';results.hidden=true;$('#book').hidden=false;
 document.body.classList.remove('menu');
 for(const [j,article] of articles.entries()){
   article.hidden=article!==active;
   groups[j].open=i===j;
 }
 for(const link of all('nav a'))link.classList.toggle('here',link.hash==='#'+(target?.closest('section')?.id||active.querySelector('section').id));
 render(active);
 if(target?.matches('details.answer'))target.open=true;
 const scroll=()=>{if(target?.closest('article'))target.scrollIntoView({block:'start'});else window.scrollTo(0,0)};
 scroll();document.fonts.ready.then(scroll);
}
function find(){
 const query=search.value.toLowerCase().trim();
 if(!query){openBook();return}
 document.body.classList.remove('menu');
 results.hidden=false;$('#book').hidden=true;results.replaceChildren();
 const hits=index.filter(x=>query.split(/\s+/).every(t=>x.body.includes(t)));
 const heading=document.createElement('h2');heading.textContent='找到 '+hits.length+' 条相关内容';results.append(heading);
 for(const hit of hits.sort((a,b)=>Number(b.title.includes(query))-Number(a.title.includes(query)))){
  const a=document.createElement('a');a.href='#'+hit.id;a.textContent=hit.chapter+'　/　'+hit.title;results.append(a);
 }
 window.scrollTo(0,0);
}
for(const [i,a] of articles.entries()){
 const foot=document.createElement('footer');
 for(const [j,caption] of [[i-1,'← 上一章'],[i+1,'下一章 →']])if(articles[j]){
  const link=document.createElement('a');link.href='#ch'+j;link.textContent=caption+'　'+articles[j].querySelector('h1').textContent;foot.append(link);
 }
 a.append(foot);
}
search.addEventListener('input',find);
window.addEventListener('hashchange',openBook);
document.addEventListener('click',e=>{const a=e.target.closest('a');if(a&&a.hash===location.hash){e.preventDefault();openBook()}});
$('#menu').onclick=()=>document.body.classList.toggle('menu');
$('#print').onclick=()=>{render($('#book'));document.fonts.ready.then(()=>window.print())};
let closed=[];
addEventListener('beforeprint',()=>{if(!$('#book'))return;render($('#book'));closed=all('.answer:not([open])');closed.forEach(d=>d.open=true)});
addEventListener('afterprint',()=>closed.forEach(d=>d.open=false));
openBook();
