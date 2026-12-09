'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE);
const tests = path.resolve('plugins/page-vane/tests');
const serve = require(path.join(tests, 'serve-fixture.cjs'));
const makeEffect = require(path.join(tests, 'soak-effects.cjs'));
const sample = require(path.join(tests, 'soak-rss.cjs'));
const [source, output, arm] = process.argv.slice(2);
assert(['idle','settings','switch'].includes(arm));
const phases = [], checkpoints = [], dumps=[];const snapshot=require('./gallery-snapshot.cjs');
const nativeRSS = require(path.join(tests,'macos-rss.cjs'))();
async function readMemory(ids) {
  return nativeRSS.read(ids);
}

async function main() {
  const fixture = await serve([],900,source);
  let browser, stop;
  try {
    fixture.fake.keepTrace(false);
    const ledger = ['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),ms:1200,ttft_ms:180,status:200,in:20,out:12}));
    fixture.fake.setLedger(ledger,{calls:3,errors:0,canceled:0,input:60,output:36});
    const custom = ['static','managed','independent','filter'].map(kind => makeEffect('fixture-'+kind));
    const effects = ['default','builtin-reflection','builtin-wave','builtin-halo','builtin-stars',...custom.map(effect=>effect.id)];
    const html = await (await fetch(fixture.url)).text();
    const headers={'Content-Type':'application/json','X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(html)[1]};
    const api=fixture.url+'api/config?scope=standalone';
    async function select(active,versions=[]) {
      const {generation} = await (await fetch(api,{headers})).json();
      const saved=await fetch(api,{method:'POST',headers,body:JSON.stringify({generation,appearance:{active,versions}})});
      assert(saved.ok,await saved.text());
    }
    await select('default',custom);
    browser=await chromium.launch({channel:'msedge',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});
    const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark',reducedMotion:'no-preference'});
    const errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.goto(fixture.url);
    await page.waitForFunction(()=>wireEdges.length===6 && wireEdges.every(edge=>edge.traffic===1) && paintedFlows.length===0);
    const processes=await browser.newBrowserCDPSession();stop=await sample(output,{board:page,processes},fixture.bun.pid,readMemory);
    async function window(name) {
      const initial=await page.evaluate(()=>orbitClock.angle),start=Date.now(); await delay(300000);const end=Date.now();
      assert.notEqual(await page.evaluate(()=>orbitClock.angle),initial);phases.push({name,start,end});
    }
    const before=await page.locator('canvas').count();await window('before'); const ids=JSON.parse(fs.readFileSync(output,'utf8').trim().split('\n').at(-1));dumps.push(await snapshot(processes,ids,'before',page));
    const actionStart = Date.now();
    async function describe(cycle) {
      const stats = await page.evaluate(() => ({ theme:state.theme,look:document.querySelector('[data-look-list]').value,
        live:paintedFlows.length,branches:wireEdges.length,canvases:document.querySelectorAll('canvas').length,
        attached:document.querySelectorAll('*').length,previewCount:document.querySelectorAll('[data-look-grid] canvas,.look-play,.vane-look-sample img[src]').length,
        backdropImages:[...document.querySelectorAll('#vane-effect-backdrop img')].filter(img=>img.hasAttribute('src')).length }));
      assert.equal(stats.live,0);assert.equal(stats.branches,6);assert.equal(stats.canvases,before);assert.equal(stats.previewCount,0);
      checkpoints.push({cycle,ms:Date.now(),...stats});
    }
    for(let cycle=0;cycle<15;cycle++) {
      const id=effects[cycle%effects.length],theme=cycle%2?'light':'dark';
      if(arm==='switch') {
        await select(id);await page.emulateMedia({colorScheme:theme});await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
        await page.waitForFunction(({id,theme})=>document.querySelector('[data-look-list]').value===id && state.theme===theme,{id,theme});
      }
      if(arm!=='idle') {
        await page.getByRole('button',{name:'设置',exact:true}).click();
        if(arm==='switch') {
          await page.getByRole('tab',{name:'外观方案',exact:true}).click();
          const card=page.locator(`[data-look-id="${id}"]`);await card.hover();await card.click();
        }
        await page.getByRole('button',{name:'返回看板',exact:true}).click();
        await page.waitForFunction(()=>!document.querySelector('#vane-options[open], [data-look-grid] canvas,.look-play,.vane-look-sample img[src]'));
      }
      await describe(cycle);
      const deadline=actionStart+(cycle+1)*4000;assert(Date.now()<deadline,'An interaction exceeded its reserved interval');await delay(Math.max(0,deadline-Date.now()));
    }
    if(arm==='switch') {
      await select('default');await page.emulateMedia({colorScheme:'dark'});await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    }
    await page.waitForFunction(()=>document.querySelector('[data-look-list]').value==='default' && state.theme==='dark');
    await describe('restored');assert(Date.now()-actionStart<64000);await delay(Math.max(0,actionStart+64000-Date.now()));dumps.push(await snapshot(processes,ids,'restored',page));await window('after');dumps.push(await snapshot(processes,ids,'after',page));
    assert.deepEqual(errors,[]);await stop();stop=null;
    const data=fs.readFileSync(output,'utf8').trim().split('\n').map(JSON.parse);
    for(const phase of phases) {
      const rows=data.filter(r=>r.time>=phase.start && r.time<phase.end),times=[phase.start,...rows.map(r=>r.time),phase.end];
      const values=rows.map(r=>r.memory[r.renderer]).sort((a,b)=>a-b);phase.n=values.length;phase.maxGapMs=Math.max(...times.slice(1).map((t,i)=>t-times[i]));assert(phase.n>=270 && phase.maxGapMs<5000);phase.p95MiB=values[Math.ceil(values.length*.95)-1];
    }
    console.log(JSON.stringify({completed:true,arm,dumps,cycles:15,actionStart,checkpoints,beforeCanvases:before,afterCanvases:await page.locator('canvas').count(),renderer:data[0].renderer,phases}));
  } finally {try{if(stop)await stop();}finally{await browser?.close();fixture.stop();}}
}
main().finally(()=>nativeRSS.close()).catch(error=>{console.error(error);process.exitCode=1});
