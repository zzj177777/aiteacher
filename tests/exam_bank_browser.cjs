// Use only with a disposable fixture and no real model calls.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const base=process.argv[2]; assert.match(base,/^http:[/][/]127[.]0[.]0[.]1:[0-9]+$/);fs.mkdirSync('.verification/exams',{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1280,height:950}});
 page.setDefaultTimeout(6500);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('aiteacher.learning.library.v1',JSON.stringify({library_id:'demo',token:'exam-browser-test'})));
 const btn=name=>page.getByRole('button',{name,exact:true});
 const wait=t=>page.getByText(t,{exact:false}).first().waitFor();
 try{
  await page.goto(base+'/exam-analysis?bank=p0');
  await wait('5 条记录整理为 3 题');
  await wait('二阶行列式');
  await page.locator('.eb-stem .katex').first().waitFor();
  await page.screenshot({path:'.verification/exams/bank-desktop.png'});
  const pager=page.getByRole('navigation',{name:'切换题目'});
  assert(await btn('上一题').isDisabled());
  await btn('下一题').click();
  await pager.getByText('2 / 3').waitFor();
  await page.locator('.eb-stem').filter({hasText:'求其秩'}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('question'),new URL(await page.getByText('本题链接').getAttribute('href'),base).searchParams.get('question'));
  await btn('下一题').click();
  assert(await btn('下一题').isDisabled());
  await btn('上一题').click();
  await btn('上一题').click();
  await pager.getByText('1 / 3').waitFor();
  await btn('校对与版本').click();
  await btn('历史版本').click();
  await wait('版本 1 · 测试');
  await btn('确认审核通过').click();
  await page.locator('.eb-badge').filter({hasText:'已审核'}).waitFor();
  await btn('题型库').click();
  await wait('2 题 · 2 份卷');
  await btn('历年统计').click();
  await page.locator('.es-feature').click();
  await wait('1 类 · 覆盖全部 2 份试卷');
  assert.equal(await page.locator('.es-sheet section button').count(),2);
  await page.keyboard.press('Escape');
  await btn('题量').click();
  await btn('2024-2025 行列式 1题，查看真题').click();
  assert.equal(await page.locator('.es-sheet section button').count(),1);
  await btn('关闭题目列表').click();
  await page.getByLabel('只看人工审核通过的题').check();
  assert.equal(await page.locator('.es-wheel strong').innerText(),'1');
  await page.getByLabel('只看人工审核通过的题').uncheck();
  await btn('知识点频次').click();
  await wait('二阶行列式公式');
  await page.getByLabel('筛选热力图').fill('二阶');
  assert.equal(await page.locator('.es-table tbody tr').count(),1);
  await page.locator('.es-table tbody td button').first().click();
  await page.locator('.es-sheet section button').first().click();
  await wait('5 条记录整理为 3 题');
  await page.goBack();
  await page.locator('.es-dashboard').waitFor();
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.setViewportSize({width:1280,height:950});
  await btn('模拟组卷').click();
  await btn('真题重组').click();
  await btn('导出试卷').waitFor();
  for (const name of ['导出试卷','导出答案']){
   const [d]=await Promise.all([page.waitForEvent('download'),btn(name).click()]);
   const text=fs.readFileSync(await d.path(),'utf8');
   assert.equal(text.includes('2×4'),name==='导出答案');
  }
  await btn('逐题分析').click();
  await page.getByLabel('搜索题库').fill('二阶公式');
  await wait('找到 1 题');
  assert(await btn('上一题').isDisabled()&&await btn('下一题').isDisabled());
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'.verification/exams/bank-mobile.png'});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await btn('开始分步诊断').click();
  await page.waitForURL(/lesson=/);
  await wait('分步诊断 1/2');
  assert(!(await page.locator('body').innerText()).includes('判据甲'));
  await page.goto(base+'/exam-analysis?bank=p0');
  await btn('文字课堂').click();
  await page.waitForURL(/lesson=/);
  await wait('原题精讲');
  await page.locator('.mx-demo').waitFor();
  const matrix=page.locator('.mx-demo').first();
  await matrix.getByText('行列式展开',{exact:true}).click();
  await matrix.getByRole('button',{name:'下一步',exact:true}).click();
  await matrix.getByText('本项',{exact:false}).first().waitFor();
  await matrix.getByText('对角线法',{exact:true}).click();
  assert(await matrix.getByRole('button',{name:'上一步'}).isDisabled());
  await matrix.getByRole('button',{name:'下一步',exact:true}).click();
  assert.equal(await matrix.locator('.mx-keep').count(),2);
  await btn('逐步消元').click();
  const demo=page.locator('.mx-demo').first();
  const nextDemo=demo.getByRole('button',{name:'下一步',exact:true});
  await nextDemo.click();
  await demo.getByRole('button',{name:'上一步'}).click();
  assert(await demo.getByRole('button',{name:'上一步'}).isDisabled());
  while(await nextDemo.isEnabled())await nextDemo.click();
  await wait('已化为阶梯形');
  await btn('带入提问').click();
  assert((await page.getByLabel('聊天消息').inputValue()).includes('行列式 = 5'));
  await page.locator('[data-lesson-kind="original"] .katex').first().waitFor();
  assert.equal(await btn('做一道变式').count(),0);
  await btn('提炼通用方法 →').click();
  await wait('同类题方法');
  await wait('识别线索');
  await btn('做一道变式').waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const pin=page.locator('.question-pin-chat');
  await page.waitForFunction(()=>document.querySelector('.question-pin-chat')?.getBoundingClientRect().top<15);
  await pin.locator('summary').click();
  assert(!await pin.locator('.question-pin-body').isVisible());
  await btn('回看原题').click();
  assert(await pin.locator('.question-pin-body').isVisible());
  await page.screenshot({path:'.verification/exams/text-pinned.png'});
  await page.screenshot({path:'.verification/exams/lesson-mobile.png',fullPage:true});
  await page.setViewportSize({width:1280,height:950});
  await page.screenshot({path:'.verification/exams/lesson.png',fullPage:true});
  await page.reload();
  await wait('同类题方法');
  await page.getByRole('link',{name:'← 返回题库'}).click();
  await btn('数字人课堂').waitFor();
  // A fresh digital lesson should never create a second lesson when switching modes.
  let boards=0,quizzes=0;
  page.on('request',req=>{
    if(req.method()==='POST'&&req.url().endsWith('/boards'))boards++;
    if(req.url().endsWith('/assessment'))quizzes++;
  });
  const clip=process.env.EXAM_TEST_MP3;
  await page.route('**/speech',route=>clip?route.fulfill({json:{audio:fs.readFileSync(clip).toString('base64'),chunks:1,aligned:false}}):route.abort());
  await page.route('**/digital-speech',route=>route.abort());
  await btn('数字人课堂').click();
  await page.waitForURL(/digital-classroom\?session=/);
  const sid=new URL(page.url()).searchParams.get('session');
  await page.locator('.step-board.whiteboard').waitFor();
  await btn('关闭自动语音').click();
  if(clip){
    await btn('开启自动语音').click();
    await btn('重听这一步').click();
    await page.locator('.digital-avatar.is-speaking').waitFor();
    await page.waitForFunction(()=>Number(document.querySelector('.builtin-teacher .teacher-head>path:last-of-type')?.getAttribute('d')?.split(' ')[3])<142||!!document.querySelector('.digital-avatar-canvas, .digital-avatar-portrait'));
    await btn('关闭自动语音').click();
  }
  await page.locator('.builtin-teacher,.digital-avatar-canvas[data-ready="true"],.digital-avatar-portrait').first().waitFor();
  await btn('矩阵演示').click();
  await page.locator('dialog[open] .mx-demo').waitFor();
  await page.locator('dialog[open] .question-pin-experiment .katex').first().waitFor();
  await btn('非零子式').click();
  await page.locator('dialog[open] .mx-keep').first().waitFor();
  await btn('关闭课堂资料').click();
  await btn('查看原题').click();
  await page.locator('dialog[open] .katex').first().waitFor();
  await btn('关闭课堂资料').click();
  await page.screenshot({path:'.verification/exams/digital-worked.png'});
  assert(await page.locator('.exam-question-rail').isVisible());
  for(const width of [1024,390]){
    await page.setViewportSize({width,height:850});
    const pin=page.locator('.question-pin-board');
    await pin.locator('.katex').first().waitFor();
    assert(!await page.locator('.exam-question-rail').isVisible());
    const step=await page.locator('.whiteboard').getAttribute('data-step-id');
    await pin.locator('summary').click();
    assert(!await pin.locator('.question-pin-body').isVisible());
    await pin.locator('summary').click();
    assert.equal(await page.locator('.whiteboard').getAttribute('data-step-id'),step);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await page.setViewportSize({width:1280,height:950});
  async function finishSection(label){
    const board=page.locator('.step-board.whiteboard');
    await board.waitFor();
    for(let i=0;i<12;i++){
      if(await btn('打开矩阵演示').count()){
        await btn('打开矩阵演示').click();
        await board.locator('.mx-demo').waitFor();
        continue;
      }
      if(!await btn('听懂了，继续').count())break;
      const step=await board.getAttribute('data-step-id');
      await btn('听懂了，继续').click();
      await page.waitForFunction(id=>document.querySelector('.step-board.whiteboard')?.dataset.stepId!==id,step);
    }
    await btn(label).waitFor();
  }
  await finishSection('提炼通用方法 →');
  await btn('提炼通用方法 →').click();
  await page.locator('.whiteboard-title').filter({hasText:'识别线索'}).waitFor();
  await page.screenshot({path:'.verification/exams/digital-method.png'});
  await page.getByRole('link',{name:'文字课堂',exact:true}).click();
  await wait('同类题方法');
  assert.equal(await page.getByRole('link',{name:'切换到数字人课堂 →'}).getAttribute('href'),'/digital-classroom?session='+sid);
  await page.getByRole('link',{name:'切换到数字人课堂 →'}).click();
  await page.locator('.step-board.whiteboard').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('session'),sid);
  await btn('关闭自动语音').click();
  await finishSection('做一道变式');
  assert.equal(boards,2);
  assert.equal(quizzes,0);
  await btn('做一道变式').click();
  await wait('变式出题和评阅需要配置模型');
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'.verification/exams/digital-mobile.png',fullPage:true});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.setViewportSize({width:1280,height:950});
  // Simulate only the remote assessment replies. The fixture service stays offline.
  const {snapshot}=await (await page.request.get(base+'/api/sessions/'+sid,{headers:{Authorization:'Bearer exam-browser-test'}})).json();
  await page.route('**/api/sessions/'+sid+'/events',route=>{
    const {type}=route.request().postDataJSON();
    snapshot.revision++;
    const reply=(agent,text,extra={})=>snapshot.messages.push({id:'demo-'+snapshot.messages.length,agent,status:'ai',text,...extra});
    if(type==='study_transfer'){
      snapshot.exam_lesson.stage='practice';
      snapshot.pending_question={id:'demo-question',question:'已知行列式值为5，交换两行后是多少？'};
      reply('assessment',snapshot.pending_question.question,{question_id:'demo-question'});
    }else if(type==='chat_example'){
      reply('lecturer','想一想交换行的符号规律。');
    }else if(type==='chat_message'){
      snapshot.pending_question=null;
      snapshot.exam_lesson.stage='done';
      reply('assessment','答对了，交换两行后变号。');
      reply('lecturer','变式已完成。',{status:'local'});
    }else return route.abort();
    return route.fulfill({json:{snapshot}});
  });
  await btn('做一道变式').click();
  await page.getByLabel('测评 Agent 题目回答').fill('−5');
  await btn('给点提示').click();
  await wait('想一想交换行的符号规律');
  assert.equal(await page.getByLabel('测评 Agent 题目回答').inputValue(),'−5');
  await btn('交给测评 Agent 检查').click();
  await wait('答对了，交换两行后变号');
  await btn('再练一道变式').waitFor();
  await page.goto(base+'/exam-analysis?paper=p0&page=2');
  await page.waitForFunction(()=>document.querySelector('.exam-analysis-preview img')?.naturalWidth>0);
  assert.deepEqual(errors,[]);
  console.log('OK desktop, mobile, revisions, statistics, mocks, downloads, search, diagnosis, worked lesson, method, digital board, mode switching, resume and original PDF');
 }catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(0,800));
  throw e;
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
