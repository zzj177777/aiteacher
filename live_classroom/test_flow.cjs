const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const p=await browser.newPage({viewport:{width:695,height:790}});
  p.setDefaultTimeout(5000);
  const errors=[],phases=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    localStorage.setItem('live.b.agentVersion','1');
    localStorage.setItem('live.b.teachingMode','lead');
    window.SpeechRecognition=class {start(){window.rec=this}abort(){}};
    window.spoken=[];
    const timer=window.setTimeout;
    window.setTimeout=(fn,ms,...args)=>{
      if(ms===25000)window.remind=fn;
      if(ms===7000)window.silence=fn;
      return timer(fn,ms,...args);
    };
    window.speechSynthesis.speak=u=>{
      window.spoken.push(u.text);u.onstart();
      if(window.spoken.length>1||!u.text.startsWith('你好，我是林老师'))setTimeout(()=>u.onend(),60);
    };
    window.speechSynthesis.cancel=()=>{};
  });
  await p.route('**/config',r=>r.fulfill({json:{llm:true}}));
  const lessonIds=new Set();
  await p.route('**/lesson-bill',r=>{
    lessonIds.add(r.request().headers()['x-lesson']);
    return r.fulfill({json:{calls:6,lesson:4,review:1,retry:1,unpriced:1,pending:0,
      cost:.0367,lesson_cost:.018,review_cost:.002,asr_cost:.0167,seconds:60,chars:0,
      incoming:4102,hit:100,outgoing:1200,models:['deepseek-flash','seed-asr-realtime-2.0']}});
  });
  await p.route('**/dynamic',r=>{
    lessonIds.add(r.request().headers()['x-lesson']);
    const req=r.request().postDataJSON(),phase=req.guide.phase;
    phases.push(phase);
    const quiz=['practice','transfer'].includes(phase);
    const grading=phase==='grade', correct=grading&&req.history.at(-1).text==='3';
    const board=grading?req.board:[phase==='transfer'?'$1+2$':'$2+1$'];
    const speech=quiz?'这道题的结果是多少？':grading?(correct?'答对了。':'再试一次。'):'我们一起来看。';
    const action=quiz||(grading&&!correct)?'提问':phase==='summary'?'结束':'讲解';
    const response={action,title:phase,speech,board,memory:phase,sources:[]};
    if(quiz)response.question={prompt:speech,board,kind:'arithmetic'};
    if(grading)Object.assign(response,{checked:true,verdict:correct?'correct':'incorrect',question:correct?null:req.question});
    return r.fulfill({json:response});
  });
  await p.goto('http://127.0.0.1:18714/?mode=b');
  const wait=t=>p.locator('#status').getByText(t,{exact:true}).waitFor();
  const say=async text=>{await p.fill('#question',text);await p.click('#send')};
  await wait('准备就绪');
  assert.equal(await p.inputValue('#pace'),'lead');
  const voice=text=>p.evaluate(text=>{
    for(const isFinal of [false,true]){
      const r=[{transcript:text}];r.isFinal=isFinal;window.rec.onresult({resultIndex:0,results:[r]});
    }
  },text);
  await p.getByText('开麦上课',{exact:true}).click();
  await p.evaluate(()=>{
    const r=[{transcript:'老'}];r.isFinal=false;
    window.rec.onresult({resultIndex:0,results:[r]});
    window.silence();
  });
  await wait('等你回应');
  assert.equal(phases.length,0);
  assert.equal(await p.evaluate(()=>window.spoken.length),2);
  assert.match(await p.evaluate(()=>window.spoken[0]),/你好，我是林老师.*二次型.*学过.*？/);
  await p.evaluate(()=>window.remind());await wait('等你回应');
  assert.match(await p.evaluate(()=>window.spoken.at(-1)),/第一次学/);
  assert.equal(phases.length,0);
  await p.evaluate(()=>{
    const r=[{transcript:'老'}];r.isFinal=false;
    window.rec.onresult({resultIndex:0,results:[r]});
    window.silence();
  });
  await wait('等你回应');
  assert.equal(phases.length,0);
  await voice('老师你好');await wait('等你回应');
  assert.equal(phases.length,0);
  await voice('我以前学过，想复习一下。');await wait('等你回应');
  assert.match(await p.evaluate(()=>window.spoken.at(-1)),/还有什么问题吗/);
  assert.deepEqual(phases,['intro','example']);
  await p.screenshot({path:'.verification/flow-check.png',fullPage:true});
  await voice('没听懂');await wait('等你回应');
  assert.equal(phases.at(-1),'repair');
  await p.reload();await wait('等你回应');
  await p.click('#mic');await voice('没有。');await wait('等你作答');
  await say('4');await wait('等你作答');
  assert.match(await p.evaluate(()=>window.spoken.at(-1)),/再试试吗/);
  await say('5');await wait('等你回应');
  assert.equal(phases.at(-1),'repair');
  await say('继续');await wait('等你作答');
  await say('3');await wait('等你作答');
  assert.deepEqual(phases.slice(-3),['grade','bridge','transfer']);
  await say('3');await wait('等你回应');
  await voice('有。');await wait('等你回应');
  assert.equal(phases.at(-1),'grade');
  await say('为什么要这样算');await wait('等你回应');
  assert.equal(phases.at(-1),'answer');
  await voice('没有疑问了');await wait('已完成');
  assert.equal(phases.at(-1),'summary');
  const d=await p.evaluate(()=>JSON.parse(localStorage.getItem('live.dynamic.v1')));
  assert.deepEqual(d.flow.results,['练习需要补讲','练习独立答对','迁移独立答对']);
  await p.getByText('已保存至「我的笔记」').waitFor();
  assert.equal(await p.getAttribute('#mic','aria-pressed'),'false');
  await p.getByText('¥0.0367',{exact:true}).waitFor();
  assert.match(await p.innerText('.lesson-bill'),/未计入/);
  assert.deepEqual([...lessonIds],[d.id]);
  await p.click('.bill-total + details summary');
  assert.match(await p.innerText('.lesson-bill'),/4102/);
  await p.screenshot({path:'.verification/summary.png',fullPage:true});
  await p.reload();await wait('已完成');
  await p.getByText('已保存至「我的笔记」').waitFor();
  await p.click('#reset');await wait('准备就绪');
  await p.evaluate(()=>localStorage.removeItem('live.b.library'));
  await p.reload();await wait('准备就绪');
  await p.setViewportSize({width:375,height:812});
  await p.click('.my-notes');
  await p.locator('.note-entry').waitFor();
  assert.equal(await p.locator('.note-entry').count(),1);
  await p.fill('.notebook input','无匹配内容');
  assert.equal(await p.locator('.note-entry').count(),0);
  await p.fill('.notebook input','我们一起来看');
  await p.screenshot({path:'.verification/my-notes.png'});
  await p.click('.note-entry strong');
  await p.locator('.sheet .bill-total').waitFor();
  assert.equal(await p.locator('.sheet h2').innerText(),d.goal);
  assert.equal(await p.locator('.sheet > details').count(),d.notes.length);
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=375));
  assert.deepEqual([...lessonIds],[d.id]);
  const download=p.waitForEvent('download');
  await p.getByText('导出 Markdown').click();
  assert((await download).suggestedFilename().endsWith('.md'));
  await p.getByText('← 返回我的笔记').click();
  await p.locator('.note-entry').waitFor();
  p.once('dialog',d=>d.accept());
  await p.locator('.note-entry').getByText('删除').click();
  await p.locator('.note-entry').waitFor({state:'hidden'});
  await p.click('.sheet-head button');
  await wait('准备就绪');
  await p.evaluate(d=>localStorage.setItem('live.b.library',JSON.stringify([d,{...d,id:crypto.randomUUID(),goal:'旧课程'}])),d);
  await p.reload();await wait('准备就绪');await p.click('.my-notes');
  await p.locator('.note-entry').waitFor();
  assert.equal(await p.locator('.note-entry').count(),1);
  assert.equal(await p.locator('.note-entry strong').innerText(),'旧课程');
  assert.deepEqual(errors,[]);
  console.log('PASS full lesson',phases.join(' > '));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
