'use strict';
const path = require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const assert=require('node:assert/strict');
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
async function run(mode, source) {
 const fixture=await serve([],900,path.resolve(source));let browser;
 try {
  fixture.fake.keepTrace(false);const rows=Array.from({length:12},(_,i)=>({id:(200+i).toString(36),route_id:200+i,time:new Date().toISOString(),agent:['codex','claude','opencode'][i%3],provider:['brook','lake','river'][i%3],phase:'responding',attempt:1,model:'fixture/model'}));
  fixture.fake.setLedger(rows.slice(0,3).map((r,i)=>({...r,route_id:1000+i,t:r.time,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});
  browser=await chromium.launch({channel:'msedge'});const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(fixture.url);
  const wait=n=>page.waitForFunction(n=>wireEdges.length===6 && paintedFlows.length===n && Number(document.querySelector('#live-metric-value').textContent)===n,n);await wait(0);await delay(2500);
  await page.evaluate(()=>{
   let frame=0;function tally(){frame++;requestAnimationFrame(tally)}requestAnimationFrame(tally);
   const calls=[],html=[];const prev=new WeakMap();let origin=performance.now();
   const scoped=[];const changes=new MutationObserver(()=>{});changes.observe(document.documentElement,{attributes:true,subtree:true,childList:true,characterData:true});
   const stack=[];
   function countPending(){const records=changes.takeRecords();const t=stack[stack.length-1];if(!t)return;
     for(const r of records){if(r.type==='attributes'){t.attributes++;continue;}if(r.type==='characterData'){t.text++;continue;}
       for(const [nodes,label] of [[r.addedNodes,'attached'],[r.removedNodes,'detached']]){
         for(const node of nodes){if(node.nodeType===1)t[label]+=1+node.querySelectorAll('*').length;else t.text++;}
       }
     }
   }
   for(const name of ['scheduleRender','render','renderTraces','renderLedgerView','renderMap','renderNodeBank','renderModelReadings','drawWires','renderRequestRows']){
     const original=window[name];if(typeof original!=='function')throw Error(name);
     window[name]=function(...args){countPending();const row={name,frame,at:performance.now()-origin,attributes:0,attached:0,detached:0,text:0};stack.push(row);try{return original.apply(this,args)}finally{countPending();stack.pop();scoped.push(row)}};
   }
   window.probeData=()=>({scoped,elapsed:performance.now()-origin,ids:[...document.querySelectorAll('#requests [data-record]')].map(n=>n.dataset.record),svg:document.querySelectorAll('#wires *,#current-overlay *').length});
  });
  const start=Date.now();const at=sec=>delay(Math.max(0,start+sec*1000-Date.now()));
  for(let i=0;i<12;i++){await at(3+i);fixture.fake.publish([rows[i]]);await wait(i+1);}
  await at(22);const shots=[];
  if(mode==='batch'){fixture.fake.publish(rows.map(r=>({...r,phase:'done',status:200})));await wait(0);}
  else for(let i=0;i<12;i++){await at(22+i);fixture.fake.publish([{...rows[i],phase:'done',status:200}]);await wait(11-i);shots.push(await page.evaluate(()=>[activityRows.size,paintedFlows.length,...Array.from(document.querySelectorAll('.current-marker'),n=>n.dataset.request)]));assert.deepEqual(shots.at(-1).slice(2).sort(),rows.slice(i+1).map(r=>r.id).sort());}
  await at(mode==='batch'?37:48);const data=await page.evaluate(()=>probeData());assert.equal(data.svg,93);assert.deepEqual(errors,[]);console.log(JSON.stringify({mode,shots,...data}));
 }finally{await browser?.close();fixture.stop();}
}
(async()=>{for(const mode of ['serial'])await run(mode,process.argv[2]);})().catch(e=>{console.error(e);process.exitCode=1});
