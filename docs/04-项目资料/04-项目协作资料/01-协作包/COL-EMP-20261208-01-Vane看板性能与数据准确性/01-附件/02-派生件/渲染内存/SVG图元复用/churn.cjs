'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE);
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
async function run(engine,mode,source) {
  const fixture=await serve([],900,path.join(source,mode));let browser;
  try {
    const rows=Array.from({length:12},(_,i)=>({id:(200+i).toString(36),route_id:200+i,time:new Date().toISOString(),agent:['codex','claude','opencode'][i%3],provider:['brook','lake','river'][i%3],phase:'responding',attempt:1,model:'fixture/model'}));
    fixture.fake.keepTrace(false);fixture.fake.setLedger(rows.slice(0,3).map((r,i)=>({...r,route_id:1000+i,t:r.time,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});
    browser=await engine.launch();const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});
    const errors=[];page.on('pageerror', e=>errors.push(e.message));await page.goto(fixture.url);
    await page.waitForFunction(()=>wireEdges.length===6 && wireEdges.every(e=>e.presence===1));
    await page.evaluate(()=>{
      const layers=[document.querySelector('#wires'),document.querySelector('#current-overlay')];
      const seen=new WeakSet(), sums={created:0,detached:0,reattached:0};let previous=new Set();
      const all=()=>layers.flatMap(l=>[...l.querySelectorAll('*')]);
      for(const n of all())seen.add(n);
      const observe=records=>{for(const r of records){for(const [type,nodes] of [['out',r.removedNodes],['in',r.addedNodes]])for(const n of nodes){if(n.nodeType!==1)continue;
        for(const el of [n,...n.querySelectorAll('*')]){if(type==='out')sums.detached++;else if(!seen.has(el)){seen.add(el);sums.created++;}else sums.reattached++;}
      }}};
      if(layers.some(l=>!l)) throw Error('missing SVG roots');
      const observer=new MutationObserver(observe);layers.forEach(l=>observer.observe(l,{childList:true,subtree:true}));
      window.consume=()=>{observe(observer.takeRecords());const current=new Set(all()), kept=[...current].filter(n=>previous.has(n)).length;
        const markers=[...layers[1].querySelectorAll('[data-flow]')],lights=[...layers[0].querySelectorAll('[data-flow]')];
        const survived=markers.filter(m=>previous.has(m)).length;
        const result={...sums,survivedMarkers:survived,present:current.size,retained:kept,added:current.size-kept,removed:previous.size-kept,
          front:markers.map(n=>[n.dataset.request,n.dataset.direction,n.querySelectorAll('.current-cluster').length]),
          paired:markers.every(m=>lights.some(l=>l.dataset.flow===m.dataset.flow)),clock:orbitClock.angle};previous=current;
        for(const key of Object.keys(sums))sums[key]=0;return result;};
    });
    async function step(label,n){await page.waitForFunction(count=>paintedFlows.length===count && document.querySelectorAll('.current-marker').length===count && Number(document.querySelector('#live-metric-value').textContent)===count,n);await delay(300);
      const data=await page.evaluate(()=>consume());assert.equal(data.front.length,n);assert.ok(data.paired);console.log(JSON.stringify({engine:engine.name(),mode,label,...data}));}
    await step('idle',0);
    for(let i=0;i<12;i++){fixture.fake.publish([rows[i]]);await step('add-'+(i+1),i+1);}
    for(let i=0;i<12;i++){fixture.fake.publish([{...rows[i],phase:'done',status:200}]);await step('end-'+(i+1),11-i);}
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();fixture.stop()}
}
(async()=>{const root=path.resolve(process.argv[2]);for(const engine of [chromium,webkit])for(const mode of ['baseline','candidate'])await run(engine,mode,root);})().catch(e=>{console.error(e);process.exitCode=1});
