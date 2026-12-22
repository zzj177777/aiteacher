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
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'.verification/exams/bank-mobile.png'});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await btn('开始分步诊断').click();
  await page.waitForURL(/lesson=/);
  await wait('分步诊断 1/2');
  assert(!(await page.locator('body').innerText()).includes('判据甲'));
  await page.goto(base+'/exam-analysis?paper=p0&page=2');
  await page.waitForFunction(()=>document.querySelector('.exam-analysis-preview img')?.naturalWidth>0);
  assert.deepEqual(errors,[]);
  console.log('OK desktop, mobile, revisions, statistics, mocks, downloads, search, diagnosis and original PDF');
 }catch(e){
  console.error(errors,(await page.locator('body').innerText()).slice(0,800));
  throw e;
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
