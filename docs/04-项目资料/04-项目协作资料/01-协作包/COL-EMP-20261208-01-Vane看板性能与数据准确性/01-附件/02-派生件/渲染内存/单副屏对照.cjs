// Run one visible standalone page, sharing neither GPU nor renderer with another test page.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const path = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { execFileSync } = require('node:child_process');
const serve = require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
async function run(source, name) {
  const fixture = await serve(Array.from({length:12},(_,i)=>['brook','lake','river'][i%3]),900,source);
  let browser;
  try {
    browser = await chromium.launch({channel:'msedge',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});
    const page = await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});
    await page.goto(fixture.url);
    await page.waitForFunction(()=>document.querySelectorAll('.current-marker').length===12 && document.querySelector('#chart').dataset.mood==='responding');
    await delay(8000);
    const native=await browser.newBrowserCDPSession();
    const samples=[];
    for(let i=0;i<12;i++){
      const frames=await page.evaluate(async()=>{const values=[];let from,last;await new Promise(resolve=>{function tick(t){if(last!==undefined)values.push(t-last);else from=t;last=t;if(t-from>=2000)resolve();else requestAnimationFrame(tick)}requestAnimationFrame(tick)});return values});
      const {processInfo}=await native.send('SystemInfo.getProcessInfo');
      const ids=processInfo.filter(p=>p.type==='renderer').map(p=>p.id);
      const rss=Math.max(...execFileSync('/bin/ps',['-o','rss=','-p',ids.join(',')],{encoding:'utf8'}).trim().split(/\s+/).map(Number))/1024;
      frames.sort((a,b)=>a-b);
      samples.push({frames:frames.length,frameP95Ms:frames[Math.ceil(.95*frames.length)-1],rssMiB:rss});
    }
    assert.equal(await page.locator('.current-marker').count(),12);
    console.log(JSON.stringify({name,version:browser.version(),active:12,samples}));
  }finally{await browser?.close();fixture.stop();}
}
(async()=>{for(const [source,name] of [[process.argv[2],'release'],[process.argv[3],'candidate'],[process.argv[3],'candidate'],[process.argv[2],'release']])await run(path.resolve(source),name)})().catch(e=>{console.error(e);process.exitCode=1;});
