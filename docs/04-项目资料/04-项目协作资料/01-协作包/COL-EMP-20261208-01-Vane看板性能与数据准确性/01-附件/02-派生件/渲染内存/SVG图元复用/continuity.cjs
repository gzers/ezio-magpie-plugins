'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE);
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
async function trial(engine,source){
 const fx=await serve([],900,source);let browser;
 try{
  fx.fake.keepTrace(false);
  const rows=['codex','claude','opencode'].map((agent,i)=>({id:(200+i).toString(36),route_id:200+i,time:new Date().toISOString(),agent,provider:['brook','lake','river'][i],phase:'responding',attempt:1,model:'fixture/model'}));
  fx.fake.setLedger(rows.map((r,i)=>({...r,route_id:1000+i,t:r.time,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});
  browser=await engine.launch();const page=await browser.newPage({viewport:{width:1100,height:760},deviceScaleFactor:2});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(fx.url);await page.waitForFunction(()=>wireEdges.length===6 && wireEdges.every(e=>e.presence===1));
  const publish=async(events,n)=>{fx.fake.publish(events);await page.waitForFunction(n=>paintedFlows.length===n && document.querySelectorAll('.current-marker').length===n,n)};
  await publish(rows,3);await page.waitForFunction(()=>paintedFlows.every(r=>r.marker.querySelector('.current-cluster')));
  await page.evaluate(()=>{window.remembered=Object.fromEntries(paintedFlows.map(r=>[r.id,{marker:r.marker,light:r.lightLayer,cluster:r.marker.firstElementChild}]))});
  await publish([{...rows[1],phase:'done',status:200}],2);
  await page.waitForFunction(()=>paintedFlows.every(r=>r.marker===remembered[r.id].marker && r.lightLayer===remembered[r.id].light && r.marker.firstElementChild===remembered[r.id].cluster && Math.abs(Number(r.lightLayer.getAttribute('opacity'))-r.emphasis/Math.sqrt(2))<1e-9));
  await page.setViewportSize({width:390,height:844});await page.waitForFunction(()=>paintedFlows.every(r=>r.compact && r.marker===remembered[r.id].marker && r.lightLayer!==remembered[r.id].light && r.lightLayer.dataset.compact==='true'));
  const change={...rows[0],attempt:2,phase:'attempt'};await publish([change],2);
  await page.waitForFunction(id=>{const r=paintedFlows.find(r=>r.id===id);return r?.marker.dataset.direction==='send' && r.marker.querySelector('.packet-head') && !remembered[id].marker.isConnected;},rows[0].id);
  await publish([{...change,phase:'responding'}],2);await page.waitForFunction(id=>{const r=paintedFlows.find(r=>r.id===id);return r?.marker.dataset.direction==='return' && r.marker.querySelector('.current-cluster') && !r.marker.querySelector('.packet-head');},rows[0].id);
  await publish([rows[0],rows[2]].map(r=>({...r,phase:'done',status:200})),0);
  assert.equal(await page.locator('#current-overlay [data-flow],#wires [data-flow]').count(),0);assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:engine.name(),passed:['survivor identity','opacity','compact light replacement','dispatch','return','cleanup']}));
 }finally{await browser?.close();fx.stop()}
}
(async()=>{for(const engine of [chromium,webkit]) await trial(engine,path.resolve(process.argv[2]));})().catch(e=>{console.error(e);process.exitCode=1});
