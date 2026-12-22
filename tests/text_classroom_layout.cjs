// Render mixed prose and formulas through the real text classroom with a disposable lesson.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const base=process.env.CLASSROOM_URL||'http://127.0.0.1:8012';
const plan={id:'plan',goal:'写出二次型矩阵',steps:[],nodes:[{id:'a',title:'写出二次型对应的对称矩阵',status:'current'}]};
const question='先看一个具体例子——二次型 $f(x_1,x_2)=x_1^2+4x_1x_2+3x_2^2$，它的对称矩阵是什么？注意交叉项 $4x_1x_2$ 的系数要取半，分别放到 $a_{12}$ 和 $a_{21}$ 上。请写出这个矩阵。';
const lecture=String.raw`这次要弄清的是：一个二次型怎样写成 $x^{T}Ax$ 的形式，以及矩阵 $A$ 里每个位置该填什么数。

先看要处理的对象。二次型就是只含平方项和交叉项的多项式，比如 $f(x_1,x_2)=x_1^2+4x_1x_2+3x_2^2$。这里 $x_1^2$、$x_2^2$ 叫平方项，$4x_1x_2$ 叫交叉项。我们要找的矩阵 $A$ 满足 $f=x^{T}Ax$，其中 $x=\begin{pmatrix}x_1\\x_2\end{pmatrix}$。

**填法**有两条规则：
1. 平方项系数直接填在对角线上：$x_1^2$ 的系数 $1$ 填 $a_{11}$，$x_2^2$ 的系数 $3$ 填 $a_{22}$。
2. 交叉项 $x_ix_j$ 的系数取一半，分别填到 $a_{ij}$ 和 $a_{ji}$，所以 $a_{12}=a_{21}=2$。

$$A=\begin{pmatrix}1&2\\2&3\end{pmatrix}$$

验证一下：$x^{T}Ax=1\cdot x_1^2+2x_1x_2+2x_2x_1+3x_2^2=x_1^2+4x_1x_2+3x_2^2$，正好还原。`;
const snapshot={revision:1,working:false,completed:false,mode:'chat',active_agent:'lecturer',profile:{goal:plan.goal,background:''},plan,
  messages:[{id:'p',agent:'planner',text:question,status:'ai'},{id:'m',agent:'lecturer',text:lecture,status:'ai'}],tasks:[],evidence:[]};
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({reducedMotion:'reduce'});
 const errors=[];
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>errors.push(e.message));
 const old=process.env.PRE_LAYOUT;
 await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==base)return route.abort();
   const p=url.pathname;
   if(p.startsWith('/api/')){
     const json=p==='/api/sessions/layout'?{snapshot}:p==='/api/learning-library'?
       {library_id:'fixture',token:'local-test',courses:[],unassigned_sessions:[]}:{styles:[],explanations:[]};
     return route.fulfill({json});
   }
   if(old&&(p==='/'||p.startsWith('/assets/')))return route.fulfill({path:path.join(old,p==='/'?'index.html':p)});
   return route.continue();
 });
 try{
   fs.mkdirSync('.verification',{recursive:true});
   await page.goto(base+'/?lesson=layout');
   const msg=page.locator('.conversation-message.lecturer');
   await msg.waitFor();
   for(const width of [1140,1440,390]){
     await page.setViewportSize({width,height:1000});
     await page.evaluate(()=>document.fonts.ready);
     const data=await msg.evaluate(el=>{
       const body=el.querySelector('.conversation-message-text');
       const prose=[...body.childNodes].find(n=>n.nodeType===3&&n.textContent.includes('多项式'));
       const range=new Range(); range.selectNodeContents(prose);
       const longest=Math.max(...[...range.getClientRects()].map(r=>r.width));
       return {display:getComputedStyle(body).display,bodyWidth:body.clientWidth,scrollWidth:body.scrollWidth,
         height:body.clientHeight,lineWidth:Math.round(longest),bold:getComputedStyle(body.querySelector('strong')).display,
         header:getComputedStyle(el.firstElementChild).display,overflow:document.documentElement.scrollWidth>innerWidth};
     });
     console.log(width,data);
     if(old)break;
     await msg.screenshot({path:'.verification/text-classroom-'+width+'.png'});
     assert.equal(data.display,'block');
     assert.equal(data.header,'flex');
     assert.equal(data.bold,'inline');
     assert.ok(data.lineWidth>=Math.min(360,data.bodyWidth*0.8));
     assert.ok(data.scrollWidth<=data.bodyWidth+1&&!data.overflow);
     assert.ok(await msg.locator('.formula-inline .katex').count()>=15);
     assert.equal(await msg.locator('.formula-block .katex-display').count(),1);
     assert.equal(await page.locator('.formula-fallback').count(),0);
     assert.equal(await page.locator('.planner .conversation-message-text').evaluate(el=>getComputedStyle(el).display),'block');
   }
   assert.deepEqual(errors,[]);
 }catch(e){console.log(errors);await page.screenshot({path:'.verification/text-classroom-error.png'});throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
