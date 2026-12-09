'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE);
const serve = require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const custom = require(path.resolve('plugins/page-vane/tests/soak-effects.cjs'))('fixture-filter');
const [baseline, candidate] = process.argv.slice(2);
const board = fs.readFileSync(path.join(baseline, 'page/board.js'), 'utf8');
const original = board.slice(board.indexOf('function trainCluster('),board.indexOf('function advanceFlow('));
assert.ok(original.includes("cluster.group.setAttribute('transform'"));
async function compare(engine) {
  const browser = await engine.launch();
  try {
    for (const theme of ['dark','light']) for (const effect of ['default','builtin-stars',custom.id]) {
      const fixture = await serve(undefined,900,candidate);
      let page;
      try {
        if (effect !== 'default') {
          const key=(await (await fetch(fixture.url)).text()).match(/name="vane-api" content="([^"]+)/)[1];
          const url=fixture.url+'api/config?scope=standalone'; const headers={'Content-Type':'application/json','X-Vane-Key':key};
          const {generation}=await (await fetch(url,{headers})).json();
          const response=await fetch(url,{method:'POST',headers,body:JSON.stringify({generation,appearance:{active:effect,versions:effect===custom.id?[custom]:[]}})});assert.ok(response.ok,await response.text());
        }
        page=await browser.newPage({viewport:{width:800,height:1237},colorScheme:theme,reducedMotion:'reduce'});
        const errors=[];page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/board.js*',async route=>{
          const response=await route.fetch();
          const reference=original.replaceAll('trainCluster(', 'referenceCluster(').replace('function paintTrain(', 'function referencePaint(');
          await route.fulfill({response,body:(await response.text())+'\n'+reference});
        });
        await page.goto(fixture.url);
        await page.waitForFunction(id=>document.querySelector('[data-look-list]')?.value===id && paintedFlows.some(r=>r.clusters && r.length>0),effect);
        const data=await page.evaluate(()=>{
          const active=paintedFlows.find(r=>r.clusters && r.length>0);
          const clone=()=>({...active,clock:{elapsed:0},clusters:[],marker:active.marker.cloneNode(false),lightLayer:active.lightLayer.cloneNode(false),headPoint:{},trailPoint:{}});
          const ref=clone(), next=clone();
          const attrs=el=>[el,...el.querySelectorAll('*')].map(n=>Object.fromEntries(n.getAttributeNames().sort().map(k=>[k,n.getAttribute(k)])));
          const seen=new Set();let cases=0,moved=new Set();
          for(const [rate,elapsed] of [[26,0],[104,100],[104,325],[104,600],[52,900],[52,1450],[26,1700],[26,2400],[null,2450]]){
            ref.clock.elapsed=next.clock.elapsed=elapsed;
            for(const at of [0,1,active.entry.length-.1,active.entry.length,active.entry.length+.1,active.length*.86,active.length]){
              referencePaint(ref,active.entry.length,at,active.length,rate);
              paintTrain(next,active.entry.length,at,active.length,rate);
              for(const key of ['marker','lightLayer']){
                if(JSON.stringify(attrs(ref[key]))!==JSON.stringify(attrs(next[key]))) throw Error('SVG mismatch '+[key,rate,elapsed,at]);
              }
              if(next.marker.firstElementChild.getAttribute('transform')!=='translate(0 0)') throw Error('lead offset');
              seen.add(next.marker.dataset.density);moved.add(next.marker.getAttribute('transform'));cases++;
            }
          }
          return {cases,tiers:[...seen].sort(),positions:moved.size,theme:document.documentElement.dataset.theme};
        });assert.equal(data.cases,63);assert.deepEqual(data.tiers,['0','1','2']);assert.ok(data.positions>=4);assert.equal(data.theme,theme);
        await page.locator('[data-record="2s"]').click();await page.locator('[data-replay=start]').click();await page.locator('.current-replay').first().waitFor({state:'attached'});await page.locator('[data-replay=next]').click();await page.locator('[data-replay=stop]').click();await page.waitForFunction(()=>!document.querySelector('.current-replay'));assert.deepEqual(errors,[]);
        console.log(JSON.stringify({engine:engine.name(),effect,...data,replay:true}));
      } finally {try {await page?.close()} finally{fixture.stop()}}
    }
  } finally {await browser.close()}
}
(async()=>{for(const engine of [chromium,webkit])await compare(engine)})().catch(e=>{console.error(e);process.exitCode=1});
