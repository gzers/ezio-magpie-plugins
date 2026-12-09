'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const tests = path.resolve('plugins/page-vane/tests');
const serve = require(path.join(tests,'serve-fixture.cjs'));
const sample = require(path.join(tests,'soak-rss.cjs'));
const [source, output, kind] = process.argv.slice(2);
const windowMs = 45000;
async function rss(ids) {
  const raw = execFileSync('/bin/ps', ['-o','pid=,rss=','-p',ids.join(',')], {encoding:'utf8'});
  return Object.fromEntries(raw.trim().split('\n').map(line=>{const [pid,kib]=line.trim().split(/\s+/).map(Number);return [pid,kib/1024];}));
}
function version(i) {
  const art = `<svg xmlns="http://www.w3.org/2000/svg"><title>revision ${i}</title>`+'<circle cx="15" cy="45" r="4" fill="#3c8"/>'.repeat(1100)+'</svg>';
  return {id:`synthetic:${i}`,profileId:'synthetic',revision:i,name:'Synthetic test',settings:{},tokens:{},effect:{name:'sample.svg',svg:art,lightSvg:art.replaceAll('#3c8','#527')}};
}
async function main() {
  const fx = await serve([],900,source);let browser,stop;
  try {
    fx.fake.keepTrace(false);
    const ledger=['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:12,out:10,ms:800}));
    fx.fake.setLedger(ledger,{calls:3,errors:0,canceled:0,input:36,output:30});
    const html = await (await fetch(fx.url)).text();const headers={'Content-Type':'application/json','X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(html)[1]};
    const url=fx.url+'api/config?scope=standalone';const {generation}=await(await fetch(url,{headers})).json();
    const saved=await fetch(url,{method:'POST',headers,body:JSON.stringify({generation,appearance:{active:'default',versions:Array.from({length:24},(_,i)=>version(i+1))}})});
    assert.equal((await saved.json()).appearance.versions.length,24);
    browser=await chromium.launch({channel:'msedge',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});
    const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark',reducedMotion:'no-preference'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/config');await page.goto(fx.url);assert.equal((await(await response).json()).appearance.versions.length,24);
    await page.waitForFunction(()=>wireEdges.length===6 && wireEdges.every(edge=>edge.traffic===1) && orbitClock.angle>0);
    stop=await sample(output,{board:page,processes:await browser.newBrowserCDPSession()},fx.bun.pid,rss);
    const phases=[];
    async function observe(name){const angle=await page.evaluate(()=>orbitClock.angle);const start=Date.now();await delay(windowMs);const end=Date.now();const next=await page.evaluate(()=>({angle:orbitClock.angle,markers:paintedFlows.length,edges:wireEdges.length,motion:state.motion}));assert.notEqual(next.angle,angle);assert.equal(next.edges,6);assert.equal(next.markers,0);phases.push({name,start,end,...next});}
    const dialogCount=await page.locator('#vane-options').count();assert.equal(dialogCount,kind==='base'?1:0);
    const boardNodes=await page.locator('*').count();await observe('board');
    await page.getByRole('button',{name:'设置',exact:true}).click();await page.getByRole('tab',{name:'外观方案',exact:true}).click();
    assert.equal(await page.locator('[data-look-id="synthetic:24"]').count(),1);
    await page.getByRole('button',{name:'返回看板',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('#vane-options[open]'));
    await observe('afterEditor');await stop();stop=null;assert.deepEqual(errors,[]);
    const rows=fs.readFileSync(output,'utf8').trim().split('\n').map(JSON.parse);
    for(const p of phases){const window=rows.filter(r=>r.time>=p.start && r.time<p.end);assert(window.length>=42);const times=[p.start,...window.map(r=>r.time),p.end];const gap=Math.max(...times.slice(1).map((t,i)=>t-times[i]));assert(gap<3000);const values=window.map(r=>r.memory[r.renderer]).sort((a,b)=>a-b);const i=Math.ceil(values.length*.95)-1;Object.assign(p,{count:values.length,maxGapMs:gap,rendererP95MiB:values[i],rendererPeakMiB:values.at(-1)});}
    assert.equal(await page.locator("#vane-options").count(),dialogCount);console.log(JSON.stringify({kind,boardNodes,renderer:rows[0].renderer,version:browser.version(),phases}));
  } finally {try{if(stop)await stop();}finally{await browser?.close();fx.stop();}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
