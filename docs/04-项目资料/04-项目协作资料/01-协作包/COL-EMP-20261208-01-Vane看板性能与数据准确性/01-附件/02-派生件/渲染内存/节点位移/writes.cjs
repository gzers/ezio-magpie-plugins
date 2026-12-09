'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const assert=require('node:assert/strict');
const path=require('node:path');
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const {setTimeout:delay}=require('node:timers/promises');
async function trial(mode) {
  const fixture=await serve([],900,path.resolve(process.argv[2],mode));
  let browser;
  try {
    const rows=['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));
    fixture.fake.setLedger(rows,{calls:3,errors:0,canceled:0,input:60,output:36});
    browser=await chromium.launch({channel:'msedge'});
    const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});
    await page.goto(fixture.url);await page.waitForFunction(()=>wireEdges.length===6 && wireEdges.every(e=>e.presence===1));await delay(500);
    const counts=await page.evaluate(async()=>{
      const byNode={},seen=new Map();let frames=0;
      for(const e of wireEdges){byNode[e.id]={};for(const part of e.card.querySelectorAll('.node-symbol,.node-title,.node-value,.node-sub,.model-speed,.model-caption,.node-motion'))seen.set(part,[e.id,part.classList[0]]);}
      function count(records){for(const r of records){const info=seen.get(r.target);if(info){const [id,kind]=info;byNode[id][kind]=(byNode[id][kind]||0)+1;}}}
      const observer=new MutationObserver(count);observer.observe(document.querySelector('#plot'),{attributes:true,attributeFilter:['style'],subtree:true});
      let handle;function tick(){frames++;handle=requestAnimationFrame(tick)}handle=requestAnimationFrame(tick);
      await new Promise(resolve=>setTimeout(resolve,3000));count(observer.takeRecords());observer.disconnect();cancelAnimationFrame(handle);
      return {byNode,frames};
    });
    assert.equal(Object.keys(counts.byNode).length,6);console.log(JSON.stringify({mode,...counts}));
  }finally{await browser?.close();fixture.stop()}
}
(async()=>{for(const mode of ['baseline','stationary','icons','group']) await trial(mode);})().catch(e=>{console.error(e);process.exitCode=1});
