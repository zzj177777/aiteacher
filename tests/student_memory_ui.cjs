// Run after npm run build. Serve only local assets and simulated API responses to Chrome.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dist = process.env.STUDENT_MEMORY_DIST || 'dist';
const base = 'http://127.0.0.1:8012';
const date = '2026-11-02T10:00:00Z';
const items = [
  ['difficulty','线性代数','二次型','写对称矩阵时，容易把交叉项系数直接填入非对角元。'],
  ['preference','通用','授课方式','希望先看具体例子，再推导一般公式。'],
  ['strategy','初中数学','二次函数','通过拖动顶点理解抛物线的平移。'],
  ['goal','线性代数','复习','在期末考试前熟练掌握特征值计算。'],
].map(([kind, subject, topic, text], i) => ({
  id:String(i+1), kind, subject, topic, text, action:i ? '' : '先演示如何还原交叉项，再安排一道变式练习。',
  confidence:'中', source:i ? 'model' : 'evidence', updated_at:date,
  evidence:i ? [] : [{title:'同类题复测', excerpt:'两次作答都未将交叉项系数取半。', at:date}],
}));
const memory = {enabled:true, configured:true, processing:false, pending:2, items};
const writes = [], errors = [];
let failLoad = true, failSave = true, polls = 0;

(async () => {
  const browser = await chromium.launch({channel:'chrome', headless:true});
  const page = await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    if (url.origin !== base) return route.abort();
    if (p === '/learning-profile') return route.fulfill({path:path.join(dist, 'index.html')});
    if (p.startsWith('/assets/')) return route.fulfill({path:path.join(dist, p)});
    if (p === '/api/learning-library') return route.fulfill({json:{library_id:'test', token:'fixture-token'}});
    if (p === '/api/learning-library/profile') return route.fulfill({json:{topics:[], recent_sessions:[
      {id:'sample', title:'二次型与对称矩阵', total_nodes:4, confirmed_nodes:2, current_node:'化标准形'},
    ]}});
    if (p === '/api/java-coach/dashboard') return route.fulfill({json:{attempts:0}});
    if (p !== '/api/learning-library/memory') return route.abort();
    if (req.headers().authorization !== 'Bearer fixture-token') errors.push('missing token');
    if (req.method() === 'GET') {
      if (failLoad) return route.fulfill({status:503,json:{detail:'读取失败'}});
      if (memory.processing && memory.configured) {
        polls++;
        Object.assign(memory, {processing:false, pending:0, notice:'近期学习已整理。'});
      }
    } else {
      const body = req.postDataJSON();
      writes.push(body);
      if (body.action === 'refresh') memory.processing = true;
      if (body.action === 'configure') memory.enabled = body.enabled;
      if (body.action === 'correct') {
        if (failSave) return route.fulfill({status:422,json:{detail:'请检查更正内容。'}});
        Object.assign(items.find(i => i.id === body.id), {text:body.text, action:'', source:'student'});
      }
      if (body.action === 'delete') memory.items = memory.items.filter(i => i.id !== body.id);
      if (body.action === 'clear') memory.items = [];
    }
    return route.fulfill({json:memory});
  });
  const card = page.locator('#student-memory');
  const click = name => card.getByRole('button', {name, exact:true}).click();
  const entries = card.locator('.memory-list details');
  const toggle = card.getByRole('switch', {name:'使用学习记忆'});
  try {
    fs.mkdirSync('.verification', {recursive:true});
    await page.goto(base+'/learning-profile');
    await card.getByRole('alert').waitFor();
    await page.getByText('近期课堂进度').waitFor();
    failLoad = false;
    await click('重新读取');
    await entries.first().waitFor();
    assert.equal(await entries.count(), 3);
    await entries.first().locator('summary').click();
    await card.getByText(/两次作答/).waitFor();
    await card.getByText(/先演示/).waitFor();
    for (const width of [1240, 390, 320]) {
      await page.setViewportSize({width, height:960});
      await card.screenshot({path:'.verification/student-memory-'+width+'.png'});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    }
    await click('查看全部 4 条');
    const search = card.getByRole('searchbox');
    await search.fill('无匹配');
    await card.getByText('没有符合条件的记忆。').waitFor();
    await search.fill('期末考试');
    assert.equal(await entries.count(), 1);
    await entries.first().locator('summary').click();
    await click('更正');
    const text = card.getByRole('textbox', {name:'更正内容'});
    await text.fill('  ');
    assert.equal(await card.getByRole('button',{name:'保存更正'}).isDisabled(), true);
    const edit = '先练习特征向量 <img src=x onerror="window.injected=1"/>';
    await text.fill(' '+edit+' ');
    await click('保存更正');
    await card.getByRole('dialog').getByRole('alert').waitFor();
    assert.equal((await text.inputValue()).trim(), edit);
    failSave = false;
    await click('保存更正');
    await entries.getByText(edit).waitFor();
    assert.equal(await card.locator('img').count(), 0);
    assert.deepEqual(writes.at(-1), {action:'correct', id:'4', text:edit});
    await click('删除');
    await page.keyboard.press('Escape');
    await card.getByRole('dialog').waitFor({state:'hidden'});
    assert.equal(writes.length, 2);
    await click('删除');
    await click('确认删除');
    await entries.getByText(edit).waitFor({state:'hidden'});
    assert.deepEqual(writes.at(-1), {action:'delete', id:'4'});
    await click('整理近期学习');
    await card.getByRole('button', {name:'正在整理…'}).waitFor();
    await card.getByText('近期学习已整理。').waitFor();
    assert.equal(polls, 1);
    await toggle.click();
    await card.getByText(/已暂停整理/).waitFor();
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
    assert.equal(await entries.count(), 3);
    assert.equal(await card.getByRole('button', {name:'整理近期学习'}).count(), 0);
    await card.getByText('记忆与隐私').click();
    await click('清空学习记忆');
    await click('取消');
    assert.equal(await entries.count(), 3);
    await click('清空学习记忆');
    await click('确认清空');
    await entries.first().waitFor({state:'hidden'});
    await toggle.click();
    await card.getByText(/还没有学习记忆/).waitFor();
    assert.deepEqual(writes.slice(-4), [{action:'refresh'}, {action:'configure', enabled:false},
      {action:'clear'}, {action:'configure', enabled:true}]);
    Object.assign(memory, {configured:false, processing:true, notice:'模型暂不可用。'});
    await page.reload();
    await card.getByText(/暂未配置文字模型/).waitFor();
    await card.getByText('模型暂不可用。').waitFor();
    assert.equal(await card.getByRole('button', {name:'整理近期学习'}).isEnabled(), true);
    assert.deepEqual(errors, []);
    console.log('Student memory UI passed: authenticated API, retry, evidence, search, correction, deletion, polling, pause, clear and fallback at desktop/mobile widths.');
  } catch (e) {
    console.error(errors);
    await page.screenshot({path:'.verification/student-memory-error.png'});
    throw e;
  } finally {await browser.close();}
})().catch(e => {console.error(e); process.exitCode = 1;});
