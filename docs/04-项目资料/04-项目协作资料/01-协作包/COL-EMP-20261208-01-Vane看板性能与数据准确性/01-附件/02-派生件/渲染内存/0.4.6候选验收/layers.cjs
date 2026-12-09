'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
async function sample(source,busy){
 const fixture=await serve(busy?Array.from({length:12},(_,i)=>['brook','lake','river'][i%3]):[],900,path.resolve(source));let browser;
 try {
  fixture.fake.keepTrace(false);const rows=['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));fixture.fake.setLedger(rows,{calls:3,errors:0,canceled:0,input:60,output:36});
  browser=await chromium.launch({channel:'msedge'});const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});
  await page.goto(fixture.url);await page.waitForFunction(n=>paintedFlows.length===n && wireEdges.length===6 && wireEdges.every(e=>e.traffic===1),busy?12:0);
  const c=await page.context().newCDPSession(page);let latest=[];
  c.on('LayerTree.layerTreeDidChange',e=>{if(e.layers)latest=e.layers;});await c.send('LayerTree.enable');await delay(1500);
  const result=[];
  for (const l of latest.filter(l=>l.drawsContent).sort((a,b)=>b.width*b.height-a.width*a.height)){
   const n=l.backendNodeId?(await c.send('DOM.describeNode',{backendNodeId:l.backendNodeId}).catch(()=>({}))).node:null;
   const attr=n?.attributes||[];const get=k=>{for(let i=0;i<attr.length;i+=2)if(attr[i]===k)return attr[i+1];return '';};
   const reasons=await c.send('LayerTree.compositingReasons',{layerId:l.layerId}).catch(()=>({compositingReasons:[]}));
   result.push({element:n?.localName||null,id:get('id'),cssClass:get('class'),width:l.width,height:l.height,reason:reasons.compositingReasons});
  }
  assert(result.length>0);console.log(JSON.stringify({source:path.basename(source),busy,pathData:await page.evaluate(()=>typeof document.querySelector('.meter-wire').setPathData),layers:result}));
 }finally{await browser?.close();fixture.stop();}
}
(async()=>{for(const dir of process.argv.slice(2))for(const busy of [false,true])await sample(dir,busy);})().catch(e=>{console.error(e);process.exitCode=1;});
