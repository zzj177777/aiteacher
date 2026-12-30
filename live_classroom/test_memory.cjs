// Isolated servers only. The main service must have a throwaway DB and no provider.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const main='http://127.0.0.1:18112',live='http://127.0.0.1:18715/?mode=b';
const inputs=[];
function reply(data){
  const {agent,history}=data;
  const step=(action,say,write,extra={})=>({action,title:'二次型写成对称矩阵',memory:'课堂测试',
    frames:[{say,write}],plan:['写出对称矩阵'],purpose:'练习',...extra});
  if(agent.opening)return step('交流','你好，我是林老师。学过矩阵吗？','二次型');
  if(agent.has_attempt)return step('交流','还有什么疑问吗？','小结',{closing:true});
  if(history.at(-1).role==='学生')return step('举例','先看交叉项。','交叉项系数',{strategy:'分步推导'});
  return step('提问','请写出对称矩阵。','$2x^2+6xy+y^2$',{assisted:false,check:'form'});
}
const provider=http.createServer(async(req,res)=>{
  let content='';
  for await(const b of req)content+=b;
  const input=JSON.parse(content);
  const data=JSON.parse(input.messages[1].content);
  inputs.push(data);
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply(data))}}]}));
});
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  provider.listen(18113,'127.0.0.1');
  const context=await browser.newContext(),p=await context.newPage(),home=await context.newPage();
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(6500);
  await p.addInitScript(()=>{
    window.speechSynthesis.speak=u=>{u.onstart();setTimeout(()=>u.onend(),20)};
    window.speechSynthesis.cancel=()=>{};
  });
  const url=main+'/api/learning-library';
  const create=async()=>await (await fetch(url,{method:'POST'})).json();
  const a=await create(),b=await create();
  const memory=async(user,change)=>await (await fetch(url+'/memory',{
    method:change?'POST':'GET',body:JSON.stringify(change),
    headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json'}
  })).json();
  await home.goto(main+'/api/health');
  const switchTo=user=>home.evaluate(x=>localStorage.setItem('aiteacher.learning.library.v1',JSON.stringify(x)),user);
  const wait=t=>p.locator('#status').getByText(t,{exact:true}).waitFor();
  const say=async text=>{await p.fill('#question',text);await p.click('#send')};
  await switchTo(a);
  await p.goto(live);
  await p.getByText('学习记忆已连接').waitFor();
  await wait('准备就绪');
  await p.selectOption('#voice','local');
  await p.click('#play');await wait('等你回应');
  assert.deepEqual(inputs[0].learner.outcomes,[]);
  await say('我学过了');await wait('等你作答');
  await say('第一行二三，第二行三一');await wait('等你回应');
  const outcome=inputs.at(-1).learner.outcomes[0];
  assert.equal(outcome.independent,1);assert.equal(outcome.correct,1);
  assert.equal(outcome.strategy,'分步推导');
  assert(!JSON.stringify(inputs).includes(a.token));
  assert(!JSON.stringify(inputs).includes(a.library_id));
  assert.equal((await memory(a)).items.length,2);
  assert.equal((await memory(b)).items.length,0);
  await p.getByText('回看与笔记',{exact:true}).click();
  await p.getByText(/独立新题答对 1\/1/).waitFor();
  await p.getByText('返回课堂',{exact:true}).click();
  await p.click('#reset');
  await p.fill('#goal','二次型写成对称矩阵');
  await p.click('#play');await wait('等你回应');
  assert.deepEqual(inputs.at(-1).learner.outcomes,[outcome]);
  await switchTo(b);
  await wait('准备就绪');
  await p.getByText('学习记忆已连接').waitFor();
  await p.selectOption('#voice','local');await p.click('#play');await wait('等你回应');
  assert.deepEqual(inputs.at(-1).learner.outcomes,[]);
  await memory(b,{action:'configure',enabled:false});
  await say('没学过');await wait('等你作答');
  await p.getByText('学习记忆已暂停').waitFor();
  assert(!inputs.at(-1).learner);
  await p.goto(live+'&local=1');
  await p.getByText('仅本机 · 原有笔记').waitFor();
  await wait('准备就绪');
  assert.deepEqual(errors,[]);
  console.log('PASS authenticated bridge, played strategy, independent matrix answer, recall, notes, account switch, opt-out and local mode');
 }finally{await browser.close();provider.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
