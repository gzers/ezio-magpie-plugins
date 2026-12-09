'use strict';
// Synthetic fixture only. Compare logical locations, independent from memory-scored runs.
const path=require('node:path');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
async function run(){
 const fixture=await serve([],900,path.resolve(process.argv[2]));let browser;
 try{
  fixture.fake.keepTrace(false);
  const rows=Array.from({length:12},(_,i)=>({id:(200+i).toString(36),route_id:200+i,time:new Date().toISOString(),agent:['codex','claude','opencode'][i%3],provider:['brook','lake','river'][i%3],phase:'responding',attempt:1,model:'fixture/model'}));
  fixture.fake.setLedger(rows.slice(0,3).map((r,i)=>({...r,route_id:1000+i,t:r.time,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});
  browser=await chromium.launch({channel:'msedge'});const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});await page.goto(fixture.url);
  async function wait(n){await page.waitForFunction(n=>wireEdges.length===6 && paintedFlows.length===n && Number(document.querySelector('#live-metric-value').textContent)===n,n);}
  async function snapshot(){return page.evaluate(()=>{
   const all=[...document.querySelectorAll('*')],counts={};
   for(const el of all){const owner=el.closest('[id]');const path=(owner?'#'+owner.id:'(document)')+' '+el.localName+(el.classList[0]?'.'+el.classList[0]:'');counts[path]=(counts[path]||0)+1;}
   return {n:all.length,svg:document.querySelectorAll('#wires *,#current-overlay *').length,counts};
  });}
  await wait(0);await delay(3200);const before=await snapshot();
  for(let i=0;i<rows.length;i++){fixture.fake.publish([rows[i]]);await wait(i+1);await delay(350);}
  for(let i=0;i<rows.length;i++){fixture.fake.publish([{...rows[i],phase:'done',status:200}]);await wait(11-i);await delay(350);}
  await delay(3500);const after=await snapshot();const differences={};
  for(const key of new Set([...Object.keys(before.counts),...Object.keys(after.counts)])){
   const delta=(after.counts[key]||0)-(before.counts[key]||0);if(delta)differences[key]=delta;
  }
  assert.equal(Object.values(differences).reduce((sum,v)=>sum+v,0),after.n-before.n);console.log(JSON.stringify({before:before.n,after:after.n,svg:[before.svg,after.svg],differences},null,2));
 }finally{await browser?.close();fixture.stop();}
}
run().catch(e=>{console.error(e);process.exitCode=1});
