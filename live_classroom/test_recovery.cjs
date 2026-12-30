// Use the offline test server. No real speech or model requests.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage();
    p.setDefaultTimeout(5000);
    const errors=[],requests=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
    localStorage.setItem('live.b.agentVersion','1');
    localStorage.setItem('live.b.teachingMode','lead');
      window.speechSynthesis.speak=u=>{u.onstart();setTimeout(()=>u.onend(),30)};
      window.speechSynthesis.cancel=()=>{};
    });
    await p.route('**/config',r=>r.fulfill({json:{llm:true}}));
    await p.route('**/dynamic',r=>{
      const request=r.request().postDataJSON();
      requests.push(request);
      if([1,5].includes(requests.length))return r.fulfill({status:429,headers:{'Retry-After':'1'}});
      if(requests.length===3)return r.fulfill({status:502,json:{detail:{code:'provider',retried:true}}});
      return r.fulfill({json:{action:'讲解',title:request.guide.phase,speech:'看这一步。',board:['1'],memory:'已讲',sources:[]}});
    });
    const wait=t=>p.locator('#status').getByText(t,{exact:true}).waitFor();
    const say=async text=>{await p.fill('#question',text);await p.click('#send')};
    await p.goto('http://127.0.0.1:18714/?mode=b');
    await wait('准备就绪');await p.click('#play');await wait('等你回应');
    await say('没学过');
    await p.getByText(/秒后自动继续/).waitFor();
    await wait('已暂停');
    assert.deepEqual(requests[0],requests[1]);
    assert.match(await p.innerText('#caption'),/已自动重试/);
    await p.reload();await wait('已暂停');
    assert.match(await p.innerText('#caption'),/已自动重试/);
    await say('继续');await wait('等你回应');
    assert.deepEqual(requests[2],requests[3]);
    const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('live.dynamic.v1')));
    assert.deepEqual(saved.history.filter(t=>t.role==='学生').map(t=>t.text),['没学过']);
    assert.equal(saved.retryStep,undefined);
    await say('没听懂');
    await p.getByText(/秒后自动继续/).waitFor();
    await p.click('#play');await wait('已暂停');
    await p.waitForTimeout(1200);
    assert.equal(requests.length,5);
    assert.deepEqual(errors,[]);
    console.log('PASS local backoff, restore step, single answer, cancel while waiting');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
