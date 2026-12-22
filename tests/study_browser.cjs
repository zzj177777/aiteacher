// Run on a disposable instance. No live model or personal content required.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
const base=process.env.STUDY_TEST_URL||'http://127.0.0.1:8056';
const fs=require('node:fs');
const out='.verification';
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
 const errors=[];
 const open=async width=>{
  const page=await browser.newPage({viewport:{width,height:930}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',res=>{if(res.status()>=500)errors.push(res.url()+' '+res.status());});
  page.setDefaultTimeout(6000);
  return page;
 };
 const page=await open(1380);
 const click=async(p,name)=>p.getByRole('button',{name,exact:true}).first().click();
 const go=async(p,path)=>p.goto(base+path);
 const home=async p=>p.locator('.study-today').waitFor();
 const save=async(p,name)=>p.screenshot({path:out+'/'+name+'.png'});
 try{
  await go(page,'/?home');await home(page);
  await page.waitForLoadState('networkidle');
  await save(page,'home');
  await click(page,'收起侧栏');
  await click(page,'展开侧栏');
  await click(page,'初中');
  assert.equal(await page.locator('[data-subject-id]').count(),9);
  await page.getByLabel('搜索科目').fill('力与运动');
  await page.getByRole('button',{name:'进入初中物理'}).waitFor();
  assert.equal(await page.locator('[data-subject-id]').count(),1);
  await click(page,'小学');
  assert.equal(await page.locator('[data-subject-id]').count(),3);
  for(const width of [1024,768,540,390,320]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'home overflow at '+width);
  }
  await click(page,'打开导航');
  await click(page,'知识图谱');
  await page.getByRole('link',{name:'线性代数',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'打开导航'}).waitFor();
  await page.setViewportSize({width:1380,height:930});
  await page.getByRole('link',{name:'我的课程',exact:true}).click();
  await page.reload();
  await page.locator('.all-courses').waitFor();
  await page.getByRole('link',{name:'学习首页',exact:true}).click();
  await home(page);
  await go(page,'/knowledge-graph/linear-algebra#determinantProperties');
  await click(page,'独立练习');
  const answer=page.getByLabel('聊天消息');
  await answer.waitFor();
  await click(page,'看提示');
  await page.getByText('倍加不改变值',{exact:false}).last().waitFor();
  await answer.fill('0');await click(page,'发送');
  await page.getByText('本次结果不符',{exact:false}).waitFor();await save(page,'lesson');
  await click(page,'换一道变式');
  await page.getByText('交换两行，再将',{exact:false}).waitFor();
  await go(page,'/learning-profile');
  await page.getByText('有困难',{exact:true}).waitFor();await save(page,'profile');
  await go(page,'/admin');await page.getByText('标准教学资源',{exact:true}).waitFor();
  await page.locator('select').nth(1).selectOption('agree');
  await page.waitForFunction(()=>document.querySelectorAll('select')[1].value==='agree');
  const name='sample'+Date.now();
  const sign=async(p,register)=>{
   await go(p,'/account');
   if(register)await click(p,'注册并保留学习记录');
   await p.locator('[name=name]').fill(name);
   await p.locator('[name=password]').fill('student-sample-934');
   await click(p,register?'创建账号并绑定':'登录学习空间');await home(p);
  };
  await sign(page,true);
  const second=await open(390);
  await sign(second,false);
  await second.getByText('诊断与补讲',{exact:true}).first().waitFor();
  await save(second,'mobile');
  assert(await second.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'mobile overflow');
  await go(second,'/account');await click(second,'退出当前账号');await home(second);
  await go(second,'/learning-profile');await second.getByText('还没有测评记录').waitFor();
  await go(page,'/learning-profile');await page.getByText('有困难',{exact:true}).waitFor();
  const question={
   number:'1',stem:'二次方程的两根之积是多少？',choices:[],main_skill:'韦达定理',supporting_skills:[],
   key_step:null,figure:null,answer:'6',solution_steps:[],missing_information:[],teaching_support:{
    planning:{objective:'韦达定理',prerequisites:[]},lesson:{outline:['识别系数'],common_pitfalls:['符号'],checkpoint:'系数是什么？'},
    assessment:{variation:'更换数据',rubric:['正确应用公式']}}};
  const mockPage={id:'page',name:'page.png',mime:'image/png',mode:null,items:[],page_notes:[]};
  const mockPaper={id:'paper',title:'练习',pages:[mockPage]};
  await page.route(/\/api\/exam-papers(?:\/|$)/,route=>{
   const req=route.request();
   if(req.method()==='GET'&&req.url().endsWith('/file'))return route.fulfill({contentType:'image/png',body:Buffer.from('fixture')});
   if(req.method()==='GET')return route.fulfill({json:[]});
   if(req.url().includes('?mode=analyze')){
    mockPage.mode='analyze';
    mockPage.items=[{id:'q',mark:'',question}];
   }
   if(req.method()==='PATCH')mockPage.items[0].mark=req.postDataJSON().mark;
   return route.fulfill({json:mockPaper});
  });
  await go(page,'/exam-analysis');
  await page.locator('input[type=file]').setInputFiles({name:'page.png',mimeType:'image/png',buffer:Buffer.from('fixture')});
  await click(page,'转录并分析');await page.getByLabel('考试时的情况').selectOption('guess');
  await click(page,'安排专项诊断 · 1 题');await page.getByText('试卷自评只用于安排诊断',{exact:false}).waitFor();
  await go(page,'/learning-profile');
  await page.locator('.learning-profile-topics article').first().waitFor();
  assert.equal(await page.locator('.learning-profile-topics article').count(),1);
  assert.deepEqual(errors,[]);
  console.log('Student flow, synced account, logout, review and simulated exam handoff passed');
 }catch(e){console.log(errors,await page.locator('body').innerText().then(t=>t.slice(0,650)));await save(page,'failure');throw e;}
 finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
