// Synthetic provider, real B generation, validation and widgets. See README for isolated ports.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const inputs=[];
const board='$\\begin{vmatrix}1&2\\\\3&4\\end{vmatrix}$';
function reply(data){
  const step=(action,say,visual,write=board)=>({action,title:'二阶行列式',memory:'行列式',
    frames:[{say,write}],plan:['计算行列式'],purpose:'按行消元',visual});
  if(data.agent.opening)return step('交流','你好，我是林老师。学过行列式吗？',null,'行列式');
  const text=data.history.at(-1).text;
  if(text.includes('几何'))return step('讲解','看箭头。',{tool:'draw_geometry',objects:[{kind:'vector',coords:['0','0','2','1']}]},'几何');
  if(text.includes('动画'))return step('讲解','观察动点。',{tool:'animate_scene',objects:[{kind:'point',coords:['t','t']}]},'动点');
  if(text.includes('黎曼'))return step('讲解','试试调节矩形数量。',{tool:'draw_riemann_sum',expression:'x^2',a:0,b:1},'面积');
  if(text.includes('流程图'))return step('讲解','先看顺序。',{tool:'draw_diagram',diagram:'flowchart TD\n A[识别] --> B[消元]'},'流程图');
  if(text.includes('思维导图'))return step('讲解','梳理一下。',{tool:'draw_mindmap',markdown:'# 行列式\n## 消元\n## 展开'},'知识点');
  if(text.includes('画函数'))return step('讲解','观察函数顶点。',{tool:'draw_function',expression:'x^2-1'},'$y=x^2-1$');
  if(text.includes('实验台'))return step('讲解','观察面积变化。',{tool:'model_lab',preset:'linear_transform'},'线性变换');
  if(text.includes('继续'))return step('提问','请计算行列式。',{tool:'matrix_demo'});
  if(text.includes('另一种'))return step('补讲','这次换成按列展开。',{tool:'matrix_demo',method:'reduce'});
  return step('举例','先消去第一列的下方元素。',{tool:'matrix_demo',method:'reduce',matrix:[[9,9],[9,9]]});
}
const provider=http.createServer(async(req,res)=>{
  let content='';
  for await(const b of req)content+=b;
  const data=JSON.parse(JSON.parse(content).messages[1].content);
  inputs.push(data);
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply(data))}}]}));
});
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const p=await browser.newPage({viewport:{width:1260,height:1000}});
 const errors=[];
 try{
  provider.listen(18113,'127.0.0.1');
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(6000);
  await p.addInitScript(()=>{
    window.speechSynthesis.speak=u=>{u.onstart();setTimeout(()=>u.onend(),20)};
    window.speechSynthesis.cancel=()=>{};
  });
  const wait=t=>p.locator('#status').getByText(t,{exact:true}).waitFor();
  const say=async text=>{await p.fill('#question',text);await p.click('#send')};
  await p.goto('http://127.0.0.1:18715/?mode=b&local=1');
  await wait('准备就绪');await p.selectOption('#voice','local');
  await p.fill('#goal','求行列式 [[1,2],[3,4]]');
  await p.click('#play');await wait('等你回应');
  await say('给我演示消元法');await wait('互动演示');
  const demo=p.locator('.mx-demo');
  await demo.waitFor();
  assert.equal(await demo.getAttribute('data-method'),'reduce');
  assert.equal(inputs.at(-1).presentation.suggestion,'matrix_demo');
  assert.deepEqual(await demo.locator('td').evaluateAll(cells=>cells.map(c=>c.querySelector('.katex-html').textContent)),['1','2','3','4']);
  await demo.getByText('下一步',{exact:true}).click();
  assert.equal(await demo.getAttribute('data-index'),'1');
  await demo.getByText('上一步',{exact:true}).click();
  await say('下一步');
  assert.equal(await demo.getAttribute('data-index'),'1');
  assert.equal(inputs.length,2);
  await demo.getByText('带入提问',{exact:true}).click();
  assert((await p.inputValue('#question')).includes('第 2 步'));
  await p.fill('#question','');
  await p.getByText('换一种解法',{exact:true}).click();
  await p.locator('.mx-demo[data-method="expand"]').waitFor();
  assert.equal(inputs.at(-1).previous_demo.index,1);
  assert.equal(await demo.getAttribute('data-index'),'0');
  await p.setViewportSize({width:390,height:860});
  await p.screenshot({path:'.verification/tools-phone.png',fullPage:true});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await say('请画函数图像');await p.locator('.jsxgraph-host svg').waitFor();
  await wait('互动演示');
  await say('打开线性变换实验台');await p.getByLabel('矩阵元素 a',{exact:true}).waitFor();
  await wait('互动演示');
  await p.getByLabel('矩阵元素 a',{exact:true}).focus();
  await p.getByLabel('矩阵元素 a',{exact:true}).press('ArrowRight');
  assert.equal(await p.getByLabel('面积倍率',{exact:true}).innerText(),'1.1');
  for(const [topic,selector] of [
    ['几何演示','.model-lab .model-plot svg'],
    ['动画','.model-lab input[aria-label="动画进度"]'],
    ['黎曼和','.drawing-controls input[aria-label="矩形数量"]'],
    ['流程图','.diagram-image img'],
    ['思维导图','.teaching-mindmap svg g']
  ]){
    const changed=p.waitForResponse(r=>r.url().endsWith('/dynamic'));
    await say('再换成'+topic);await changed;
    await wait('互动演示');
    await p.locator(selector).first().waitFor();
    assert.equal(await p.locator('.drawing-error').count(),0);
  }
  await p.getByText('看懂了，继续',{exact:true}).click();
  await wait('等你作答');
  assert.equal(await p.locator('.visual-host:visible').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS shared widget / original matrix / navigation / prompt / method switch / plot / experiment / assessment');
 }catch(e){
  await p.screenshot({path:'.verification/tool-error.png',fullPage:true});
  console.error(await p.locator('#status').innerText(),await p.locator('#caption').innerText(),errors,
    await p.locator('.visual-host input').evaluateAll(els=>els.map(x=>[x.outerHTML,x.getBoundingClientRect().width,x.closest('figure').className])));
  throw e;
 }finally{await browser.close();provider.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
