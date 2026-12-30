// Only run on a disposable instance with a fresh database.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
const base=process.env.STUDY_TEST_URL;
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const ops=await browser.newPage({viewport:{width:1350,height:910}});
 const student=await browser.newPage({viewport:{width:1280,height:860}});
 const errors=[];
 for(const p of [ops,student]){
   p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));
   p.on('response',r=>{if(r.status()>=500)errors.push(r.url())});
 }
 ops.on('dialog',d=>d.accept());
 const click=(p,name)=>p.getByRole('button',{name,exact:true}).first().click();
 const screen=async(p,file)=>p.screenshot({path:file+'.png'});
 const check=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+p.url());
 await student.goto(base+'/?home');
 await student.getByText('设置考试目标').click();await student.getByLabel('考试名称').fill('期末');await student.getByLabel('考试日期').fill('2030-06-01');
 await click(student,'保存目标');await student.getByText('还剩',{exact:false}).first().waitFor();
 await student.goto(base+'/learn');await student.locator('.hub-group').first().waitFor();
 await screen(student,'catalog');
 const first=student.locator('.hub-group article').first();
 await first.locator('button').first().click();
 await click(student,'收藏讲义');await student.getByLabel('取消收藏').waitFor();
 await click(student,'反馈纠错');await student.locator('textarea').fill('请补充计算步骤');await click(student,'提交反馈');
 await student.getByText('已提交，等待回复').waitFor();
 const url=student.url();
 await screen(student,'detail');
 await click(student,'下一步');await click(student,'上一步');
 const other=await browser.newPage();
 await other.goto(base+'/learn?saved');await other.getByText('暂无匹配内容。',{exact:false}).waitFor();
 await click(other,'反馈记录');await other.getByText('还没有反馈记录。').waitFor();
 await other.close();
 assert.equal((await student.request.get(base+'/api/ops')).status(),401);
 await ops.goto(base+'/ops');await ops.getByLabel('管理密钥').fill(process.env.AITEACHER_OPS_KEY);await click(ops,'进入后台');
 await ops.locator('.op-metrics').waitFor();await screen(ops,'dashboard');
 await click(ops,'纠错工单');await ops.locator('textarea').fill('已在新版补充');await click(ops,'回复并关闭');await ops.getByText('回复 · 已在新版补充').waitFor();
 await click(ops,'内容管理');await ops.locator('.op-row').first().click();
 await ops.getByLabel('讲义标题').fill('新版本案例');await click(ops,'保存草稿');
 await ops.getByText('草稿 v2').waitFor();await screen(ops,'editor');
 await student.reload();await student.getByText('已在新版补充').waitFor();
 assert.equal(await student.getByText('新版本案例').count(),0);
 await click(ops,'提交审核');await click(ops,'审核发布');await ops.getByText('已发布 v2').waitFor();
 await student.reload();await student.getByText('新版本案例').waitFor();
 await click(student,'文字课堂');await student.locator('.conversation').getByText('新版本案例',{exact:false}).first().waitFor();
 await student.goto(url);await click(student,'数字人课堂');await student.waitForURL('**/digital-classroom?session=*');
 await student.waitForLoadState('networkidle');await screen(student,'digital');
 assert.equal(await student.getByRole('complementary',{name:'当前步骤调试'}).count(),0);
 await student.setViewportSize({width:375,height:820});
 await student.goto(base+'/practice');await student.locator('.hub-group').first().waitFor();await check(student);await screen(student,'phone');
 await student.locator('.hub-group article button').first().click();
 await click(student,'查看思路与解答');await check(student);await screen(student,'phone-reader');
 await ops.setViewportSize({width:375,height:820});await check(ops);
 assert.deepEqual(errors,[]);console.log('OK · 发布、草稿隔离、反馈、双课堂、学生与运营移动端');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
