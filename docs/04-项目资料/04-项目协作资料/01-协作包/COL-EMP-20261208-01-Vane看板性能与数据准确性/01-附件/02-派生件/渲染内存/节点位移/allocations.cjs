'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const path=require('node:path');
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const {setTimeout:delay}=require('node:timers/promises');
async function probe(mode) {
  const fixture=await serve([],900,path.resolve(process.argv[2],mode));let browser;
  try {
    const rows=['codex','claude','opencode'].map((agent,i)=>({agent,provider:['brook','lake','river'][i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));
    fixture.fake.keepTrace(false);fixture.fake.setLedger(rows,{calls:3,errors:0,canceled:0,input:60,output:36});
    browser=await chromium.launch({channel:'msedge'});
    const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});
    await page.goto(fixture.url);await page.waitForFunction(()=>wireEdges.length===6 && wireEdges.every(e=>e.presence===1));
    const s=await page.context().newCDPSession(page);await s.send('Memory.startSampling',{samplingInterval:16384,suppressRandomness:false});
    await delay(4000);const {profile}=await s.send('Memory.getSamplingProfile');await s.send('Memory.stopSampling');
    const names=profile.samples.flatMap(x=>x.stack).filter(x=>!/^0x[0-9a-f]+$/i.test(x));
    console.log(JSON.stringify({mode,sampledLiveStacks:profile.samples.length,symbols:[...new Set(names)].slice(0,25),samples:profile.samples.map(({size,total,stack})=>({size,total,stack}))}));
  }finally{await browser?.close();fixture.stop()}
}
(async()=>{for(const mode of ['baseline','group'])await probe(mode);})().catch(e=>{console.error(e);process.exitCode=1});
