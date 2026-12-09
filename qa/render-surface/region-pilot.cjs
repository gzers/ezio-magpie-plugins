'use strict';
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const sampler=require(path.resolve('plugins/page-vane/tests/soak-rss.cjs'));
async function rss(ids) {
 const lines=execFileSync('/bin/ps',['-o','pid=,rss=','-p',ids.join(',')],{encoding:'utf8'}).trim().split('\n');
 return Object.fromEntries(lines.map(line=>{const [id,kib]=line.trim().split(/\s+/).map(Number);return [id,kib/1024];}));
}
async function trial(source,caseId,name){
 const fx=await serve(caseId==='busy'?Array.from({length:12},(_,i)=>['brook','lake','river'][i%3]):[],900,source);
 let browser,stop;
 try {
  fx.fake.keepTrace(false);const book=['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));fx.fake.setLedger(book,{calls:3,errors:0,canceled:0,input:60,output:36});
  const id=process.env.VANE_REGION_EFFECT;const custom=id.startsWith('fixture-')?require(path.resolve('plugins/page-vane/tests/soak-effects.cjs'))(id):null;
  const active=custom?.id || id;const api=fx.url+'api/config?scope=standalone';const headers={'Content-Type':'application/json','X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(await(await fetch(fx.url)).text())[1]};const prior=await(await fetch(api,{headers})).json();const r=await fetch(api,{method:'POST',headers,body:JSON.stringify({generation:prior.generation,appearance:{active,versions:custom?[custom]:[]}})});assert(r.ok,await r.text());
  browser=await chromium.launch({channel:'msedge',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});
  const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark',reducedMotion:caseId==='still'?'reduce':'no-preference'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(fx.url);const n=caseId==='busy'?12:0;
  await page.waitForFunction(n=>archiveState==='ready'&&wireEdges.length===6&&paintedFlows.length===n,n);
  await page.waitForFunction(id=>document.querySelector('[data-look-list]').value===id && getComputedStyle(document.querySelector('.glass-field')).visibility==='hidden',active);
  const processes=await browser.newBrowserCDPSession();
  stop=await sampler(name,{board:page,processes},fx.bun.pid,rss);
  const before=await page.evaluate(()=>orbitClock.angle);await delay(40000);assert.notEqual(await page.evaluate(()=>orbitClock.angle),before);
  const rendered=await page.evaluate(()=>{
   let maxDisplacementError=0;
   for(const edge of wireEdges){
    const css=getComputedStyle(edge.card.querySelector('.node-symbol')),m=new DOMMatrix(css.transform);
    const shift=css.translate==='none'?[0,0]:css.translate.split(/\s+/).map(parseFloat);
    maxDisplacementError=Math.max(maxDisplacementError,Math.abs(m.e+(shift[0]||0)-edge.offset.x),Math.abs(m.f+(shift[1]||0)-edge.offset.y));
   }
   const c=document.querySelector(".glass-field");return {field:[c.width,c.height],maxDisplacementError,markers:paintedFlows.length,edges:wireEdges.length,pathData:typeof SVGPathElement.prototype.setPathData,typed:typeof portTranslation==='undefined'?null:!!portTranslation,angle:orbitClock.angle};
  });
  assert((caseId==='still' || rendered.angle>0) && rendered.markers===n && rendered.maxDisplacementError<.0001,JSON.stringify(rendered));assert.deepEqual(errors,[]);
  console.log(JSON.stringify({source:path.basename(source),caseId,name:path.basename(name),...rendered}));
 }finally{try{await stop?.();}finally{await browser?.close();fx.stop();}}
}
(async()=>{const [lab,...list]=process.argv.slice(2);if(process.env.VANE_PILOT_PREFIX==='extra')list.unshift('optical/idle','optical/busy','base-layer/idle','base-layer/busy');for(let i=0;i<list.length;i++){const [variant,mode]=list[i].split('/');await trial(path.join(lab,variant),mode,path.join(lab,`${process.env.VANE_PILOT_PREFIX || 'pilot'}-${i}-${variant}-${mode}.rss.jsonl`));}})().catch(e=>{console.error(e);process.exitCode=1;});
