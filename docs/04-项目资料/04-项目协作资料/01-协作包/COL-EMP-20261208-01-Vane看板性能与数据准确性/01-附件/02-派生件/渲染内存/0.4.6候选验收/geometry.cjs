'use strict';
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE);
const serve = require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const { setTimeout: delay } = require('node:timers/promises');

// Measure both poses synchronously so neither DOM events nor another frame intervenes.
function measure() {
  const plot = document.querySelector('#plot').getBoundingClientRect();
  const rect = el => { const r = el.getBoundingClientRect(); return [r.left,r.top,r.width,r.height]; };
  const rows = [];
  for (const t of [2, 7]) {
    const now = performance.now() + 20000;
    for (const edge of wireEdges) paintPort(edge, t, now, true);
    for (const edge of wireEdges) {
      paintBranch(edge,t);
      const card = edge.card, slot = rect(card), symbol = rect(card.querySelector('.node-symbol'));
      const visuals = {};
      for (const selector of ['.node-symbol','.node-title','.node-value','.node-sub','.model-speed','.model-caption']) {
        const part = card.querySelector(selector);
        if (!part) continue;
        const [x,y,w,h] = rect(part);
        if (w && h) visuals[selector] = [x-slot[0]-edge.offset.x,y-slot[1]-edge.offset.y,w,h];
      }
      let rimError=null;
      if (edge.connected && edge.link === 1 && edge.wire.getTotalLength()) {
        const rim = edge.wire.getPointAtLength(edge.entry ? 0 : edge.wire.getTotalLength());
        rimError = Math.hypot(rim.x + plot.left + edge.centerOffset - symbol[0] - symbol[2]/2,
                              rim.y + plot.top - symbol[1] - symbol[3]/2);
      }
      const lamp = rect(edge.light);
      const lightError = Math.hypot(lamp[0]-symbol[0]-symbol[2]/2,lamp[1]-symbol[1]-symbol[3]/2);
      rows.push({id:card.dataset.node,t,slot,visuals,rimError,lightError,shift:[edge.offset.x,edge.offset.y]});
    }
  }
  return rows;
}
async function run(engine, mode) {
  const fixture = await serve(undefined,900,path.resolve(process.argv[2],mode));
  let browser;
  try {
    fixture.fake.keepTrace(false);
    const rows=['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));
    fixture.fake.setLedger(rows,{calls:3,errors:0,canceled:0,input:60,output:36});
    fixture.fake.loadModels();
    browser = await engine.launch();
    const page = await browser.newPage({viewport:{width:800,height:1237},colorScheme:'dark',deviceScaleFactor:2});
    const errors=[];page.on('pageerror', e=>errors.push(e.message));
    await page.goto(fixture.url);
    await page.waitForFunction(()=>wireEdges.length===6 && document.querySelector('.model-caption .model-name'));
    for (const [width,height] of [[800,1237],[1100,760],[390,844]]) {
      await page.setViewportSize({width,height});await delay(800);
      const rows=await page.evaluate(measure);
      assert.equal(rows.length,12);
      const provider = page.locator('#providers .node-card').first();
      const id=await provider.getAttribute('data-node');
      await provider.click();await page.waitForFunction(id=>state.inspect==='node' && state.focus===id,id);await page.keyboard.press('Escape');await page.waitForFunction(()=>state.inspect==='overview');
      await provider.focus();await page.keyboard.press('Enter');await page.waitForFunction(id=>state.inspect==='node' && state.focus===id,id);await page.keyboard.press('Escape');await page.waitForFunction(()=>state.inspect==='overview');
      console.log(JSON.stringify({engine:engine.name(),mode,width,height,rows,interaction:true}));
    }
    assert.deepEqual(errors,[]);
  } finally {await browser?.close();fixture.stop();}
}
(async()=>{for(const engine of [chromium,webkit]) for(const mode of ['base','anchors']) await run(engine,mode);})().catch(e=>{console.error(e);process.exitCode=1});
