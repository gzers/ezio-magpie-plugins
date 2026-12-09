'use strict';
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE);
const serve=require(require('node:path').resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const [source,out]=process.argv.slice(2);
const channels=['brook','lake','river'];
async function capture(browser, engine, theme, active){
 const fx=await serve(active?Array.from({length:12},(_,i)=>channels[i%3]):[],900,path.resolve(source));let page;
 try{
  fx.fake.keepTrace(false);const ledger=['codex','claude','opencode'].map((agent,i)=>({agent,provider:channels[i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));fx.fake.setLedger(ledger,{calls:3,errors:0,canceled:0,input:60,output:36});
  page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:theme,reducedMotion:'no-preference'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(fx.url);
  await page.waitForFunction(n=>wireEdges.length===6 && paintedFlows.length===n && wireEdges.every(e=>e.traffic===1) && document.querySelector('#chart').dataset.mood!=='opening',active?12:0);
  await delay(750);
  const snapshot=await page.evaluate(()=>{
   cancelAnimationFrame(flowFrame);flowFrame=0;window.requestAnimationFrame=()=>0;
   for(const anim of document.getAnimations())anim.pause();
   return {motion:document.querySelector('#chart').dataset.motion,active:paintedFlows.length,nodes:wireEdges.length};
  });assert.equal(snapshot.motion,'on');
  const plot=page.locator('#plot');const prefix=`${engine}-${theme}-${active?'active':'idle'}`;
  await plot.screenshot({path:path.join(out,prefix+'-before.png')});
  await page.evaluate(()=>{
   const svg=document.querySelector('#wires'),old=document.querySelector('#current-overlay');
   const back=document.createElementNS(svg.namespaceURI,'g');back.setAttribute('class','wire-base');
   const front=document.createElementNS(svg.namespaceURI,'g');front.id='current-overlay';
   back.append(...Array.from(svg.childNodes));front.append(...Array.from(old.childNodes));old.remove();svg.append(back,front);
  });
  await plot.screenshot({path:path.join(out,prefix+'-merged.png')});
  for(const variant of ['isolate','buffer','nested']) {
   await page.evaluate(variant=>{
    const svg=document.querySelector('#wires');let front=svg.querySelector('#current-overlay');
    if(variant==='nested'){
     const next=document.createElementNS(svg.namespaceURI,'svg');next.setAttribute('width','100%');next.setAttribute('height','100%');next.setAttribute('viewBox',svg.getAttribute('viewBox'));next.id=front.id;next.append(...Array.from(front.childNodes));front.replaceWith(next);front=next;
    }
    front.style.isolation=variant==='isolate'?'isolate':'';
    front.style.filter=variant==='buffer'?'opacity(1)':'';
   },variant);
   await plot.screenshot({path:path.join(out,prefix+'-'+variant+'.png')});
  }
  await page.evaluate(()=>{
   const svg=document.querySelector('#wires'),front=svg.querySelector('#current-overlay'),back=svg.querySelector('.wire-base');
   const restored=document.createElementNS(svg.namespaceURI,'svg');restored.id='current-overlay';restored.setAttribute('aria-hidden','true');restored.setAttribute('viewBox',svg.getAttribute('viewBox'));restored.append(...Array.from(front.childNodes));svg.replaceChildren(...Array.from(back.childNodes));svg.parentElement.append(restored);
  });await plot.screenshot({path:path.join(out,prefix+'-restored.png')});assert.deepEqual(errors,[]);
  console.log(JSON.stringify({engine,theme,active,...snapshot,prefix}));
 }finally{await page?.close();fx.stop();}
}
(async()=>{fs.mkdirSync(out,{recursive:true});for(const driver of [chromium,webkit]){const browser=await driver.launch(driver===chromium?{channel:'msedge'}:{});try{for(const theme of ['dark','light'])for(const busy of [false,true])await capture(browser,driver.name(),theme,busy);}finally{await browser.close();}}})().catch(err=>{console.error(err);process.exitCode=1;});
