'use strict';
const path=require('node:path');const assert=require('node:assert/strict');const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE);const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
async function run(engine,source){
 const fx=await serve([],900,path.resolve(source));let browser;try{
 fx.fake.keepTrace(false);const t=new Date().toISOString();const rows=['codex','claude','opencode'].map((agent,i)=>({id:(200+i).toString(36),route_id:200+i,time:t,agent,provider:['brook','lake','river'][i],model:'fixture/model',attempt:1,phase:'responding'}));
 fx.fake.setLedger(rows.map((r,i)=>({...r,route_id:1000+i,t,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});browser=await engine.launch();const page=await browser.newPage({viewport:{width:800,height:1237}});await page.goto(fx.url);await page.waitForFunction(()=>archiveState==='ready'&&wireEdges.length===6);
 const stateOf=()=>page.evaluate(()=>({metrics:document.querySelector('#archive-metrics').innerHTML,paths:document.querySelector('#mobile-map').innerHTML,pause:document.querySelector('#motion').innerHTML,hidden:document.querySelector('#mobile-map').hidden}));
 const original=await stateOf();await page.locator('#motion').click();const stopped=await stateOf();assert.notEqual(original.pause,stopped.pause);await page.locator('#motion').click();assert.equal((await stateOf()).pause,original.pause);
 await page.locator('#archive-metrics button').first().click();assert.ok(await page.locator('#metric-detail').evaluate(e=>e.matches(':popover-open')));await page.keyboard.press('Escape');
 fx.fake.publish(rows);await page.waitForFunction(()=>paintedFlows.length===3&&document.querySelector('#mobile-map .active-row'));const active=await stateOf();assert.notEqual(original.paths,active.paths);
 await page.locator('[data-ledger=paths]').click();assert.equal((await stateOf()).hidden,false);await page.locator('#mobile-map .mob-node').first().click();await page.waitForFunction(()=>state.inspect==='node');await page.keyboard.press('Escape');
 fx.fake.publish(rows.map(r=>({...r,phase:'done',status:200})));await page.waitForFunction(()=>paintedFlows.length===0 && !document.querySelector('#mobile-map .active-row'));assert.equal((await stateOf()).paths,original.paths);
 fx.fake.setLedger(rows.slice(0,1).map(r=>({...r,route_id:1000,t,status:500,in:1,out:1,ms:2500})),{calls:1,errors:1,canceled:0,input:1,output:1});await page.evaluate(()=>refreshArchive());await page.waitForFunction(()=>document.querySelector('#archive-metrics .metric-value').textContent.trim()==='1');assert.notEqual((await stateOf()).metrics,original.metrics);console.log(JSON.stringify({engine:engine.name(),pause:true,popover:true,pathFocus:true,activity:true,ledgerChange:true}));
 }finally{await browser?.close();fx.stop()}}
(async()=>{for(const e of [chromium,webkit])await run(e,process.argv[2])})().catch(e=>{console.error(e);process.exitCode=1});
