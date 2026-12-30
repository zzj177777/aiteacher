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
  const requests=[];
  await page.route('**/config',r=>r.fulfill({json:{llm:true}}));
  const frames=[{say:'看这个例子。',write:'二次型 $x^2+4xy+3y^2$'},{say:'交叉项平分到两个位置。',write:'$a_{12}=a_{21}=2$'},{say:'现在得到对称矩阵。',write:'$A=\\begin{pmatrix}1&2\\\\2&3\\end{pmatrix}$'}];
  await page.route('**/dynamic',r=>{
    requests.push(r.request().postDataJSON());
    return r.fulfill({json:{action:'举例',title:'从展开式读懂交叉项',speech:frames.map(f=>f.say).join(''),frames,board:frames.map(f=>f.write),memory:'已讲例题，独立应用待验证',sources:['二次型'],readings:[{title:'二次型',text:'$x^TAx$'}],lab:{kind:'form',values:[1,4,3]}}});
  });
  await page.goto('http://127.0.0.1:18714/?mode=b');
  const click=text=>page.getByRole('button',{name:text,exact:true}).click();
  const wait=t=>page.getByText(t,{exact:true}).first().waitFor();
  const end=()=>page.evaluate(()=>window.current.onend());
  const shot=name=>page.screenshot({path:'.verification/'+name+'.png',fullPage:true});
  await wait('准备就绪');
  await page.selectOption('#pace','single');
  await page.selectOption('#level','巩固理解');
  await page.click('#play');await wait('正在讲解');
  assert.equal(await page.locator('#board .math').count(),1);
  assert.equal(await page.locator('#board .katex').count(),1);
  await page.click('#next');
  await page.waitForFunction(()=>window.old);
  assert.equal(requests[1].history[0].text,frames[0].say);
  assert.deepEqual(requests[1].board,[frames[0].write]);
  assert.equal(requests[1].level,'巩固理解');
  await end();await wait('交叉项平分到两个位置。');
  await page.click('#play');await wait('已暂停');
  await page.reload();await wait('已暂停');
  await page.selectOption('#pace','single');
  await page.click('#play');await wait('正在讲解');
  assert.equal(await page.evaluate(()=>window.current.text),frames[1].say);
  await end();await end();await wait('等你继续');
  assert.equal(requests.length,2);
  await shot('study');
  await page.click('.lab-link');await click('下一步');await click('下一步');
  await page.locator('.sliders input').nth(1).fill('-6');
  await shot('lab');
  await click('做一道变式');
  await page.locator('dialog').getByText('给点提示').click();
  const source=await page.locator('dialog annotation').first().textContent();
  const b=Number(source.match(/([+-]\d+)xy/)[1]);
  await page.fill('.sheet input',String(b));
  await click('核对答案');
  await page.fill('.sheet input',String(b)+'/2');
  await click('核对答案');
  await page.locator('dialog').getByText(/提示后答对/).waitFor();
  await click('返回课堂');await click('待巩固 · 1');await click('重新挑战');
  await page.fill('.sheet input',String(b)+'/2');await click('核对答案');
  await page.locator('dialog').getByText(/独立答对/).waitFor();
  await click('返回课堂');assert.equal(await page.getByText('待巩固 · 1').count(),0);
  await click('回看与笔记');
  await page.locator('.sheet .record').first().waitFor();
  await click('返回课堂');
  await page.click('#reset');
  await page.setViewportSize({width:375,height:820});
  await shot('mobile-b');
  await page.click('.saved button:first-child');
  await wait('等你继续');await page.locator('#board .math').nth(1).click();
  await click('这一步怎么来的？');await wait('正在讲解');
  assert.equal(requests.at(-1).focus,frames[1].write);
  assert(requests.at(-1).practice[1].includes('提示后答对'));
  assert.deepEqual(errors,[]);
  console.log('PASS frames, archive, lab, hints, recovery');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
