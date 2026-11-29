// Real UI -> HTTP -> isolated source files -> actual agent system input; no paid calls.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {spawn}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'D:/vibe coding/DeepTutor/web/node_modules/playwright');
const root=path.resolve(__dirname,'..');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function port(){const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const value=server.address().port;await new Promise(resolve=>server.close(resolve));return value;}
(async()=>{
 const number=await port(),origin=`http://127.0.0.1:${number}`;
 const process=spawn(global.process.env.PYTHON||'C:/Python312/python.exe',[path.join(__dirname,'prompt_editor_fixture.py'),String(number)],{cwd:root,windowsHide:true,stdio:'ignore'});
 let browser;
 try{
  let ready=false;for(let i=0;i<100;i++){try{if((await fetch(origin+'/api/health')).ok){ready=true;break;}}catch{}await delay(100);}
  assert.ok(ready,'isolated prompt server starts');
  const endpoint=origin+'/api/prompt-editor',catalog=await (await fetch(endpoint)).json();
  assert.equal(catalog.prompts.length,40);
  const base=await (await fetch(endpoint+'/lecturer_core')).json();
  const write=body=>fetch(endpoint+'/lecturer_core',{method:'PUT',headers:{'Content-Type':'application/json','X-Prompt-Editor':'1'},body:JSON.stringify(body)});
  const body={content:base.content+' forbidden',expected_revision:base.revision};
  assert.equal((await fetch(endpoint+'/lecturer_core',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).status,403);
  assert.equal((await fetch(endpoint+'/lecturer_core',{method:'PUT',headers:{'Content-Type':'application/json','X-Prompt-Editor':'1',Origin:'https://foreign.test'},body:JSON.stringify(body)})).status,403);
  const foreignHostStatus=await new Promise((resolve,reject)=>require('node:http').get(endpoint,{headers:{Host:'foreign.test'}},response=>{response.resume();resolve(response.statusCode);}).on('error',reject));
  assert.equal(foreignHostStatus,403);
  browser=await chromium.launch({channel:'msedge',headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/prompt-debug');
  const code=page.getByRole('textbox',{name:'提示词源码',exact:true});
  await code.waitFor();assert.equal(await code.inputValue(),base.content);
  const marker='\nUI 热更新验证：先用生活例子解释。<img src=x onerror=alert(1)>';
  await code.fill(base.content+marker);
  const assessment=catalog.prompts.find(item=>item.group==='assessment');
  const lecturer=catalog.prompts.find(item=>item.id==='lecturer_core');
  await page.getByRole('textbox',{name:'搜索提示词'}).fill('测评');
  await page.getByRole('button',{name:'编辑'+assessment.name,exact:true}).click();
  await code.waitFor();await page.getByRole('textbox',{name:'搜索提示词'}).fill('授课');
  await page.getByRole('button',{name:'编辑'+lecturer.name,exact:true}).click();
  await code.waitFor();assert.equal(await code.inputValue(),base.content+marker,'switching agents preserves drafts');
  await page.getByRole('button',{name:'原文预览',exact:true}).click();
  assert.ok((await page.getByLabel('提示词原文预览').textContent()).includes(marker));
  assert.equal(await page.locator('.prompt-code-preview img').count(),0,'prompt preview cannot execute HTML');
  await page.getByRole('button',{name:'编辑源码',exact:true}).click();
  await page.getByRole('button',{name:'保存到代码并生效',exact:true}).click();
  await page.getByText('已写入源码，后续模型调用使用新提示词。',{exact:true}).waitFor();
  let live=await (await fetch(origin+'/api/test-prompt-live')).json();
  assert.equal(live.source,base.content+marker);assert.equal(live.source,live.mirror);assert.ok(live.system.includes(marker),'next actual agent input includes the UI edit');
  await page.reload();await code.waitFor();assert.equal(await code.inputValue(),base.content+marker,'saved text survives page reload');
  await code.fill(base.content+marker+'\n未保存的草稿');
  const current=await (await fetch(endpoint+'/lecturer_core')).json();
  assert.equal((await write({content:base.content+'\n其他窗口修改',expected_revision:current.revision})).status,200);
  await page.getByRole('button',{name:'保存到代码并生效',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'文件已被其他窗口或代码修改'}).waitFor();
  assert.ok((await code.inputValue()).endsWith('未保存的草稿'),'conflict keeps the unsaved draft');
  await page.getByRole('button',{name:'放弃草稿并重新读取',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('textarea[aria-label="提示词源码"]')?.value.endsWith('其他窗口修改'));
  await page.getByRole('button',{name:'恢复到此次保存前',exact:true}).last().click();
  await page.getByText('已恢复到这次保存前的版本，并立即生效。',{exact:true}).waitFor();
  live=await (await fetch(origin+'/api/test-prompt-live')).json();
  assert.equal(live.source,base.content);assert.equal(live.mirror,base.content);assert.ok(!live.system.includes(marker));
  fs.mkdirSync(path.join(root,'.verification'),{recursive:true});
  await page.screenshot({path:path.join(root,'.verification/prompt-editor-desktop.png'),fullPage:true});
  for(const width of [1033,390]){await page.setViewportSize({width,height:892});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'prompt UI fits small screens');}
  await page.screenshot({path:path.join(root,'.verification/prompt-editor-mobile.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  console.log('PASS prompt editor: source+mirror, next model input, reload, drafts, conflict, undo, local guard, safe preview, responsive UI');
 }finally{if(browser)await browser.close();process.kill();}
})().catch(error=>{console.error(error);global.process.exitCode=1;});
