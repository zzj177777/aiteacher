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
  const speech='请你独立写出它的对称矩阵。',board=['$2x^2+6xy+y^2$'];
  const requests=[];
  await page.route('**/config',r=>r.fulfill({json:{llm:true}}));
  await page.route('**/dynamic',r=>{
    const body=r.request().postDataJSON();
    requests.push(body);
    const correct=body.history.at(-1).text==='[[2,3],[3,1]]';
    return r.fulfill({json:{checked:true,action:correct?'答疑':'提问',title:correct?'回答正确':'再核对一步',
      speech:correct?'答对了。':speech,board,memory:'练习',sources:[],lab:correct?{kind:'form',values:[2,6,1]}:null}});
  });
  await page.goto('http://127.0.0.1:18714/?mode=b');
  await page.evaluate(({speech,board})=>localStorage.setItem('live.dynamic.v1',JSON.stringify({
    goal:'二次型',history:[{role:'老师',text:speech}],count:3,board,last:{action:'提问',title:'独立写对称矩阵',speech,board}
  })),{speech,board});
  await page.setViewportSize({width:695,height:790});
  await page.reload();
  const click=text=>page.getByRole('button',{name:text,exact:true}).click();
  const cells=page.locator('.matrix-cells input');
  const values=()=>cells.evaluateAll(inputs=>inputs.map(i=>i.value));
  const say=text=>page.evaluate(text=>{
    for(const isFinal of [false,true]){
      const r=[{transcript:text}];r.isFinal=isFinal;window.rec.onresult({resultIndex:0,results:[r]});
    }
  },text);
  await click('提交矩阵');assert.equal(requests.length,0);
  await click('语音填数');
  await say('第一行二三、第二行三一。');
  assert.deepEqual(await values(),['2','3','3','1']);
  await say('右上角改成六');
  await say('第二行第一列改成负二分之一');
  assert.deepEqual(await values(),['2','6','-1/2','1']);
  await say('撤销');
  await page.screenshot({path:'.verification/matrix-input.png'});
  assert.equal(requests.length,0);
  await say('提交答案');
  await page.getByText('再核对一步').waitFor();
  await page.evaluate(()=>window.current.onend());
  await page.getByText('等你作答').waitFor();
  assert.deepEqual(await values(),['2','6','3','1']);
  await cells.nth(1).fill('3');
  await page.setViewportSize({width:375,height:840});
  await page.screenshot({path:'.verification/matrix-phone.png'});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.reload();await cells.first().waitFor();
  assert.deepEqual(await values(),['2','3','3','1']);
  await click('提交矩阵');await page.getByText('回答正确').waitFor();
  await page.evaluate(()=>window.current.onend());
  await page.click('.lab-link');
  assert.equal(requests.length,2);
  assert.deepEqual(errors,[]);
  console.log('PASS matrix answer');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
