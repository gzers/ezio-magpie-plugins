'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE);
const tests=path.resolve('plugins/page-vane/tests');
const serve=require(path.join(tests,'serve-fixture.cjs'));
const custom=require(path.join(tests,'soak-effects.cjs'));
const source=process.argv[2];
async function trial(browser, theme, busy){
  const fx=await serve(busy?['brook','lake','river']:[],900,source);let page;
  try {
    const book=['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));fx.fake.setLedger(book,{calls:3,errors:0,canceled:0,input:60,output:36});fx.fake.keepTrace(false);
    const headers={'Content-Type':'application/json','X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(await(await fetch(fx.url)).text())[1]};const url=fx.url+'api/config?scope=standalone';
    async function select(active,versions=[]){const {generation}=await(await fetch(url,{headers})).json();const r=await fetch(url,{method:'POST',headers,body:JSON.stringify({generation,appearance:{active,versions}})});assert(r.ok,await r.text());}
    const imports=['static','managed','independent','filter'].map(name=>custom('fixture-'+name));await select('default',imports);
    page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:theme,reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(fx.url);
    await page.waitForFunction(n=>wireEdges.length===6 && paintedFlows.length===n && reducedMotion,busy?3:0);
    for(const id of ['default','builtin-stars','builtin-wave',...imports.map(row=>row.id),'builtin-halo','default']){
      await select(id);await page.evaluate(()=>dispatchEvent(new Event('focus')));await page.waitForFunction(id=>document.querySelector('[data-look-list]').value===id,id);
      const shots=await page.evaluate(async()=>{
        await document.fonts.ready;const now=performance.now();const out=[];const baseline=new Map();
        for(const enabled of [false,true,false]){
          globalThis.__vaneCrop=enabled;paintCurrent(now);paintCurrent(now);
          const stage=document.querySelector('.glass-field');const canvases=[...document.querySelectorAll('.glass-sample')];
          if(getComputedStyle(stage).visibility!=='hidden')canvases.unshift(stage);
          const samples=await Promise.all(canvases.map(async c=>{const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let pixels=0,max=0;const original=baseline.get(c);if(!original)baseline.set(c,data);else for(let i=0;i<data.length;i+=4){let delta=0;for(let k=0;k<4;k++)delta=Math.max(delta,Math.abs(data[i+k]-original[i+k]));if(delta)pixels++;max=Math.max(max,delta);}
          const h=new Uint8Array(await crypto.subtle.digest('SHA-256',data));return {pixels,max,id:c.closest('.node-card')?.dataset.node||c.className,width:c.width,height:c.height,hash:Array.from(h).map(n=>n.toString(16).padStart(2,'0')).join('')};}));
          out.push({field:[stage.width,stage.height],visible:getComputedStyle(stage).visibility!=='hidden',samples});
        }return out;
      });
      const mismatch=(a,b)=>a.samples.filter((r,i)=>r.hash!==b.samples[i].hash || r.id!==b.samples[i].id).map(r=>r.id);const [a,b,c]=shots;const diff=mismatch(a,b),control=mismatch(a,c);
      assert(a.visible?b.field.join()===a.field.join():b.field[0]*b.field[1]<a.field[0]*a.field[1]);
      console.log(JSON.stringify({engine:browser.browserType().name(),theme,busy,id,full:a.field,selected:b.field,visible:a.visible,canvases:a.samples.length,changedPixels:b.samples.reduce((n,c)=>n+c.pixels,0),maxChannelDifference:Math.max(...b.samples.map(c=>c.max)),differences:diff,control}));
    }
    assert.deepEqual(errors,[]);
  }finally{await page?.close();fx.stop();}
}
(async()=>{for(const e of [chromium,webkit]){const browser=await e.launch(e===chromium?{channel:'msedge'}:{});try{for(const theme of ['dark','light'])for(const busy of [false,true])await trial(browser,theme,busy);}finally{await browser.close();}}})().catch(e=>{console.error(e);process.exitCode=1;});
