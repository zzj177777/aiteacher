const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:695,height:850}});
  p.setDefaultTimeout(5000);
  const errors=[],requests=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    window.speechSynthesis.speak=u=>{u.onstart();setTimeout(()=>u.onend(),50)};
    window.speechSynthesis.cancel=()=>{};
  });
  await p.route('**/config',r=>r.fulfill({json:{llm:true}}));
  await p.route('**/dynamic',r=>{
    const req=r.request().postDataJSON();
    requests.push(req);
    const reply=(action,title,speech,extra={})=>r.fulfill({json:{
      action,title,speech,board:[title],memory:title,sources:[],dialogue:action==='交流',
      agent:{plan:[title,'接着试一试'],purpose:'弄清'+title,replies:[],closing:false},...extra
    }});
    switch(requests.length){
      case 1:return reply('交流','了解基础','你好，我是林老师。学过矩阵吗？',{
        agent:{plan:['确认起点','试做例题'],purpose:'了解你的起点',replies:['第一次学','学过，直接挑战']}
      });
      case 2:return reply('提问','独立挑战','算一算，答案是多少？',{
        question:{prompt:'算一算，答案是多少？',board:['$1+2$'],kind:'arithmetic'},board:['$1+2$']});
      case 3:return r.fulfill({json:{action:'反馈',title:'回答正确',speech:'答对了。',checked:true,observation:true,
        board:req.board,memory:'已答对',method:'exact',verdict:'correct',sources:[]}});
      case 4:return reply('交流','确认疑惑','你想继续还是问一下刚才的难点？');
      case 5:return reply('补讲','数轴上的加法','从一出发向右走两步。',{tool:'查资料'});
      case 6:return reply('交流','课末答疑','还有什么疑问吗？',{
        agent:{plan:['课末答疑'],purpose:'确认还有没有困惑',replies:['没有了'],closing:true}});
      case 7:return reply('结束','回顾','现在你能用数轴检查加法了。');
      default:return r.abort();
    }
  });
  const wait=t=>p.locator('#status').getByText(t,{exact:true}).waitFor();
  const say=async text=>{await p.fill('#question',text);await p.click('#send')};
  await p.goto('http://127.0.0.1:18714/?mode=b');
  await wait('准备就绪');
  assert.equal(await p.inputValue('#pace'),'agent');
  await p.fill('#goal','用数轴理解加法');
  await p.click('#play');await wait('等你回应');
  assert.equal(requests[0].agent.opening,true);
  await p.getByText('学过，直接挑战',{exact:true}).click();await wait('等你作答');
  assert.deepEqual(requests[1].agent.plan,['确认起点','试做例题']);
  assert.equal(await p.innerText('#heading'),'随堂练习');
  assert(await p.locator('.lesson-progress').isHidden());
  await say('3');await wait('等你回应');
  assert.deepEqual(requests[2].agent.plan,['独立挑战','接着试一试']);
  assert.equal(requests[2].question.kind,'arithmetic');
  assert.equal(requests[3].agent.observations[0].answer,'3');
  assert.equal(requests[3].agent.observations[0].verdict,'correct');
  assert.equal(requests[3].question,null);
  await p.reload();await wait('等你回应');
  await say('答对了，但是没理解数轴');await wait('等你回应');
  assert.equal(requests[4].agent.observations[0].verdict,'correct');
  assert.equal(requests[5].agent.streak,1);
  assert.equal(requests[5].agent.recent.at(-1),'补讲 · 数轴上的加法');
  await p.evaluate(()=>window.scrollTo(0,0));
  await p.screenshot({path:'.verification/agent.png'});
  await p.getByText('没有了',{exact:true}).click();await wait('已完成');
  assert.equal(requests[6].agent.invited,true);
  assert.equal(requests[6].agent.has_attempt,true);
  assert(requests.every(req=>req.agent&&!req.guide));
  await p.getByText('已保存至「我的笔记」').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS agent replan, immediate grading, evidence, clarification and closure');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
