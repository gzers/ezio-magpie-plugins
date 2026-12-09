'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const serve = require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));

// This is a JS allocation profile. Native DOM, compositor and GPU allocations have separate owners.
async function measure(source, busy) {
  const fixture = await serve(busy ? Array.from({length:12}, (_,i) => ['brook','lake','river'][i%3]) : [], 900, source);
  let browser;
  try {
    fixture.fake.keepTrace(false);
    const rows = ['codex','claude','opencode'].map((agent,i) => ({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));
    fixture.fake.setLedger(rows,{calls:3,errors:0,canceled:0,input:60,output:36});
    const effect = process.env.VANE_PROFILE_EFFECT || 'default';
    let active = effect;
    if (effect !== 'default') {
      const html = await (await fetch(fixture.url)).text();
      const headers = {'X-Vane-Key': /name="vane-api" content="([^"]+)"/.exec(html)[1], 'Content-Type':'application/json'};
      const api = fixture.url+'api/config?scope=standalone';
      const {generation} = await (await fetch(api,{headers})).json();
      const imported = effect.startsWith('fixture-') ? require(path.resolve('plugins/page-vane/tests/soak-effects.cjs'))(effect) : null;
      active = imported?.id || effect;
      const response = await fetch(api,{method:'POST',headers,body:JSON.stringify({generation,appearance:{active,versions:imported?[imported]:[]}})});
      assert(response.ok,await response.text());
    }
    browser = await chromium.launch({channel:'msedge'});
    const page = await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});
    await page.goto(fixture.url);
    await page.waitForFunction(count => archiveState==='ready' && paintedFlows.length===count && wireEdges.every(e=>e.traffic===1),busy?12:0);
    await page.waitForFunction(id=>document.querySelector('[data-look-list]').value===id,active);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.startSampling',{samplingInterval:8192,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
    const frames = await page.evaluate(() => new Promise(resolve=>{let start,frames=0;function frame(t){start??=t;frames++;if(t-start<5000)requestAnimationFrame(frame);else resolve(frames);}requestAnimationFrame(frame);}));
    const {profile} = await cdp.send('HeapProfiler.stopSampling');
    const sites = new Map();
    function walk(node, owner) {
      const frame=node.callFrame;
      if(frame.url.startsWith(fixture.url)) owner=`${frame.url.slice(fixture.url.length).split('?')[0]}:${frame.lineNumber+1} ${frame.functionName}`;
      if(owner && node.selfSize) sites.set(owner, (sites.get(owner)||0)+node.selfSize);
      for(const child of node.children||[]) walk(child,owner);
    }
    walk(profile.head,null);
    assert(frames>20 && sites.size>0);
    console.log(JSON.stringify({source:path.basename(source),effect,busy,frames,sampledAppBytes:[...sites.values()].reduce((a,b)=>a+b,0),sites:Object.fromEntries([...sites].sort((a,b)=>b[1]-a[1]).slice(0,20))}));
  } finally {await browser?.close(); fixture.stop();}
}
(async()=>{for(const source of process.argv.slice(2))for(const busy of [false,true])await measure(path.resolve(source),busy);})().catch(e=>{console.error(e);process.exitCode=1;});
