const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:1350,height:935}});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   localStorage.setItem("live.b.teachingMode","auto");
   class Mock {
     start(){window.rec=this} abort(){}
   }
   window.SpeechRecognition=Mock;
   window.speechSynthesis.speak=u=>{window.old=window.current;window.current=u;u.onstart()};
   window.speechSynthesis.cancel=()=>{};
  });
  const requests=[];
  await page.route('**/config',r=>r.fulfill({json:{llm:true}}));
  await page.route('**/dynamic',r=>{
    requests.push(r.request().postDataJSON());
    const n=requests.length;
    return r.fulfill({json:{action:n===2?'提问':'讲解',title:'标题'+n,speech:'第'+n+'段',board:['交叉项','$2xy$'],memory:'摘要'+n,sources:['二次型写成对称矩阵']}});
  });
  await page.goto('http://127.0.0.1:18714/?mode=b');
  const wait=t=>page.getByText(t,{exact:true}).first().waitFor();
  const end=()=>page.evaluate(()=>window.current.onend());
  await wait('准备就绪');
  await page.screenshot({path:'.verification/b.png'});
  assert.equal(requests.length,0);
  await page.click('#play');await wait('标题1');
  await page.click('#mic');
  await page.evaluate(()=>{const result=[{transcript:'换一个例子'}];result.isFinal=true;window.rec.onresult({resultIndex:0,results:[result]})});
  await wait('标题2');await page.evaluate(()=>window.old.onend());await end();await wait('等你作答');
  assert.equal(requests[1].memory,'');
  assert.equal(requests[1].history[0].role,'被打断');
  assert.equal(requests[1].history[1].text,'换一个例子');
  const say=text=>page.evaluate(text=>{const r=[{transcript:text}];r.isFinal=true;window.rec.onresult({resultIndex:0,results:[r]})},text);
  await say('等我想想');await wait('已暂停');
  await say('慢一点');await end();await wait('等你作答');
  assert.equal(await page.inputValue('#rate'),'.8');
  assert.equal(requests.length,2);
  await page.fill('#question','二');await page.click('#send');
  for(const i of [3,4,5]){await wait('标题'+i);await end()}
  await wait('等你继续');
  assert.equal(requests.length,5);
  assert.equal(requests[2].memory,'摘要2');
  assert.equal(requests[4].consecutive,2);
  await page.reload();await wait('标题5');
  await page.setViewportSize({width:375,height:810});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=375));
  await page.click('#reset');await wait('准备就绪');
  assert.equal(await page.evaluate(()=>localStorage.getItem('live.quadratic.v1')),null);
  assert.deepEqual(errors,[]);
  console.log('B browser passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
