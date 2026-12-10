'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');const {setTimeout:delay}=require('node:timers/promises');const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const tests=path.resolve('plugins/page-vane/tests');const serve=require(path.join(tests,'serve-fixture.cjs'));const sample=require(path.join(tests,'soak-rss.cjs'));const read=require(path.join(tests,'macos-rss.cjs'))();const [source,out]=process.argv.slice(2);
const settings={viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark',reducedMotion:'no-preference'};
const open=()=>chromium.launch({channel:'msedge',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});const sha=b=>createHash('sha256').update(b).digest('hex');
async function trial(busy){const channels=['brook','lake','river'];const fx=await serve(busy?Array.from({length:12},(_,i)=>channels[i%3]):[],900,source);let captureBrowser;try{
  const rows=['codex','claude','opencode'].map((agent,i)=>({agent,provider:channels[i],route_id:1000+i,t:new Date().toISOString(),status:200,in:20,out:12,ms:1500}));fx.fake.setLedger(rows,{calls:3,errors:0,canceled:0,input:60,output:36});fx.fake.keepTrace(false);
  async function ready(page){await page.goto(fx.url);await page.waitForFunction(n=>archiveState==='ready'&&paintedFlows.length===n&&wireEdges.length===6&&wireEdges.every(e=>e.traffic===1),busy?12:0);}
  captureBrowser=await open();const original=await captureBrowser.newPage(settings);await ready(original);const frames=[];for(let i=0;i<2;i++){await delay(100);frames.push(await original.screenshot());}assert.notEqual(sha(frames[0]),sha(frames[1]));await captureBrowser.close();captureBrowser=null;
  for(const [i,arm] of ['live','replay','replay','live'].entries()){
    const session=await open();let stop;try{
      const page=await session.newPage(settings);const errors=[];page.on('pageerror',e=>errors.push(e.message));if(arm==='live')await ready(page);else{
        for(let j=0;j<2;j++)await page.route(fx.url+'f'+j+'.png',r=>r.fulfill({contentType:'image/png',body:frames[j]}));
        await page.route(fx.url+'probe',r=>r.fulfill({contentType:'text/html',body:'<style>*{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas width="1600" height="2474"></canvas>'}));await page.goto(fx.url+'probe');
        await page.evaluate(async()=>{const images=await Promise.all([0,1].map(async i=>{const im=new Image();im.src='f'+i+'.png';await im.decode();return im;}));const canvas=document.querySelector('canvas');const ctx=canvas.getContext('2d');for(const im of images)if(im.naturalWidth!==canvas.width||im.naturalHeight!==canvas.height)throw Error('Frame dimensions changed');window.ticks=0;requestAnimationFrame(function draw(){ctx.drawImage(images[window.ticks++%2],0,0);requestAnimationFrame(draw);});});
      }
      const clocks=()=>page.evaluate(()=>window.ticks??orbitClock.angle);const c0=await clocks();const file=path.join(out,[busy?'busy':'idle',i+1,arm].join('-')+'.rss.jsonl');stop=await sample(file,{board:page,processes:await session.newBrowserCDPSession()},fx.bun.pid,ids=>read.read(ids));await delay(60000);const c1=await clocks();await stop();stop=null;assert(c1>c0);assert.deepEqual(errors,[]);const samples=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);assert(samples.length>=54);const summary={};for(const k of ['renderer','gpu','servicePid']){const v=samples.map(row=>row.memory[row[k]]).sort((a,b)=>a-b);summary[k]={p95:v[Math.ceil(.95*v.length)-1],peak:v.at(-1)};}console.log(JSON.stringify({busy,arm,i,frameHashes:frames.map(sha),n:samples.length,clockDelta:c1-c0,...summary}));
    }finally{try{if(stop)await stop();}finally{await session.close();}}
  }
}finally{await captureBrowser?.close();fx.stop();}}
(async()=>{await trial(false);await trial(true)})().finally(()=>read.close()).catch(e=>{console.error(e);process.exitCode=1;});
