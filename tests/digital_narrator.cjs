const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const code=ts.transpileModule(fs.readFileSync('src/digitalNarrator.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const pending=[],events=[],errors=[],plays=[],playbackRates=[],revoked=[],frames=new Map();let objectId=0,frameId=0;
 class Audio{constructor(){this.paused=true;this.src='';Audio.instance=this;}set src(value){this._src=value;this.currentTime=0;this.playbackRate=1;this.defaultPlaybackRate=1;}get src(){return this._src;}play(){this.paused=false;plays.push(this.src);playbackRates.push(this.playbackRate);return Promise.resolve();}pause(){this.paused=true;}load(){}removeAttribute(){this.src='';}}
 const context={exports:{},Audio,fetch:(url,options)=>new Promise(resolve=>pending.push({url,body:JSON.parse(options.body),resolve,signal:options.signal})),URL:{createObjectURL:()=>`blob:${++objectId}`,revokeObjectURL:url=>revoked.push(url)},requestAnimationFrame:callback=>{frames.set(++frameId,callback);return frameId;},cancelAnimationFrame:id=>frames.delete(id),AbortController,Uint8Array,Math,Blob,atob};
 vm.runInNewContext(code,context);
 const mouth={current:0};const narrator=new context.exports.DigitalNarrator(mouth,(status,message)=>events.push({status,id:message?.id}),e=>errors.push(e));
 function finishFetch(index,chunks=1,ok=true){pending[index].resolve({ok,headers:{get:()=>String(chunks)},blob:async()=>({}),json:async()=>({detail:'voice failed'})});}
 function finishSync(index,chunks,cue,aligned=true){pending[index].resolve({ok:true,json:async()=>({audio:Buffer.from('audio').toString('base64'),chunks,cue,aligned})});}
 function frame(){const callbacks=[...frames.values()];frames.clear();callbacks.forEach(callback=>callback());}
 return {narrator,pending,events,errors,plays,playbackRates,revoked,mouth,finishFetch,finishSync,frame,audio:()=>Audio.instance,normalizeRate:context.exports.normalizePlaybackRate};
}
const cred={session_id:'session-a',token:'secret'},message=id=>({id,agent:'lecturer',text:'教学内容'});
(async()=>{
 {
  const f=fixture();
  for(const rate of [.5,.75,1,1.25,1.5,1.75,2])assert.equal(f.normalizeRate(rate),rate);
  for(const value of [0,-1,3,1.1,NaN,Infinity,'1.5',null,{},undefined])assert.equal(f.normalizeRate(value),1);
  f.narrator.setPlaybackRate(1.5);f.narrator.enqueue(cred,message('speed-loading'));
  f.narrator.setPlaybackRate(2);assert.equal(f.pending.length,1);assert.equal(f.pending[0].signal.aborted,false);
  f.finishFetch(0,2);await tick();assert.deepEqual(f.playbackRates,[2]);assert.equal(f.audio().preservesPitch,true);
  f.audio().currentTime=3.4;const eventCount=f.events.length;
  f.narrator.setPlaybackRate(.75);assert.equal(f.audio().playbackRate,.75);assert.equal(f.audio().currentTime,3.4);
  assert.equal(f.events.length,eventCount,'speed adjustment does not stop or restart speech');assert.equal(f.pending.length,1);
  f.narrator.pause();f.narrator.setPlaybackRate(1.25);assert.equal(f.audio().paused,true);
  f.narrator.resume();await tick();assert.equal(f.audio().currentTime,3.4);assert.equal(f.playbackRates.at(-1),1.25);
  f.audio().onended();await tick();f.finishFetch(1,2);await tick();
  assert.equal(f.playbackRates.at(-1),1.25,'the next audio chunk retains the selected rate');
  f.narrator.setVoice('doubao-xionger');f.narrator.enqueue(cred,message('next-voice'));
  f.finishFetch(2);await tick();assert.equal(f.playbackRates.at(-1),1.25,'voice changes retain speed');
  f.narrator.stop();f.narrator.enqueue(cred,message('replay'));f.finishFetch(3);await tick();
  assert.equal(f.playbackRates.at(-1),1.25,'stop and replay retain speed');f.narrator.dispose();
 }
 {
  const f=fixture(),progress=[];let completed=0;
  f.narrator.setPlaybackRate(2);
  f.narrator.enqueue(cred,{...message('speed-sync'),board_id:'b',step_id:'s',board_units:[{start:0,end:2},{start:3,end:5}],onProgress:cue=>progress.push(cue),onComplete:()=>completed++});
  f.finishSync(0,2,{first_unit:0,last_unit:0,start:.5,end:1.5});await tick();
  assert.equal(f.audio().playbackRate,2);f.audio().currentTime=.7;f.frame();assert.equal(progress.at(-1).last_unit,0);
  f.narrator.setPlaybackRate(.5);f.frame();assert.equal(progress.at(-1).last_unit,0,'cues stay on media time after a speed change');
  assert.equal(f.audio().currentTime,.7);f.finishSync(1,2,{first_unit:1,last_unit:1,start:.2,end:1});await tick();
  assert.equal(progress.at(-1).last_unit,0,'prefetch still cannot reveal the next sentence');
  f.audio().onended();await tick();assert.equal(f.audio().playbackRate,.5);
  f.audio().currentTime=.3;f.frame();assert.equal(progress.at(-1).last_unit,1);assert.equal(completed,0);
  f.audio().onended();await tick();assert.equal(completed,1);f.narrator.dispose();
 }
 {const f=fixture(),progress=[],states=[];let completed=0;f.narrator.enqueue(cred,{...message('sync'),board_id:'board-1',step_id:'step-1',board_units:[{start:0,end:3},{start:4,end:7}],onProgress:cue=>progress.push(cue),onSyncState:state=>states.push(state),onComplete:()=>completed++});assert.equal(f.pending[0].body.synchronized,true);assert.equal(f.pending[0].body.units.length,2);f.finishSync(0,2,{first_unit:0,last_unit:0,start:.5,end:1.5});await tick();assert.equal(f.pending.length,2,'prefetch next clip during playback');assert.equal(progress.at(-1),null,'do not reveal in opening silence');f.audio().currentTime=.7;f.frame();assert.equal(progress.at(-1).last_unit,0);f.finishSync(1,2,{first_unit:1,last_unit:1,start:.2,end:1});await tick();assert.equal(progress.at(-1).last_unit,0,'prefetch cannot reveal the next board');f.narrator.pause();assert.equal(states.at(-1),'paused');const count=progress.length;f.audio().currentTime=1.6;f.frame();assert.equal(progress.length,count,'pause freezes cue updates');f.audio().currentTime=.8;f.narrator.resume();await tick();assert.equal(states.at(-1),'playing');f.audio().onended();await tick();assert.equal(progress.at(-1),null);f.audio().currentTime=.3;f.frame();assert.equal(progress.at(-1).last_unit,1);assert.equal(completed,0);f.audio().onended();await tick();assert.equal(completed,1);assert.equal(states.at(-1),'finished');f.narrator.dispose();}
 {const f=fixture(),progress=[];let completed=0;f.narrator.enqueue(cred,{...message('sync-cancel'),board_id:'b',step_id:'s',board_units:[{start:0,end:2}],onProgress:cue=>progress.push(cue),onComplete:()=>completed++});f.finishSync(0,2,{first_unit:0,last_unit:0,start:0,end:2});await tick();assert.equal(f.pending.length,2);f.narrator.stop();assert.equal(f.pending[1].signal.aborted,true);f.finishSync(1,2,{first_unit:0,last_unit:0,start:0,end:2});await tick();f.frame();assert.equal(progress.at(-1),null);assert.equal(completed,0);assert.equal(f.plays.length,1);f.narrator.dispose();}
 {const f=fixture(),states=[],progress=[];f.narrator.enqueue(cred,{...message('sync-unavailable'),board_id:'b',step_id:'s',board_units:[{start:0,end:2}],onSyncState:state=>states.push(state),onProgress:cue=>progress.push(cue)});f.finishSync(0,1,null,false);await tick();assert.equal(states.at(-1),'unavailable');assert.ok(progress.every(cue=>cue===null));f.narrator.pause();f.narrator.resume();await tick();assert.equal(states.at(-1),'unavailable');f.narrator.dispose();}
 {const f=fixture();f.narrator.setVoice('doubao-silang');f.narrator.enqueue(cred,message('old-voice'));assert.equal(f.pending[0].body.voice_id,'doubao-silang');f.narrator.setVoice('doubao-xionger');assert.equal(f.pending[0].signal.aborted,true);f.narrator.enqueue(cred,{...message('new-voice'),board_id:'board-1',step_id:'step-1',detour_id:'branch'});assert.equal(f.pending[1].body.voice_id,'doubao-xionger');f.finishFetch(1);await tick();f.finishFetch(0);await tick();assert.equal(f.plays.length,1);f.narrator.dispose();}
 {const f=fixture();f.narrator.enqueue(cred,message('a'));f.narrator.enqueue(cred,message('b'));assert.equal(f.pending.length,1);f.finishFetch(0,2);await tick();assert.equal(f.plays.length,1);f.audio().onended();await tick();assert.equal(f.pending.length,2);assert.equal(f.pending[1].body.chunk,1);f.finishFetch(1,2);await tick();f.audio().onended();await tick();assert.equal(f.pending[2].body.message_id,'b');assert.equal(f.pending[2].body.chunk,0);f.finishFetch(2);await tick();f.audio().onended();await tick();assert.equal(f.errors.length,0);assert.equal(f.events.at(-1).status,'idle');f.narrator.dispose();}
 {const f=fixture();f.narrator.enqueue(cred,message('old'));f.narrator.stop();assert.equal(f.pending[0].signal.aborted,true);f.narrator.enqueue({session_id:'session-b',token:'other'},message('new'));f.finishFetch(1);await tick();assert.equal(f.plays.length,1);const current=f.audio().src;f.finishFetch(0);await tick();assert.equal(f.plays.length,1);assert.equal(f.audio().src,current);assert.ok(!f.revoked.includes(current));assert.equal(f.events.filter(e=>e.status==='speaking').at(-1).id,'new');f.narrator.dispose();}
 {const f=fixture();f.narrator.enqueue(cred,message('old'));f.finishFetch(0,3);await tick();f.narrator.stop();f.narrator.enqueue(cred,message('new'));f.finishFetch(1);await tick();assert.equal(f.pending.length,2);assert.equal(f.plays.length,2);assert.equal(typeof f.audio().onended,'function');assert.equal(f.events.filter(e=>e.status==='speaking').at(-1).id,'new');f.narrator.dispose();assert.equal(f.mouth.current,0);}
 {const f=fixture();f.narrator.enqueue(cred,message('failed'));f.finishFetch(0,1,false);await tick();assert.equal(f.errors.length,1);assert.equal(f.plays.length,0);f.narrator.enqueue(cred,message('retry'));f.finishFetch(1);await tick();assert.equal(f.plays.length,1);f.narrator.dispose();}
 {const f=fixture();let completed=0;f.narrator.enqueue(cred,{...message('board-step'),board_id:'board-1',step_id:'step-1',onComplete:()=>completed++});assert.ok(f.pending[0].url.endsWith('/boards/board-1/speech'));assert.equal(f.pending[0].body.step_id,'step-1');assert.equal(f.pending[0].body.message_id,undefined);f.finishFetch(0,2);await tick();assert.equal(completed,0);f.audio().onended();await tick();f.finishFetch(1,2);await tick();assert.equal(completed,0);f.audio().onended();await tick();assert.equal(completed,1);f.narrator.dispose();}
 {const f=fixture();let completed=0;f.narrator.enqueue(cred,{...message('board-stop'),board_id:'board-1',step_id:'step-1',onComplete:()=>completed++});f.finishFetch(0);await tick();f.narrator.stop();await tick();assert.equal(completed,0);f.narrator.dispose();}
 {const f=fixture();f.narrator.enqueue(cred,{...message('detour-return'),board_id:'board-1',step_id:'branch-1',detour_id:'detour-1',detour_part:'return'});assert.ok(f.pending[0].url.endsWith('/boards/board-1/detours/detour-1/speech'));assert.equal(f.pending[0].body.part,'return');assert.equal(f.pending[0].body.step_id,'branch-1');f.finishFetch(0);await tick();assert.equal(f.plays.length,1);f.narrator.dispose();}
 console.log('Digital narration verified: live 0.5–2x speed, retained speed across pause/chunks/voices/replay, media-time synchronization, ordered chunks, cancellation and stale session isolation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
