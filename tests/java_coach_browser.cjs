// Run against tests/java_coach_fixture.py. Uses an ephemeral Chrome profile.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const base='http://127.0.0.1:8058';
const out='.verification';
const ext=process.env.COACH_EXTENSION==='1';
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const errors=[];
  const testDir=fs.mkdtempSync(path.join(os.tmpdir(),'java-coach-'));
  const pkg=path.join(testDir,'extension');
  fs.cpSync('dist/assets/java-coach',pkg,{recursive:true});
  // Redirect only the local backend port in the test package.
  for(const name of fs.readdirSync(path.join(pkg,'assets')).filter(n=>n.endsWith('.js'))){
    const file=path.join(pkg,'assets',name);
    fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('127.0.0.1:8012','127.0.0.1:8058'));
  }
  const ctx=await chromium.launchPersistentContext(path.join(testDir,'profile'),{
    headless:true,channel:ext?'chromium':'chrome',viewport:{width:1360,height:930},
    args:ext?['--disable-extensions-except='+pkg,'--load-extension='+pkg]:[]
  });
  const page=ctx.pages()[0]||await ctx.newPage();
  const button=(p,name)=>p.getByRole('button',{name,exact:true});
  const save=async(p,name)=>p.screenshot({path:out+'/java-'+name+'.png'});
  ctx.setDefaultTimeout(7000);
  ctx.on('weberror',e=>errors.push(e.error().message));
  try{
    await page.goto(base+'/java-practice');
    await page.locator('.jc-item').first().waitFor();
    assert.equal(await page.locator('.jc-item').count(),100);
    await save(page,'catalog');
    await button(page,'模拟面试').click();
    await page.getByLabel('搜索题目').fill('最长子串');
    await page.locator('.jc-item .jc-row').first().click();
    // Emulate the browser speech recognition result without touching a real microphone.
    await page.evaluate(()=>{
      window.SpeechRecognition=class {
        start(){this.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'用滑动窗口记录不重复区间'}}]});}
        stop(){this.onend();}
        abort(){}
      };
    });
    await button(page,'语音输入').click();await button(page,'结束听写').click();
    assert.equal(await page.getByLabel('我的思路').inputValue(),'用滑动窗口记录不重复区间');
    await button(page,'发送').click();
    await page.getByText('请手推 abba，左指针能回退吗？').waitFor();
    await page.getByLabel('Java 代码').fill('class Solution { int work(){return 0;} }');
    await button(page,'给我提示').click();
    await button(page,'提示 2 · 反例').waitFor();
    await save(page,'room');
    await button(page,'记录力扣结果').click();
    await button(page,'确认提交通过').click();
    await page.locator('.jc-outcome b').getByText('自报通过').waitFor();
    await page.reload();await page.getByText('已使用辅助').waitFor();
    await page.setViewportSize({width:390,height:844});
    await save(page,'mobile');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await button(page,'结束并复盘').click();await button(page,'确认结束').click();
    await page.getByText('复盘完成。下次请解释边界。').waitFor();
    await page.goto(base+'/learning-profile');
    await page.getByText('1/100 自报通过',{exact:false}).waitFor();
    await page.goto(base+'/java-practice?pair=1');
    await button(page,'生成配对码').click();
    const codeBtn=page.getByRole('button',{name:/^[A-F0-9]{12}$/});
    await codeBtn.waitFor();
    if(ext){
      const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
      const id=new URL(worker.url()).hostname;
      const panel=await ctx.newPage();
      await panel.setViewportSize({width:375,height:835});
      await panel.goto('chrome-extension://'+id+'/index.html');
      await panel.getByLabel('配对码').fill(await codeBtn.innerText());
      await button(panel,'连接学习空间').click();
      await panel.getByText('打开一道 Hot 100 练习题').waitFor();
      await save(panel,'extension');
      // Simulate the public Java editor interface in a local browser fixture.
      const source=await ctx.newPage();
      if(!process.env.COACH_LIVE)await source.route('https://leetcode.cn/**',r=>r.fulfill({contentType:'text/html',body:'<div class="monaco-editor">editor</div><script>window.monaco={editor:{getModels:()=>[{getLanguageId:()=>"java",getValue:()=>"class Solution {int f(){ return 100; }}"}]}}</script>'}));
      await source.goto('https://leetcode.cn/problems/two-sum/');await source.bringToFront();
      if(process.env.COACH_LIVE){
        await source.locator('.monaco-editor').first().waitFor();
        const selector=source.getByRole('button',{name:/^(C\+\+|Python3|Python|JavaScript|TypeScript|Go|C#)$/}).filter({visible:true}).last();
        if(await selector.count()){
          await selector.click();
          await source.getByText('Java',{exact:true}).filter({visible:true}).last().click();
          await source.waitForFunction(()=>window.monaco.editor.getEditors().some(e=>e.getModel()?.getLanguageId()==='java'));
        }
      }
      const turns=[];
      panel.on('request',request=>{
        if(request.method()==='POST'&&request.url().includes('/rounds/'))turns.push(request.postDataJSON());
      });
      const toggle=button(panel,'切换陪练模式');
      const chooseMode=async label=>{
        await toggle.click();
        await button(panel,label).click();
        assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      };
      const chooseTrack=async label=>{
        const selector=button(panel,'切换面试方向');
        if(await selector.count())await selector.click();
        await button(panel,label).click();
      };
      const measure=async()=>{
        const size=await panel.evaluate(()=>{
          const box=cls=>document.querySelector(cls).getBoundingClientRect();
          return {width:innerWidth,height:innerHeight,chat:box('.jc-thread').height,
            overflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
            inputVisible:box('.jc-compose').bottom<=innerHeight};
        });
        console.log('Layout',size);
        assert.ok(size.chat>=size.height*0.62&&!size.overflow&&size.inputVisible);
        return size.chat;
      };
      await panel.getByText('1. 两数之和').waitFor();
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      const collapsed=await measure();
      await toggle.click();
      assert.equal(await measure(),collapsed);
      await save(panel,'modes');
      await panel.keyboard.press('Escape');
      await button(panel,'教教我').waitFor({state:'hidden'});
      await toggle.click();
      await panel.locator('.jc-thread').click({position:{x:12,y:300}});
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      await chooseMode('先聊聊思路');
      assert.equal(turns.length,0);
      await panel.getByLabel('我的思路').fill('先暴力枚举');
      await button(panel,'发送').click();
      await panel.getByText(/思路可行/).waitFor();
      await chooseMode('教教我');
      await panel.getByText('先用一个小例子来理解。').waitFor();
      const firstSync=panel.waitForRequest(req=>req.url().includes('/rounds/')&&req.method()==='POST'&&req.postDataJSON().action==='save');
      await chooseMode('盯着我写代码');
      const shared=(await firstSync).postDataJSON().code;
      assert.equal(await panel.getByLabel('Java 代码').count(),0);
      assert.equal(await panel.getByText(/查看代码快照/).count(),0);
      await button(panel,'暂停同步').waitFor();
      assert.match(shared,process.env.COACH_LIVE?/class Solution[\s\S]*twoSum/:/return 100/);
      await save(panel,'side');
      if(!process.env.COACH_LIVE){
        const start=Date.now();
        const edit=value=>source.evaluate(n=>{
          window.monaco.editor.getModels=()=>[{getLanguageId:()=>'java',getValue:()=>'class Solution {int f(){ HashMap<Integer,Integer> seen = new HashMap<>(); return '+n+'; }}'}];
        },value);
        const sync=panel.waitForRequest(req=>req.url().includes('/rounds/')&&req.method()==='POST'&&req.postDataJSON().code?.includes('return 101'),{timeout:15500});
        await edit(101);
        await sync;
        assert.equal(await panel.locator('pre').count(),0);
        assert.ok(Date.now()-start>8000);
        await edit(102);
        await button(panel,'分析').click();
        await panel.getByText(/正在检查 class Solution .*return 102/).waitFor();
        assert.deepEqual(turns.map(t=>t.action),['idea','guide','save','save','save','analyze']);
        assert.ok(turns[3].code.includes('return 101'));
        await button(panel,'暂停同步').click();
        await button(panel,'恢复同步').click();
        await button(panel,'暂停同步').waitFor();
        const beforeTracks=turns.length;
        await chooseMode('模拟面试');
        await save(panel,'tracks');
        assert.equal(turns.length,beforeTracks);
        await chooseTrack('八股追问');
        await panel.getByText('HashMap 扩容时如何重新分配桶？').waitFor();
        assert.equal(turns.at(-1).track,'java');
        assert.equal(turns.at(-1).code,undefined);
        await panel.locator('textarea').fill('八股草稿');
        await chooseTrack('算法追问');
        await panel.getByText('如何证明不会重复使用同一个下标？').waitFor();
        assert.equal(await panel.locator('textarea').inputValue(),'');
        await chooseTrack('八股追问');
        assert.equal(await panel.locator('textarea').inputValue(),'八股草稿');
        assert.equal(turns.length,beforeTracks+2);
        await save(panel,'java-track');
        await chooseTrack('综合面试');
        await panel.getByText('哈希查找的平均时间复杂度是多少？').waitFor();
        await panel.locator('textarea').fill('平均常数时间');
        await button(panel,'发送').click();
        await panel.getByText('为什么最坏情况可能退化？').waitFor();
        assert.equal(turns.at(-1).code,undefined);
        assert.equal(turns.at(-1).track,'mixed');
        assert.deepEqual(await panel.locator('.ja-focus b').allTextContents(),['算法追问','八股追问']);
        await measure();
        await save(panel,'interview');
        await panel.setViewportSize({width:320,height:620});
        await measure();
        await save(panel,'narrow');
        await panel.setViewportSize({width:375,height:835});
        await panel.locator('textarea').fill('我还没答完的草稿');
        const beforeLesson=turns.length;
        await chooseMode('讲讲原理');
        await button(panel,'装箱与拆箱').waitFor();
        assert.equal(turns.length,beforeLesson);
        await save(panel,'concept');
        await button(panel,'装箱与拆箱').click();
        await panel.locator('.jc-reply pre').filter({hasText:'Integer n'}).waitFor();
        assert.equal(await panel.locator('.jc-reply code').first().innerText(),'int');
        assert.equal(await panel.locator('.jc-reply strong').first().innerText(),'装箱与拆箱');
        await save(panel,'reading');
        assert.equal(turns.at(-1).action,'concept');
        assert.equal(turns.at(-1).code,undefined);
        await button(panel,'换个例子').click();
        await panel.getByText('我们沿着刚才的例子再走一步。').waitFor();
        await chooseMode('模拟面试');
        assert.equal(await panel.locator('textarea').inputValue(),'我还没答完的草稿');
        await button(panel,'讲解这一问').click();
        await panel.getByText('先看两个键落入同一个桶时会发生什么。').waitFor();
        assert.equal(turns.at(-1).action,'concept');
        assert.equal(turns.at(-1).code,undefined);
        assert.ok(!turns.at(-1).text.includes('草稿'));
        await save(panel,'concept-reply');
        await measure();
        await chooseMode('模拟面试');
        assert.equal(await panel.locator('textarea').inputValue(),'我还没答完的草稿');
        assert.equal(await panel.getByText('先看两个键落入同一个桶时会发生什么。').count(),0);
        await panel.getByText('为什么最坏情况可能退化？').waitFor();
        assert.equal(turns.length,beforeLesson+3);
        await button(panel,'下一问').click();
        await panel.locator('.ja-focus b').nth(2).waitFor();
        assert.equal(await panel.locator('.ja-focus b').last().innerText(),'算法追问');
        await chooseTrack('八股追问');
        assert.equal(await panel.locator('textarea').inputValue(),'八股草稿');
      }
      await source.goto(process.env.COACH_LIVE?'about:blank':'https://leetcode.cn/problems/3sum/');
      await panel.getByText(/练习页已切换/).waitFor();
      if(!process.env.COACH_LIVE){
        await button(panel,'切换到 15. 三数之和').click();
        await chooseMode('模拟面试');
        await chooseTrack('综合面试');
        await panel.getByText('哈希查找的平均时间复杂度是多少？').waitFor();
        assert.equal(await panel.locator('pre').count(),0);
      }
      assert.ok(await panel.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await button(page,'撤销全部连接').click();
      await page.getByText('所有侧栏连接已撤销。').waitFor();
      await panel.reload();await panel.getByText('连接已失效',{exact:false}).waitFor();
    }
    assert.deepEqual(errors,[]);
    console.log('PASS Java coach UI, algorithm/Java/mixed interviews, concept, mock interview, hint, self-report, resume, debrief, profile, mobile, pairing. Loaded extension:',ext);
  }catch(e){
    console.log(errors);await save(page,'failure');
    const side=ctx.pages().find(p=>p.url().startsWith('chrome-extension:'));
    if(side)await save(side,'panel-failure');
    throw e;
  }finally{await ctx.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
