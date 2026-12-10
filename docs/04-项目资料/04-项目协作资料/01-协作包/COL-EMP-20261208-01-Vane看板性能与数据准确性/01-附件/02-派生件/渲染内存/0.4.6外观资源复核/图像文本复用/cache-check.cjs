'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE);
const tests=path.resolve('plugins/page-vane/tests');
const serve=require(path.join(tests,'serve-fixture.cjs'));
const makeVersion=require(path.join(tests,'soak-effects.cjs'));
async function test(engine,source) {
  const fx=await serve([],900,source);let browser;
  try {
    const html=await(await fetch(fx.url)).text();const headers={'X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(html)[1],'Content-Type':'application/json'};
    const api=fx.url+'api/config?scope=standalone';const {generation}=await(await fetch(api,{headers})).json();
    const versions=['static','independent','managed','filter'].map(s=>makeVersion('fixture-'+s));
    const response=await fetch(api,{method:'POST',headers,body:JSON.stringify({generation,appearance:{active:'default',versions}})});assert(response.ok,await response.text());
    browser=await engine.launch();const page=await browser.newPage({viewport:{width:1250,height:1000},colorScheme:'dark'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      let seed=271828;Math.random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
      const parse=DOMParser.prototype.parseFromString;window.parseCounts={calls:0,chars:0};DOMParser.prototype.parseFromString=function(s,type){if(type==='image/svg+xml'){window.parseCounts.calls++;window.parseCounts.chars+=s.length;}return parse.call(this,s,type);};
      const draw=CanvasRenderingContext2D.prototype.drawImage;
      const scratch=new WeakSet(); window.surfaces={direct:0,offscreen:0,copy:0,uniqueScratch:0};window.painted=new WeakMap();
      CanvasRenderingContext2D.prototype.drawImage=function(source,...args){const result=draw.call(this,source,...args);if(this.canvas.width===360 && this.canvas.height===165){const card=this.canvas.closest('[data-look-id]');if(card){window.surfaces[source instanceof HTMLCanvasElement?'copy':'direct']++;window.painted.set(this.canvas,document.documentElement.dataset.theme);}else {window.surfaces.offscreen++;if(!scratch.has(this.canvas)){scratch.add(this.canvas);window.surfaces.uniqueScratch++;}}}return result;};
    });
    await page.goto(fx.url);await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('tab',{name:'外观方案',exact:true}).click();
    const hashes={};
    for(const theme of ['dark','light']) {
      await page.emulateMedia({colorScheme:theme});await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
      const cards=page.locator('[data-look-id]');assert.equal(await cards.count(),9);
      for(const card of await cards.all()){
        const id=await card.getAttribute('data-look-id');await card.scrollIntoViewIfNeeded();await page.waitForFunction(({id,theme})=>window.painted.get(document.querySelector(`[data-look-id="${id}"] canvas`))===theme,{id,theme});
        hashes[theme+'/'+id]=await card.locator('canvas').evaluate(async canvas=>{const rgba=canvas.getContext('2d').getImageData(0,0,360,165).data;const hash=await crypto.subtle.digest('SHA-256',rgba);return [...new Uint8Array(hash)].map(n=>n.toString(16).padStart(2,'0')).join('');});
      }
    }
    const item=page.locator('[data-look-id="fixture-independent:1"]');await item.hover();await page.locator('.look-play').waitFor({state:'attached'});await item.click();await page.getByRole('button',{name:'关闭方案详情'}).click();
    await page.locator('[data-look-filter="custom"]').click();assert.equal(await page.locator('[data-look-id]').count(),4);await page.locator('[data-look-filter="all"]').click();assert.equal(await page.locator('[data-look-id]').count(),9);
    await page.getByRole('button',{name:'返回看板',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('#vane-options[open],[data-look-grid] canvas,.look-play,.vane-look-sample img[src]'));
    assert.deepEqual(errors,[]);return {engine:engine.name(),hashes,surfaces:await page.evaluate(()=>window.surfaces),parse:await page.evaluate(()=>window.parseCounts)};
  } finally {await browser?.close();fx.stop();}
}
(async()=>{for(const engine of [chromium,webkit]){let baseline;for(const source of process.argv.slice(2)){const result=await test(engine,path.resolve(source));console.log(JSON.stringify({source:path.basename(source),...result}));if(!baseline){baseline=result;}else{assert.deepEqual(result.hashes,baseline.hashes);assert(result.parse.calls<baseline.parse.calls);assert(result.parse.chars<baseline.parse.chars);}}}})().catch(e=>{console.error(e);process.exitCode=1;});
