// Compile the curated source into a self-contained reader and a retrieval export.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'), src=path.join(root,'backend/resources/linear_algebra_notes');
const out=path.resolve(process.argv[2]||path.join(root,'public/assets/notes'));
const katex=require('katex'), dist=path.dirname(require.resolve('katex'));
const read=f=>fs.readFileSync(f,'utf8');
const html=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const raw=Array.from({length:8},(_,i)=>read(path.join(src,'0'+i+'.md')).trim());
const catalog=[],links=[],parts=[];
let equations=0,examples=0,questions=0;
function inline(s){
 return s.split(/(\$\$[^\n$]+\$\$|\$[^\n$]+\$)/).map((v,i)=>{
   if(i%2===0){
     assert(!v.includes('$'),v);
     return html(v).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
   }
   const block=v.startsWith('$$'),m=block?2:1,tex=v.slice(m,-m);
   katex.renderToString(tex,{displayMode:block,throwOnError:true,strict:'error',trust:false});
   equations++;
   return '<span class="formula'+(block?' block':'')+'" data-tex="'+html(tex)+'">'+html(tex)+'</span>';
 }).join('');
}
function prose(md){
 return md.trim().split(/\n\s*\n/).map(p=>{
  if(/^### /.test(p))return '<h3>'+inline(p.slice(4))+'</h3>';
  if(/^(- |1\. )/.test(p)){
   const tag=p[0]==='-'?'ul':'ol';
   return '<'+tag+'>'+p.split('\n').map(item=>'<li>'+inline(item.replace(/^(- |\d+\. )/,''))+'</li>').join('')+'</'+tag+'>';
  }
  if(p.startsWith('$$'))return '<div class="eq">'+inline(p)+'</div>';
  return '<p'+(/^\*\*(先修|考点)\*\*/.test(p)?' class="callout"':'')+'>'+inline(p)+'</p>';
 }).join('\n');
}
const mapping=[
 [],
 ['determinant determinant2x2','determinant','determinantProperties determinantTriangular','cofactor','determinantProperties','cramer'],
 ['matrixShape matrix','matrixPower matrix','elimination elementaryMatrices','inverse adjugateInverse','rank','inverse'],
 ['span','span basis','independence independenceTest','rank basis','basisCoordinates rank','inner','gram inner'],
 ['systemModel elimination','systems rankConsistency','homogeneous parametric','nonhomogeneous systemVerify','rankConsistency parametric','systemVerify systems'],
 ['eigen characteristic','eigenspace multiplicity','characteristic matrixPower','transform diagonal','spectral gram','matrixPower'],
 ['form','congruence','canonical','spectral','congruence','principalMinors quadraticForm','spectral quadraticForm']
];
const qmap=[[],[1,1,2,3,4,3,5,5,5,6,3,4],[1,1,1,4,2,6,5,4,2,6,5,2],[1,2,3,6,5,4,3,7,6,2,7,5],[1,3,2,4,1,3,4,2,5,6,3,4],[1,3,2,3,2,4,6,5,4,4,4,5],[1,1,1,5,3,3,4,6,6,3,6,7]];
const points=JSON.parse(read(path.join(src,'../knowledge_graphs/linear-algebra.json'))).points;
function splitHead(text){const n=text.indexOf('\n');return [text.slice(0,n).trim(),text.slice(n+1).trim()]}
for(const [ch,md] of raw.entries()){
 const [first,...rest]=md.split(/^## /m), [name,intro]=splitHead(first.slice(2));
 const title=name.replace(/^第.章 /,'');
 const lesson=ch>0&&ch<7;
 let aria=lesson?'第 '+ch+' 章':ch===0?'导读':'附录';
 let nav='<details><summary>'+html(name)+'</summary>', body='<article id="ch'+ch+'"><header><small>'+aria+'</small><h1>'+title+'</h1>'+prose(intro)+'</header>';
 function add(id,t,content,cls=''){
   nav+='<a href="#'+id+'">'+html(t)+'</a>';
   body+='<section class="'+cls+'" id="'+id+'"><h2>'+html(t)+'</h2>'+content+'</section>';
 }
 const sections=lesson?rest.slice(0,-2):rest;
 if(lesson)assert.equal(sections.length,mapping[ch].length);
 for(const [i,text] of sections.entries()){
   const [t,content]=splitHead(text),id='s'+ch+'-'+(i+1);
   const row={id,chapter:ch,chapter_title:title,title:t,type:lesson?'lesson':'guide',graph_ids:lesson?mapping[ch][i].split(' '):[]};
   if(lesson){
     assert(t.startsWith(ch+'.'+(i+1)+' '));
     row.prerequisites=content.match(/^\*\*先修\*\* (.*)/m)[1];
     row.exam_points=content.match(/^\*\*考点\*\* (.*)/m)[1];
     assert(content.includes('### 例 '+ch+'.'+(i+1)+' '));examples++;
   }
   catalog.push({...row,markdown:content});
   add(id,t,prose(content));
 }
 if(lesson){
   const [qs,ans]=rest.slice(-2).map(t=>t.split(/^### /m).slice(1));
   assert.equal(qs.length,12);assert.equal(ans.length,12);
   let items='';
   for(const [i,v] of qs.entries()){
     const [t,q]=splitHead(v),[b,a]=splitHead(ans[i]);
     const no=ch+'-'+String(i+1).padStart(2,'0');
     assert.equal(t,b);assert(t.startsWith(no+' ') && a && q);
     const parent='s'+ch+'-'+qmap[ch][i],level=t.split(' ')[1];
     const fields={chapter:ch,chapter_title:title,title:t,lesson_id:parent,difficulty:level,graph_ids:catalog.find(c=>c.id===parent).graph_ids};
     catalog.push({...fields,id:'q'+no,type:'question',answer_id:'a'+no,markdown:q},
       {...fields,id:'a'+no,type:'solution',question_id:'q'+no,markdown:a});
     questions++;
     items+='<div class="item" id="q'+no+'"><h3>'+html(t)+'</h3>'+prose(q)+'<details class="answer" id="a'+no+'"><summary>查看解答</summary>'+prose(a)+'</details><a class="review" href="#'+parent+'">回看 '+ch+'.'+qmap[ch][i]+' ↗</a></div>';
   }
   add('practice'+ch,'分层习题',items,'practice');
 }
 links.push(nav+'</details>');parts.push(body+'</article>');
}
assert.deepEqual(new Set(catalog.flatMap(r=>r.graph_ids)),new Set(Object.keys(points)));
assert.equal(questions,72);
const css=read(path.join(dist,'katex.min.css')).replace(/src:url\(fonts\/([^)]+\.woff2)\)[^}]+/g,(_,font)=>
 'src:url(data:font/woff2;base64,'+fs.readFileSync(path.join(dist,'fonts',font)).toString('base64')+') format("woff2")');
const book='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>大学线性代数 · 笔记与习题</title><style>'+css+read(path.join(__dirname,'reader.css'))+'</style></head><body>'+
 '<div class="bar"><button id="menu">目录</button><b>大学线性代数</b><input type="search" aria-label="检索笔记" placeholder="搜索概念、考点、题号…"><button id="print">打印</button></div>'+
 '<div class="layout"><nav><div class="label">全书目录</div>'+links.join('')+'</nav><main><div id="results" hidden></div><div id="book">'+parts.join('')+'</div></main></div>'+
 '<!-- KaTeX\n'+read(path.join(dist,'../LICENSE'))+'--><script>'+read(path.join(dist,'katex.min.js')).replace(/<\/script/gi,'<\\/script')+'</script><script>'+read(path.join(__dirname,'reader.js'))+'</script></body></html>';
fs.mkdirSync(out,{recursive:true});
fs.writeFileSync(path.join(out,'linear-algebra.html'),book);
if(process.argv[3]){
 const data=path.resolve(process.argv[3]);
 fs.mkdirSync(data,{recursive:true});
 fs.writeFileSync(path.join(data,'大学线性代数.md'),'# 大学线性代数 · 笔记与习题\n\n'+raw.join('\n\n---\n\n')+'\n');
 fs.writeFileSync(path.join(data,'linear-algebra.jsonl'),catalog.map(x=>JSON.stringify(x)).join('\n')+'\n');
}
console.log({examples,questions,equations,records:catalog.length,characters:raw.join('').length});
