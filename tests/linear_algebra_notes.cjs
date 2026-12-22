const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const path=require('node:path'),assert=require('node:assert/strict');
const url=require('node:url').pathToFileURL(path.resolve('public/assets/notes/linear-algebra.html')).href;
(async()=>{
 require("node:fs").mkdirSync(".verification",{recursive:true});
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  if(process.env.CLASSROOM_URL){
    await page.addInitScript(()=>{if(location.protocol==='http:')localStorage.setItem('aiteacher.learning.library.v1',JSON.stringify({library_id:'fixture',token:'fixture-only'}))});
    await page.route('**/api/**',route=>{
      const u=new URL(route.request().url());
      if(u.pathname==='/api/learning-library')return route.fulfill({json:{courses:[],unassigned_sessions:[]}});
      if(u.pathname==='/api/materials')return route.continue();
      return route.fulfill({status:404,json:{}});
    });
    await page.goto(process.env.CLASSROOM_URL+'/?home&view=materials');
    await page.locator('.textbook-card').nth(11).waitFor({timeout:6500});
    const a=page.locator('a[href="/assets/notes/linear-algebra.html"]');
    await page.setViewportSize({width:390,height:820});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:'.verification/entry-notes.png'});
    const [tab]=await Promise.all([page.waitForEvent('popup'),a.click()]);
    await tab.locator('article:not([hidden]) h1').waitFor({timeout:5500});console.log(tab.url(),await tab.title());
    await tab.close();await page.setViewportSize({width:1200,height:900});
  }
  await page.goto(url);
  await page.locator('input').fill('交叉项');
  await page.locator('#results a').filter({hasText:'6.1 从多项式'}).click();
  await page.waitForSelector('#s6-1 .katex');
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:'.verification/la-section.png'});
  for(const width of [1200,390,320]){
    await page.setViewportSize({width,height:820});
    for(let i=0;i<8;i++){
      await page.evaluate(i=>location.hash='ch'+i,i);
      await page.waitForSelector('#ch'+i+':not([hidden])');
      const check=await page.evaluate(async i=>{
        document.querySelectorAll('article:not([hidden]) details').forEach(d=>d.open=true);
        document.body.offsetHeight;await document.fonts.ready;
        return document.documentElement.scrollWidth-innerWidth;
      },i);
      assert(check<=1,JSON.stringify({width,i,check}));
    }
  }
  assert.equal(await page.locator('.answer').count(),72);
  assert.equal(await page.locator('.katex-error').count(),0);
  assert.equal(await page.locator('.katex').count(),await page.locator('[data-tex]').count());
  await page.locator('input').fill('6-12');
  await page.locator('#results a').first().click();
  await page.locator('#q6-12 .review').click();
  assert(page.url().endsWith('#s6-7'));
  await page.evaluate(()=>location.hash='s6-1');
  await page.waitForTimeout(300);
  await page.screenshot({path:'.verification/la-mobile.png'});
  assert.deepEqual(errors,[]);
  console.log('Offline UI passed: keyword + exercise search, referenced sections, 72 solutions, rendered math and 3 widths.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
