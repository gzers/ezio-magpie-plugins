'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const tests = path.resolve('plugins/page-vane/tests');
const serve = require(path.join(tests, 'serve-fixture.cjs'));
const makeCustom = require(path.join(tests, 'soak-effects.cjs'));
const [source, output, anchorMs] = process.argv.slice(2);
const custom = ['fixture-static','fixture-managed','fixture-independent','fixture-filter'].map(makeCustom);
const effects = ['default','builtin-reflection','builtin-wave','builtin-halo','builtin-stars', ...custom.map(v=>v.id)];

async function sample(scope, theme) {
  const fx = await serve([], 900, path.resolve(source));
  let browser;
  try {
    const book = ['codex','claude','opencode'].map((agent,i)=>({route_id:1000+i,agent,provider:['brook','lake','river'][i],t:new Date(Number(anchorMs)-i*1000).toISOString(),model:'fixture/model',status:200,ms:1200,ttft_ms:200,in:20,out:5}));
    fx.fake.keepTrace(false); fx.fake.setLedger(book,{calls:3,errors:0,canceled:0,input:60,output:15});
    const html=await (await fetch(fx.url)).text();
    const headers={'X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(html)[1],'Content-Type':'application/json'};
    const api=`${fx.url}api/config?scope=${scope}`;
    browser=await chromium.launch({channel:'msedge',args:scope==='embedded'?['--force-device-scale-factor=2']:[]});
    const page=await browser.newPage({colorScheme:theme,reducedMotion:'reduce',deviceScaleFactor:2,viewport:scope==='embedded'?{width:1100,height:760}:{width:800,height:1237}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{let seed=44;Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};});
    let board=page.mainFrame();
    if(scope==='embedded'){
      const host=fx.url+'test-host';
      await page.route(host,r=>r.fulfill({contentType:'text/html',body:`<style>*{margin:0;border:0}iframe{width:100vw;height:100vh;display:block}</style><iframe src="${fx.url}?presentation=embedded" sandbox="allow-scripts"></iframe>`}));
      await page.goto(host);board=await (await page.locator('iframe').elementHandle()).contentFrame();
    } else await page.goto(fx.url);
    for(const [i,active] of effects.entries()) {
      const {generation}=await (await fetch(api,{headers})).json();
      const saved=await fetch(api,{method:'POST',headers,body:JSON.stringify({generation,appearance:{active,versions:i===0?custom:[]}})});
      assert(saved.ok,await saved.text());
      assert.equal((await (await fetch(api,{headers})).json()).appearance.active,active);
      await board.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await board.waitForFunction(({active,theme})=>document.querySelector('[data-look-list]')?.value===active && state.theme===theme && archiveState==='ready' && wireEdges.length===6,{active,theme});
      await board.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.querySelectorAll('img[src]:not([hidden])')].filter(i=>i.getClientRects().length && i.getAttribute('src')).map(i=>i.decode()));});
      await delay(800);
      const rendered=await board.evaluate(()=>{
        const r=document.querySelector('#vane-effect-backdrop').getBoundingClientRect();
        return {scope:document.documentElement.dataset.presentation,theme:state.theme,base:document.documentElement.dataset.base,area:[r.left,r.top,r.width,r.height],viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,canvas:[...document.querySelectorAll('.glass-field,.glass-sample')].map(c=>[c.width,c.height]),effective:document.querySelector('.look-timeline:not([hidden])')?.shadowRoot?.querySelector('svg')?.dataset.vaneEffect || (document.querySelector('.look-timeline:not([hidden])')?'silk':document.querySelector('.stage-optics').dataset.liveEffect || (document.querySelector('#vane-effect-backdrop img:not([hidden])[src]')?'image':'default'))};
      });
      assert.equal(rendered.dpr,2);assert.equal(rendered.scope,scope);assert.equal(rendered.base,scope==='embedded'?'off':'on');
      assert.deepEqual(rendered.area,[0,0,...rendered.viewport]);assert.equal(rendered.canvas.length,8);
      assert.equal(rendered.effective,({default:'default','builtin-stars':'starfield','builtin-wave':'silk','builtin-halo':'halo','builtin-reflection':'reflection'})[active]||'image');
      const file=`${scope}-${theme}-${active.replace(':','-')}.png`;await page.screenshot({path:path.join(output,file)});
      console.log(JSON.stringify({source:path.basename(source),file,active,...rendered}));
    }
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();fx.stop();}
}
(async()=>{fs.mkdirSync(output,{recursive:true});for(const scope of ['standalone','embedded']) for(const theme of ['dark','light']) await sample(scope,theme);})().catch(e=>{console.error(e);process.exitCode=1;});
