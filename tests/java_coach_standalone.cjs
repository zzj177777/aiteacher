// Disposable Chromium profile. Every remote request is intercepted, no local server needed.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const pkg=path.resolve(process.env.COACH_PACKAGE||'dist/java-coach-standalone');
const sampleKey='test-only-never-a-real-secret';
const output='.verification';
fs.mkdirSync(output,{recursive:true});
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'standalone-test-'));
  const ctx=await chromium.launchPersistentContext(dir,{headless:true,channel:'chromium',
    viewport:{width:375,height:835},args:['--disable-extensions-except='+pkg,'--load-extension='+pkg]});
  const unexpected=[],requests=[],errors=[];
  ctx.setDefaultTimeout(7500);
  ctx.on('weberror',e=>errors.push(e.error().message));
  let status=200;
  const panel=ctx.pages()[0]||await ctx.newPage();
  const button=name=>panel.getByRole('button',{name,exact:true});
  const mode=async(name)=>{await button('切换陪练模式').click();await button(name).click();};
  const save=name=>panel.screenshot({path:output+'/standalone-'+name+'.png'});
  const local=()=>panel.evaluate(()=>chrome.storage.local.get(null));
  try{
    await ctx.route(/^https?:/,async route=>{
      const req=route.request();
      if(req.url()==='https://leetcode.cn/problems/two-sum/')return route.fulfill({
        contentType:'text/html',body:'<div class="monaco-editor"></div><script>window.answer=1;window.monaco={editor:{getModels:()=>[{getLanguageId:()=>"java",getValue:()=>"class Solution { HashMap<Integer,Integer> privateMarker; int a="+answer+"; }"}]}}</script>'
      });
      if(req.url()==='https://api.deepseek.com/chat/completions'){
        if(req.headers().authorization!=='Bearer '+sampleKey)errors.push('Authorization mismatch');
        const body=req.postDataJSON();
        requests.push({model:body.model,context:JSON.parse(body.messages[1].content)});
        return route.fulfill({status,json:{choices:[{message:{content:'模拟回复 '+requests.length}}]}});
      }
      unexpected.push(req.url());return route.abort();
    });
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
    await panel.goto('chrome-extension://'+new URL(worker.url()).hostname+'/index.html');
    await button('保存并开始').waitFor();
    await save('start');
    await panel.locator('#key').fill(sampleKey);
    await button('保存并开始').click();
    const source=await ctx.newPage();
    await source.goto('https://leetcode.cn/problems/two-sum/');await source.bringToFront();
    await panel.getByText('1. 两数之和').waitFor();
    await mode('盯着我写代码');
    await panel.waitForFunction(async()=> (await chrome.storage.local.get('practice.1'))['practice.1']?.code.includes('a=1'));
    await source.evaluate(()=>window.answer=2);
    await panel.waitForFunction(async()=> (await chrome.storage.local.get('practice.1'))['practice.1']?.code.includes('a=2'),null,{timeout:15500});
    assert.equal(requests.length,0);
    await source.evaluate(()=>window.answer=3);
    await button('分析').click();
    await panel.getByText('模拟回复 1').waitFor();
    assert.ok(requests[0].context.java.includes('a=3'));
    assert.equal(requests[0].model,'deepseek-flash');
    await mode('模拟面试');
    await button('八股追问').click();
    await panel.getByText('模拟回复 2').waitFor();
    assert.ok(requests[1].context.technologies.includes('HashMap'));
    await button('讲解这一问').click();
    await panel.getByText('模拟回复 3').waitFor();
    await mode('模拟面试');
    await button('切换面试方向').click();await button('综合面试').click();
    await panel.getByText('模拟回复 4').waitFor();
    await button('下一问').click();
    await panel.getByText('模拟回复 5').waitFor();
    assert.deepEqual(requests.slice(-2).map(r=>r.context.focus),['algorithm','java']);
    await mode('教教我');
    await panel.getByText('模拟回复 6').waitFor();
    await mode('先聊聊思路');
    await panel.locator('.jc-compose textarea').fill('逐一找补数');
    await button('发送').click();await panel.getByText('模拟回复 7').waitFor();
    assert.ok(!JSON.stringify(requests.slice(1)).includes('privateMarker'));
    assert.ok(!JSON.stringify(await local()).includes(sampleKey));
    await panel.reload();
    await panel.getByText('模拟回复 7').waitFor();
    await button('设置').click();
    await panel.getByRole('combobox').selectOption('deepseek-v4-pro');
    await button('保存设置').click();
    await panel.locator('dialog').waitFor({state:'detached'});
    status=401;
    await panel.locator('.jc-compose textarea').fill('试试无效密钥');
    await button('发送').click();await panel.getByText(/密钥无效/).waitFor();
    assert.equal(requests.at(-1).model,'deepseek-v4-pro');
    await button('设置').click();
    await button('移除密钥').click();
    await panel.getByText('密钥已移除。').waitFor();
    assert.equal(await panel.evaluate(async()=>!!(await chrome.storage.session.get('connection')).connection),false);
    panel.once('dialog',d=>d.accept());
    await button('清空本机练习记录').click();
    await panel.getByText('本机对话和代码已清空。').waitFor();
    assert.deepEqual(await local(),{});
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS: standalone install, storage, 10s capture, 5 modes, mixed interview, resume, auth failure, key removal, clear data. No backend traffic.');
  }catch(e){await save('failure');console.log(errors,unexpected);throw e;}
  finally{await ctx.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
