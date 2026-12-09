'use strict';
// Separate, short diagnostic. Counts mutations; does not measure their bytes or time.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const assert=require('node:assert/strict');
const path=require('node:path');
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const {setTimeout:delay}=require('node:timers/promises');
async function run(){
  const fixture=await serve([],900,path.resolve(process.argv[2]));let browser;
  try {
    const req=Array.from({length:12},(_,i)=>({id:(200+i).toString(36),route_id:200+i,time:new Date().toISOString(),agent:['codex','claude','opencode'][i%3],provider:['brook','lake','river'][i%3],phase:'responding',attempt:1,model:'fixture/model'}));fixture.fake.keepTrace(false);
    fixture.fake.setLedger(req.slice(0,3).map((r,i)=>({...r,route_id:1000+i,t:r.time,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});
    browser=await chromium.launch({channel:'msedge'});const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});await page.goto(fixture.url);
    for(const [label,count] of [['idle',0],['busy',12],['recovery',0]]){
      if(label==='busy')fixture.fake.publish(req);
      if(label==='recovery')fixture.fake.publish(req.map(r=>({...r,phase:'done',status:200})));
      await page.waitForFunction(n=>document.querySelectorAll('.node-card').length===6 && Number(document.querySelector('#live-metric-value')?.textContent)===n && document.querySelectorAll('.current-marker').length===n,count);await delay(4500);
      const data=await page.evaluate(async()=>{
        const byKind=new Map(), duplicate=new Map(), after=new WeakMap();let listChanges=0,frames=0;const started=performance.now();let frame;
        function tick(){frames++;frame=requestAnimationFrame(tick)}frame=requestAnimationFrame(tick);
        const collect=records=>{for(const r of Array.from(records).reverse()){if(r.type==='childList'){listChanges++;continue;}const t=r.target;
          const cl=t.getAttribute('class')?.trim().split(/\s+/)[0];const key=`${t.tagName.toLowerCase()}${cl?'.'+cl:''} [${r.attributeName}]`;byKind.set(key,(byKind.get(key)||0)+1);
          if(!after.has(t))after.set(t,new Map());const attributes=after.get(t);const value=attributes.has(r.attributeName)? attributes.get(r.attributeName):t.getAttribute(r.attributeName);if(value===r.oldValue)duplicate.set(key,(duplicate.get(key)||0)+1);attributes.set(r.attributeName,r.oldValue);
        }for(const r of records)after.delete(r.target);};
        const observer=new MutationObserver(collect);observer.observe(document.querySelector('.shell'),{attributes:true,attributeOldValue:true,childList:true,subtree:true});
        await new Promise(resolve=>setTimeout(resolve,3000));collect(observer.takeRecords());observer.disconnect();cancelAnimationFrame(frame);
        return {seconds:(performance.now()-started)/1000,frames,listChanges,repeatedIdentical:Object.fromEntries(duplicate),byKind:Object.fromEntries([...byKind].sort((a,b)=>b[1]-a[1]))};
      });assert.ok(data.frames>=5);console.log(JSON.stringify({label,...data}));
    }
  }finally{await browser?.close();fixture.stop()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
