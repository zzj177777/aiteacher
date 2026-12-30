// Isolated browser regression: built assets + mocked API, no real student data or model calls.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'D:/vibe coding/DeepTutor/web/node_modules/playwright');
const origin='http://digital-lesson-switch.test',dist=path.resolve(__dirname,'../dist');
const old={session_id:'lesson-old',token:'OLD_TEST_TOKEN',title:'第一节'},next={session_id:'lesson-next',token:'TEXT_TEST_TOKEN',title:'第二节'};
function snapshot(sid){const completed=sid===old.session_id,title=completed?'第一节已结束':'第二节：新的学习内容';return {mode:'chat',revision:3,working:false,completed,active_agent:'lecturer',profile:{goal:title,background:''},messages:[{id:sid+'-lecture',agent:'lecturer',status:'ai',text:title}],plan:{id:sid+'-plan',goal:title,steps:[title],nodes:[{id:sid+'-node',title,status:completed?'completed':'current',delivered:true}]},tasks:[],evidence:[],report:null,pending_question:null};}
(async()=>{
 const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'}),errors=[],requests=[];let activeDetour=null;
  context.setDefaultTimeout(10000);
  context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)));
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url()),p=url.pathname;
   if(url.origin!==origin)return route.abort();
   if(p.startsWith('/api/')){
    requests.push({path:p,authorization:route.request().headers().authorization});
    const reply=(json,status=200)=>route.fulfill({status,json});
    if(p==='/api/learning-library/import')return reply({imported:[old.session_id,next.session_id],rejected:[]});
    if(p==='/api/learning-library')return reply({courses:[],unassigned_sessions:[]});
    if(p==='/api/teacher-styles')return reply({styles:[]});
    if(p==='/api/digital-human/characters')return reply({characters:[]});
    if(p==='/api/digital-human/voices')return reply({default_voice:'',voices:[]});
    if(p==='/api/courses/course-a/sections/section-next/open')return reply({session_id:next.session_id,snapshot:snapshot(next.session_id)});
    if(p.endsWith('/debug/lecturer')){
     const sid=p.split('/')[3];assert.equal(url.searchParams.get('message_id'),sid+'-lecture');
     if(sid===old.session_id)return reply({call:null,reason:'not_recorded'});
     return reply({call:{id:'lecture-input-trace',at:'2026-11-28T00:00:00Z',status:'completed',request:{model:'fixture-teacher',messages:[{role:'system',content:'你是测试授课教师，先解释再举例。'},{role:'user',content:JSON.stringify({objective:'第二节教学目标',classroom:{profile:{goal:'当前小课'},messages:[{text:'学生的真实测试提问'}]}})}],tools:[{type:'function',function:{name:'submit_lecturer_result'}}],tool_choice:'required',thinking:{type:'disabled'}}},reason:null});
    }
    const session=p.match(/^\/api\/sessions\/([^/]+)$/);
    if(session)return session[1]==='missing'?reply({detail:'指定小课不存在或无权访问。'},404):reply({snapshot:snapshot(session[1])});
    if(p.endsWith('/plain-language'))return reply({explanations:[]});
    if(p.includes('/model-debug'))return reply({calls:[],retention_limit:30});
    if(p.endsWith('/usage'))return reply({call_count:0,failed_calls:0,prompt_tokens:0,completion_tokens:0,usage_unknown_calls:0,unpriced_calls:0,estimated_costs:{},recent_calls:[],duration_ms:0});
    const board=p.match(/^\/api\/sessions\/([^/]+)\/boards\/source\/([^/]+)$/);
    if(board){const sid=board[1],steps=[{id:sid+'-step',title:sid===old.session_id?'旧课末尾白板':'新课第一块白板',board:'这是'+sid+'的内容。\n**重点** $x^2$ <script>literal</script>',focus:'',narration:'当前小课讲解。',source_quote:'当前小课讲解。',visual_ids:[]}];if(sid===next.session_id)steps.push({...steps[0],id:sid+'-step-2',title:'新课第二块白板',board:'第二步白板原文。',narration:'第二步讲稿原文。'});return reply({id:sid+'-board',source_message_id:board[2],status:'completed',checks:{},result:{title:'当前小课白板',steps}});}
    if(p.endsWith('/understood'))return reply({understood_step_ids:[next.session_id+'-step']});
    if(p.endsWith('/detours/test-detour/return')){activeDetour=null;return reply({});}
    if(p.endsWith('/detours/active'))return reply({detour:activeDetour});
    if(p.endsWith('/attention'))return reply({id:'attention',status:'completed',result:{steps:[]}});
    return reply({detail:'Fixture: unavailable optional endpoint'},404);
   }
   const file=path.resolve(dist,'.'+(p==='/'||p==='/digital-classroom'?'/index.html':p));
   if(!file.startsWith(dist+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({body:fs.readFileSync(file),contentType:{'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf'}[path.extname(file)]||'application/octet-stream'});
  });
  const text=await context.newPage();
  await text.goto(origin);
  await text.evaluate(({old,next})=>{
   localStorage.setItem('aiteacher.learning.library.v1',JSON.stringify({library_id:'library-a',token:'LIBRARY_TEST_TOKEN'}));
   localStorage.setItem('aiteacher.learning.navigation.v1',JSON.stringify({view:'classroom',session_id:next.session_id}));
   localStorage.setItem('aiteacher.chat.sessions.v1',JSON.stringify([next]));
   localStorage.setItem('aiteacher.digital.sessions.v1',JSON.stringify([old]));
   localStorage.setItem('aiteacher.digital.active.v1',old.session_id);
  },{old,next});
  await text.reload();
  const entry=text.locator('a.digital-classroom-entry');await entry.waitFor();
  assert.equal(await entry.getAttribute('href'),'/digital-classroom?session=lesson-next','text entry must identify the current small lesson');
  const popupPromise=context.waitForEvent('page');await entry.click();const digital=await popupPromise;await digital.waitForLoadState();
  await digital.getByRole('heading',{name:'新课第一块白板',exact:true}).waitFor();
  assert.equal(await digital.getByText('旧课末尾白板',{exact:true}).count(),0);
  assert.equal(await digital.locator('textarea[aria-label="给数字人老师发消息"]').isDisabled(),false);
  await digital.getByRole('button',{name:'步骤调试',exact:true}).click();
  const debug=digital.getByRole('complementary',{name:'当前步骤调试'});
  assert.equal(await debug.locator('pre[aria-label="授课 Agent 原始输出"]').textContent(),snapshot(next.session_id).messages[0].text,'show the lecturer output rather than the rewritten narration');
  await debug.locator('.step-debug-input summary').filter({hasText:'系统提示词'}).click();
  assert.equal(await debug.locator('pre[aria-label="系统提示词"]').textContent(),'你是测试授课教师，先解释再举例。');
  await debug.locator('.step-debug-input summary').filter({hasText:'用户输入与课堂上下文'}).click();
  assert.ok((await debug.locator('pre[aria-label="用户输入与课堂上下文"]').textContent()).includes('学生的真实测试提问'));
  await debug.locator('.step-debug-input summary').filter({hasText:'完整请求 JSON'}).click();
  assert.equal(JSON.parse(await debug.locator('pre[aria-label="完整请求 JSON"]').textContent()).tools[0].function.name,'submit_lecturer_result');
  assert.equal(await debug.locator('pre[aria-label="当前步骤讲稿"]').textContent(),'当前小课讲解。');
  assert.equal(await debug.locator('pre[aria-label="当前步骤白板"]').textContent(),'这是lesson-next的内容。\n**重点** $x^2$ <script>literal</script>');
  assert.equal(await debug.locator('script').count(),0,'raw debugging text must never execute HTML');
  await digital.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copiedDebugText=text;}}}));
  await debug.getByRole('button',{name:'复制当前步骤讲稿'}).click();
  assert.equal(await digital.evaluate(()=>window.copiedDebugText),'当前小课讲解。');
  await debug.getByRole('button',{name:'复制授课 Agent 原始输出'}).click();
  assert.equal(await digital.evaluate(()=>window.copiedDebugText),snapshot(next.session_id).messages[0].text);
  await debug.getByRole('button',{name:'复制完整请求 JSON'}).click();
  assert.equal(JSON.parse(await digital.evaluate(()=>window.copiedDebugText)).model,'fixture-teacher');
  await digital.getByRole('button',{name:'听懂了，继续',exact:true}).click();
  await digital.getByRole('heading',{name:'新课第二块白板',exact:true}).waitFor();
  assert.equal(await debug.locator('pre[aria-label="授课 Agent 原始输出"]').textContent(),snapshot(next.session_id).messages[0].text,'steps of one lecture keep the same complete source');
  assert.equal(await debug.locator('pre[aria-label="当前步骤讲稿"]').textContent(),'第二步讲稿原文。');
  assert.equal(await debug.locator('pre[aria-label="当前步骤白板"]').textContent(),'第二步白板原文。');
  await digital.getByRole('button',{name:'回看上一步板书'}).click();
  await digital.getByRole('heading',{name:'新课第一块白板',exact:true}).waitFor();
  const boxes=await digital.locator('.digital-board-panel,.step-debug-panel').evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {left:b.left,right:b.right};}));
  assert.ok(boxes[1].left>=boxes[0].right,'desktop debug sidebar is to the right of the whiteboard');
  for(const width of [1033,390]){await digital.setViewportSize({width,height:892});assert.equal(await digital.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'debug text must not overflow narrow screens');}
  await digital.setViewportSize({width:1440,height:1000});
  await digital.screenshot({path:path.resolve(__dirname,'../.verification/step-debug-desktop.png'),fullPage:true});
  assert.ok(requests.some(r=>r.path==='/api/sessions/lesson-next'&&r.authorization==='Bearer TEXT_TEST_TOKEN'),'legacy text credential is reused without putting it in the URL');
  await digital.evaluate(()=>localStorage.setItem('aiteacher.digital.active.v1','lesson-old'));
  await digital.reload();await digital.getByRole('heading',{name:'新课第一块白板',exact:true}).waitFor();
  assert.ok(digital.url().endsWith('?session=lesson-next'),'refresh keeps explicit lesson despite stale global active state');
  await digital.getByRole('combobox',{name:'恢复数字人课程'}).selectOption('lesson-old');
  await digital.getByRole('heading',{name:'旧课末尾白板',exact:true}).waitFor();
  assert.equal(await debug.locator('pre[aria-label="授课 Agent 原始输出"]').textContent(),snapshot(old.session_id).messages[0].text,'source follows the selected lesson');
  await debug.getByText('这段历史授课没有记录模型输入，无法补录；新生成的授课会记录实际请求。',{exact:true}).waitFor();
  assert.equal(await debug.locator('pre[aria-label="系统提示词"]').count(),0,'never show another lesson request for an unrecorded historical lecture');
  assert.ok(digital.url().endsWith('?session=lesson-old'));
  await digital.getByRole('combobox',{name:'恢复数字人课程'}).selectOption('lesson-next');
  await digital.getByRole('heading',{name:'新课第一块白板',exact:true}).waitFor();
  await digital.goto(origin+'/digital-classroom?course=course-a&section=section-next');
  await digital.getByRole('heading',{name:'新课第一块白板',exact:true}).waitFor();
  assert.ok(digital.url().endsWith('?session=lesson-next'),'section entry becomes a stable session URL');
  await digital.evaluate(()=>localStorage.setItem('aiteacher.digital.sessions.v1','broken-json'));
  await digital.reload();await digital.getByRole('heading',{name:'新课第一块白板',exact:true}).waitFor();
  activeDetour={id:'test-detour',status:'completed',resolution:'',anchor:{step_id:'lesson-next-step',index:0,page:0,revealed:1,text_mode:'sentence',title:'新课第一块白板'},quote:'重点',question:'没懂',result:{title:'补讲',intro:'先补清这里',return_transition:'补清了，回到原来的主线。',steps:[{id:'detour-step',title:'补讲当前概念',board:'补讲白板原文。',narration:'补讲讲稿原文。',focus:''}]}};
  await digital.reload();await digital.getByRole('heading',{name:'补讲当前概念',exact:true}).waitFor();
  assert.equal(await debug.locator('pre[aria-label="当前步骤讲稿"]').textContent(),'补讲讲稿原文。');
  assert.equal(await debug.locator('pre[aria-label="当前步骤白板"]').textContent(),'补讲白板原文。');
  assert.equal(await debug.locator('pre[aria-label="回归主线过渡语"]').textContent(),'补清了，回到原来的主线。');
  await digital.getByRole('button',{name:'先回主线'}).click();
  await digital.getByRole('heading',{name:'新课第一块白板',exact:true}).waitFor();
  assert.equal(await debug.locator('pre[aria-label="当前步骤讲稿"]').textContent(),'当前小课讲解。');
  await digital.goto(origin+'/digital-classroom?session=missing');
  await digital.getByRole('alert').filter({hasText:'指定小课不存在或无权访问'}).waitFor();
  assert.equal(await digital.getByRole('region',{name:'固定课堂白板'}).count(),0,'failed explicit session must never fall back to the completed old lesson');
  await digital.getByRole('button',{name:'新课',exact:true}).click();assert.equal(new URL(digital.url()).search,'');
  assert.deepEqual(errors,[]);
  assert.equal(await debug.locator('pre').count(),0,'fresh lessons must not retain old debugging content');
  console.log('PASS: lesson switching plus current-step raw narration/board debugging, step navigation, detour content, escaped HTML/formulas/newlines, right sidebar, narrow layouts and stale-debug isolation.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
