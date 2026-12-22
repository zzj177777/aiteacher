// Run after Vite build, with PLAYWRIGHT_MODULE_PATH set for an external Playwright installation.
// Validate all lesson fixtures with the production Python adapter. No network, API keys or student data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const root=path.resolve(__dirname,'..');
const dist=path.resolve(process.env.CLASSROOM_DIST||path.join(root,'dist'));
const shots=path.join(root,'.verification');
const origin='http://teaching-tools.test';
const credential={session_id:'labs',token:'local-fixture',title:'数学实验'};
function presets(preset,title,caption){return {tool:'model_lab',title,caption,preset};}
const requests=[
  [presets('linear_transform','矩阵怎样改变面积？','固定蓝色单位正方形，改变矩阵元素，比较橙色图形与原图的面积。'),
   presets('parabola','抛物线的平移','拖动三个参数，找出顶点的位置。'),
   presets('traveling_wave','行波','减慢播放速度，观察原点处的位移。')],
  [{tool:'draw_geometry',title:'单位圆',caption:'观察半径与弦。',objects:[{kind:'circle',coords:['0','0','1']},{kind:'segment',coords:['0','0','1','0']}]},
   {tool:'animate_scene',title:'动态点',caption:'播放或拖动进度。',duration:2,objects:[{kind:'point',coords:['4*t','0']}],readouts:[{label:'位置',expression:'4*t'}]},
   {tool:'model_lab',title:'定义域',caption:'观察定义域边界。',parameters:[{name:'a',min:-1,max:1,step:1,value:0}],
    objects:[{kind:'circle',coords:['1','2','sqrt(a)']}],readouts:[{label:'半径',expression:'sqrt(a)'}]}],
  [{tool:'draw_function',title:'正弦曲线',caption:'观察周期。',expression:'sin(x)'},
   {tool:'draw_riemann_sum',title:'面积近似',caption:'增加矩形数。',a:0,b:1,expression:'x^2'},
   {tool:'draw_mindmap',title:'思维导图',caption:'查看分支。',markdown:'# 数学\n## 代数\n- 矩阵\n## 分析\n- 积分'}],
  [{tool:'draw_diagram',title:'流程',caption:'沿箭头阅读。',diagram:'flowchart LR\nA[观察] --> B[比较]'}],
];
const visuals=JSON.parse(execFileSync(process.env.PYTHON||'python3',['-c',
  'import json,sys;from backend.drawing_tools import validate;print(json.dumps([validate(s) for s in json.load(sys.stdin)]))'],
  {cwd:root,input:JSON.stringify(requests),encoding:'utf8'}));
visuals.push([{...visuals[0][0],title:'无效实验',id:'inert',objects:[{kind:'point',coords:['alert(1)','0']}]}]);
const snapshot={mode:'chat',revision:3,working:false,completed:false,active_agent:'lecturer',profile:{goal:'探索线性变换',background:''},
  messages:visuals.map((visuals,i)=>({id:'lecture'+i,agent:'lecturer',status:'ai',text:'试一试下面的演示。',visuals})),
  plan:{id:'plan',goal:'描绘线性变换',steps:['线性变换'],nodes:[{id:'node',title:'线性变换',status:'current',delivered:true}]},
  tasks:[],evidence:[],report:null,pending_question:null};
const boardStep={id:'step',title:'用图形来比较',board:'看一看图形。',source_quote:'试一试下面的演示。',narration:'看一看图形。',focus:'',visual_ids:[visuals[0][0].id]};
const slider=async(range,value)=>range.evaluate((input,n)=>{
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(n));
  input.dispatchEvent(new Event('input',{bubbles:true}));
},value);
(async()=>{
  fs.mkdirSync(shots,{recursive:true});
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1220},reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  const errors=[],submits=[];
  page.on('pageerror',e=>errors.push(e.stack));
  page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});
  async function capture(lab,file){
    await lab.evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await lab.screenshot({path:path.join(shots,file)});
  }
  await page.addInitScript(cred=>{
    localStorage.setItem('aiteacher.learning.library.v1',JSON.stringify({library_id:'library',token:'local-fixture'}));
    localStorage.setItem('aiteacher.chat.sessions.v1',JSON.stringify([cred]));
  },credential);
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url()),p=u.pathname;
    if(u.origin!==origin)return route.abort();
    if(p.startsWith('/api/')){
      const reply=json=>route.fulfill({json});
      if(p.endsWith('/usage'))return reply({recent_calls:[],estimated_costs:{},call_count:0,failed_calls:0,prompt_tokens:0,completion_tokens:0,usage_unknown_calls:0,unpriced_calls:0,duration_ms:0});
      if(p.endsWith('/model-debug'))return reply({calls:[],retention_limit:30});
      if(p.endsWith('/import'))return reply({imported:['labs'],rejected:[]});
      if(p.endsWith('/events'))submits.push(route.request().postData());
      if(p==='/api/sessions/labs')return reply({snapshot:!page.url().includes('digital-classroom')?snapshot:{...snapshot,messages:snapshot.messages.slice(0,1)}});
      if(p.endsWith('/boards/source/lecture0'))return reply({id:'board',source_message_id:'lecture0',status:'completed',checks:{},result:{title:'实验',steps:[boardStep]}});
      if(p.endsWith('/detours/active'))return reply({detour:null});
      if(p.endsWith('/attention'))return reply({id:'attention',status:'completed',result:{steps:[]}});
      if(p.endsWith('/debug/lecturer'))return reply({call:null,reason:'not_recorded'});
      return reply({library_id:'library',token:'local-fixture',courses:[],unassigned_sessions:[],styles:[],explanations:[],characters:[],voices:[],default_voice:''});
    }
    const file=path.resolve(dist,'.'+(p==='/'||p==='/digital-classroom'?'/index.html':p));
    if(!file.startsWith(dist+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
    return route.fulfill({path:file});
  });
  try{
    await page.goto(origin+'/?lesson=labs');
    const lab=page.locator('figure[aria-label="矩阵怎样改变面积？"]');
    await lab.waitFor();
    assert.equal(await page.locator('.model-lab').count(),6);
    assert.equal(await lab.locator('.model-scene polygon').count(),2);
    assert.equal(await lab.locator('.model-readouts output').first().innerText(),'1');
    await lab.getByText('设为对照').click();
    await slider(lab.getByLabel('矩阵元素 a'),-2);
    assert.deepEqual(await lab.locator('.model-readouts output').allInnerTexts(),['-2','2']);
    assert.equal(await lab.locator('.model-overlay polygon').count(),2);
    assert.deepEqual(await lab.locator('.model-matrix>div span').allInnerTexts(),['-2','0.5','0','1']);
    await capture(lab,'lab-desktop.png');
    const input=page.getByLabel('聊天消息');
    await input.fill('我的草稿');
    await lab.getByText('带入提问').click();
    assert.match(await input.inputValue(),/^我的草稿\n.+对照组.+行列式 ad − bc = -2/);
    assert.equal(await page.getByLabel('对话对象').inputValue(),'lecturer');
    await lab.getByText('重置').click();
    assert.equal(await lab.locator('.model-readouts output').first().innerText(),'1');
    assert.equal(await lab.locator('.model-overlay').count(),0);
    const parabola=page.locator('figure[aria-label="抛物线的平移"]');
    const initial=await parabola.locator('.model-scene path').getAttribute('d');
    await slider(parabola.getByLabel("横向平移 b"),3);
    assert.notEqual(await parabola.locator('.model-scene path').getAttribute('d'),initial);
    assert.equal(await parabola.locator('.model-readouts output').innerText(),'8');
    await slider(parabola.getByLabel('二次项系数 a'),0);
    await parabola.getByText(/当 a = 0/).waitFor();
    assert.equal(await parabola.locator('.model-scene circle,.model-scene line').count(),0);
    const animation=page.locator('figure[aria-label="动态点"]');
    await animation.getByLabel('播放速度').selectOption('0.5');
    await animation.getByLabel('播放动画').click();
    await page.waitForFunction(()=>Number(document.querySelector('figure[aria-label="动态点"] input').value)>0);
    await animation.getByLabel('暂停动画').click();
    await slider(animation.getByLabel('动画进度'),.5);
    assert.equal(await animation.locator('.model-readouts output').innerText(),'2');
    const singular=page.locator('figure[aria-label="定义域"]');
    await slider(singular.getByRole('slider'),-1);
    assert.equal(await singular.locator('.model-readouts output').innerText(),'未定义');
    await singular.locator('.model-warning').waitFor();
    await slider(singular.getByRole('slider'),1);
    assert.equal(await singular.locator('.model-scene circle').count(),1);
    assert.equal(await page.locator('figure[aria-label="单位圆"] .model-scene circle').count(),1);
    assert.equal(await page.locator('figure[aria-label="行波"] .model-scene path').count(),1);
    const wave=page.locator('figure[aria-label="行波"]');
    await slider(wave.getByLabel('动画进度'),.25);
    assert.equal(await wave.locator('.model-readouts output').last().innerText(),'-2');
    await capture(wave,'lab-wave.png');
    await page.getByText(/无效实验.*模型参数无效/).waitFor();
    await page.locator('figure[aria-label="正弦曲线"] .jsxgraph-host svg path').first().waitFor({state:'attached'});
    await capture(page.locator('figure[aria-label="正弦曲线"]'),'lab-function.png');
    const area=page.locator('figure[aria-label="面积近似"]');
    await slider(area.getByRole('slider'),20);
    await area.locator('output').filter({hasText:/0\.35875/}).waitFor();
    await page.locator('.teaching-mindmap svg .markmap-node').first().waitFor({state:'attached'});
    await page.locator('.diagram-image img').waitFor();
    await capture(page.locator('figure[aria-label="思维导图"]'),'lab-map.png');
    for(const width of [1140,390,340]){
      await page.setViewportSize({width,height:920});
      await lab.scrollIntoViewIfNeeded();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const overflow=await page.locator('.model-lab').evaluateAll(nodes=>nodes.filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.getAttribute('aria-label')));
      assert.deepEqual(overflow,[]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(width===390)await capture(lab,'lab-mobile.png');
    }
    await page.setViewportSize({width:1440,height:960});
    await page.goto(origin+'/digital-classroom?session=labs');
    await page.getByRole('heading',{name:'用图形来比较'}).waitFor();
    await page.getByRole('button',{name:'听懂了，继续'}).click();
    await page.locator('.whiteboard .model-lab').waitFor();
    await slider(lab.getByLabel('矩阵元素 a'),2);
    assert.equal(await lab.locator('.model-readouts output').first().innerText(),'2');
    await page.locator('.whiteboard').screenshot({path:path.join(shots,'lab-board.png')});
    await lab.getByText('带入提问').click();
    assert.match(await page.getByLabel('给数字人老师发消息').inputValue(),/矩阵元素 a = 2/);
    assert.deepEqual(submits,[]);
    assert.deepEqual(errors,[]);
    console.log('Seven teaching tools, three presets, error recovery, animation, comparison, drafts, digital board and responsive layouts passed.');
  }catch(error){
    console.error(errors,await page.locator('.drawing-error').allInnerTexts());
    await page.screenshot({path:path.join(shots,'lab-error.png')});
    throw error;
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
