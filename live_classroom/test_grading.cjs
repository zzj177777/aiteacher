// Requires a configured local classroom. Use synthetic questions with exact answers.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:695,height:810}});
    page.setDefaultTimeout(5000);
    const errors=[],times=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem('live.b.teachingMode','auto');
      window.speechSynthesis.speak=u=>{window.current=u;u.onstart()};
      window.speechSynthesis.cancel=()=>{};
    });
    await page.goto('http://127.0.0.1:8020/?mode=b');
    const cases=[
      ['form','请写出矩阵。','$2x²+y²+6xy$','对角线是2和1，另外两格都是3'],
      ['entry','两个位置各填多少？','$2x²+6xy+y²$','三'],
      ['arithmetic','计算结果。','$1/3+1/6$','0.5'],
      ['equivalent','请展开。','$(x+2)^2$','x²+4x+4'],
      ['determinant','求这个行列式。','$\\begin{vmatrix}2&-1\\\\3&4\\end{vmatrix}$','11'],
      ['transpose','求转置。','$A=[[1,2],[3,4]]$','[[1,3],[2,4]]']
    ];
    for(const [kind,speech,line,answer] of cases){
      await page.evaluate(({kind,speech,line})=>{
        const board=[line];
        localStorage.setItem('live.dynamic.v1',JSON.stringify({goal:'别的例题',history:[{role:'老师',text:speech}],
          count:3,board,last:{action:'提问',title:'独立练习',speech,board,question:{prompt:speech,kind,board}}}));
      },{kind,speech,line});
      await page.reload();
      await page.getByText('等你作答',{exact:true}).waitFor();
      await page.selectOption('#voice','local');
      await page.fill('#question',answer);
      const ms=await page.evaluate(()=>new Promise(resolve=>{
        const start=performance.now();
        const title=document.getElementById('heading');
        const obs=new MutationObserver(()=>{
          if(title.textContent==='回答正确'){
            obs.disconnect();
            requestAnimationFrame(()=>resolve(performance.now()-start));
          }
        });
        obs.observe(title,{childList:true});
        document.getElementById('send').click();
        setTimeout(()=>resolve(-1),3500);
      }));
      assert(ms>0,kind+' '+await page.innerText('#caption'));
      assert.equal(await page.innerText('#count'),'本地验算');
      times.push(Math.round(ms*10)/10);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS exact answers: submit to UI frame ms',times);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
