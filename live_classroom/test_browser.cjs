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
   class Mock {
     start(){window.rec=this} abort(){}
   }
   window.SpeechRecognition=Mock;
   window.speechSynthesis.speak=u=>{window.old=window.current;window.current=u;u.onstart()};
   window.speechSynthesis.cancel=()=>{};
  });
  await page.goto('http://127.0.0.1:18714/');
  const click=s=>page.locator(s).click();
  const phrase=async text=>page.evaluate(text=>{const result=[{transcript:text}];result.isFinal=true;window.rec.onresult({resultIndex:0,results:[result]})},text);
  const wait=text=>page.locator('#status').getByText(text,{exact:true}).waitFor();
  const end=()=>page.evaluate(()=>window.current.onend());
  const at=async n=>assert.equal(await page.locator('#count').textContent(),'第 '+n+' / 16 步');
  await wait('准备就绪');await page.selectOption('#voice','local');
  assert.equal(await page.inputValue('#rate'),'.9');
  await click('#play');await wait('正在讲解');await at(1);
  await end();await wait('想一想');await click('#play');await wait('已暂停');
  await page.waitForTimeout(1900);await at(1);
  await page.selectOption('#pace','continuous');await click('#play');
  await end();await at(2);await end();await at(3);
  await page.screenshot({path:'.verification/live.png'});
  await click('#mic');await phrase('暂停');await wait('已暂停');
  await end();await at(3);
  await phrase('继续');await wait('正在讲解');
  await phrase('为什么要除以二');await wait('正在答疑');
  await page.evaluate(()=>window.old.onend());await at(3);
  await end();await wait('正在讲解');await at(3);
  await click('#tips button:first-child');await wait('正在答疑');
  await click('#next');await page.evaluate(()=>window.old.onend());await at(4);
  await page.reload();await wait('准备就绪');await page.selectOption('#voice','local');await at(4);
  await page.selectOption('#pace','guided');
  await click('#prev');await at(3);
  async function challenge(){
    await end();await wait('老师提问');await end();await wait('等你作答');
  }
  await challenge();
  await click('#choices button:last-child');await end();await wait('等你作答');await at(3);
  await click('#choices button:first-child');await end();await wait('等你作答');await at(3);
  await click('#mic');await phrase('五');await end();await at(4);
  await end();await wait('正在讲解');await at(5);await challenge();
  await page.setViewportSize({width:375,height:870});
  await page.screenshot({path:'.verification/live-check.png'});
  await click('#choices button:nth-child(2)');await end();await at(6);
  await click('#route button:nth-child(3)');await end();await wait('正在讲解');await at(9);
  await challenge();await phrase('不能');await end();await at(10);
  await click('#route button:nth-child(4)');await end();await wait('老师提问');await at(13);await end();
  await wait('等你作答');
  await page.locator('#question').fill('6');await click('#send');await end();await wait('等你作答');
  await page.locator('#question').fill('3');await click('#send');await end();await at(14);
  for(let i=14;i<=16;i++){
    await wait('正在讲解');await at(i);await end();
  }
  await wait('已完成');
  await page.setViewportSize({width:375,height:870});
  await click('#route button:nth-child(2)');await end();
  await page.screenshot({path:'.verification/live-phone.png'});
  assert.equal(await page.locator('.katex-error').count(),0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]); console.log('PASS classroom');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
