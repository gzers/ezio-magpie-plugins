'use strict';
const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
const { setTimeout: delay } = require('node:timers/promises');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = path.resolve(process.argv[2]);
const group = process.argv[3];
const duration = Number(process.argv[4] || 900);
const serve = require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const record = entry => console.log(JSON.stringify(entry));

async function run() {
  assert.ok(['control', 'frozen'].includes(group));
  const agents = ['codex', 'claude', 'opencode'];
  const providers = ['brook', 'lake', 'river'];
  const requests = Array.from({length:12}, (_, index) => ({id:(200+index).toString(36), route_id:200+index,
    time:new Date().toISOString(), agent:agents[index%3], provider:providers[index%3], phase:'responding', attempt:1, model:'fixture/model'}));
  const fixture = await serve([], 900, source);
  let browser;
  try {
    const module = path.join(path.dirname(fixture.modulePath), 'page/topology/ports.js');
    const original = fs.readFileSync(module, 'utf8');
    const write = "edge.wire.setAttribute('d', d)";
    assert.equal(original.split(write).length, 2);
    fs.writeFileSync(module, 'const completedCurves = new WeakSet();\nlet curveAttempts = 0, curveWrites = 0;\n'+original.replace(write, `curveAttempts++;\n    if (${group === 'control'} || edge.link < 1 || !completedCurves.has(edge.wire)) {\n      ${write}; curveWrites++;\n      if (edge.link >= 1) completedCurves.add(edge.wire); else completedCurves.delete(edge.wire);\n    }`));
    fixture.fake.keepTrace(false);
    fixture.fake.setLedger(requests.slice(0,3).map((row,index)=>({...row,route_id:1000+index,t:row.time,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});
    fixture.fake.publish(requests);
    browser = await chromium.launch({channel:'msedge',args:['--disable-background-timer-throttling','--disable-renderer-backgrounding']});
    const page = await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2,colorScheme:'dark'});
    await page.addInitScript(()=>{let seed=44; Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const system=await browser.newBrowserCDPSession();
    const target=await page.context().newCDPSession(page);
    let paints=0;
    target.on('LayerTree.layerPainted',()=>{paints++;});
    await target.send('LayerTree.enable');
    const started=performance.now();
    record({group,version:browser.version(),duration,referenceHash:createHash('sha256').update(original).digest('hex')});
    const navigation=page.goto(fixture.url);
    if (process.env.VANE_VISUAL) {
      await navigation;
      await require('./vane-curve-pictures.cjs')({page,fixture,requests,record});
      assert.deepEqual(errors,[]); record({completed:true}); return;
    }
    async function paintWindow(stage, checkpoint) {
      const events=[];
      const collect=batch=>events.push(...batch.value);
      target.on('Tracing.dataCollected',collect);
      await target.send('Tracing.start',{transferMode:'ReportEvents',categories:'devtools.timeline'});
      const begin=performance.now();
      await delay(2000);
      const elapsed=(performance.now()-begin)/1000;
      const finished=new Promise(resolve=>target.once('Tracing.tracingComplete',resolve));
      await target.send('Tracing.end'); await finished;
      target.off('Tracing.dataCollected',collect);
      const main=events.find(event=>event.name==='thread_name' && event.args?.name==='CrRendererMain' && events.some(row=>row.pid===event.pid && row.name==='Paint'));
      assert.ok(main,'missing page Paint events');
      const count=events.filter(event=>event.pid===main.pid && event.tid===main.tid && event.name==='Paint' && ['X','B'].includes(event.ph)).length;
      assert.ok(count>0,'missing main-thread paint');
      record({paintWindow:stage,checkpoint,elapsed,count,pid:main.pid});
    }
    async function sample(stage, start) {
      const {processInfo}=await system.send('SystemInfo.getProcessInfo');
      const processes=processInfo.filter(process=>['renderer','GPU'].includes(process.type));
      let lines=[];
      if (!process.env.VANE_TRACE_PAINT) for (let attempt=0; ; attempt++) {
        try {
          lines=execFileSync('/bin/ps',['-p',processes.map(process=>process.id).join(','),'-o','pid=,rss='],{encoding:'utf8'}).trim().split('\n');
          break;
        } catch (error) {
          if (error.code!=='EAGAIN' || attempt>=8) throw error;
          await delay(250);
        }
      }
      const memory=lines.map(line=>line.trim().split(/\s+/).map(Number)).map(([pid,kb])=>({pid,type:processes.find(process=>process.id===pid).type,mib:kb/1024}));
      const dom=await page.evaluate(()=>{
        if (typeof curveAttempts === 'undefined' || typeof orbitClock === 'undefined') return null;
        const first=selector=>document.querySelector(selector);
        return {active:Number(first('#live-metric-value')?.textContent), markers:document.querySelectorAll('.current-marker').length,
          nodes:document.querySelectorAll('#plot .node-card').length, paths:document.querySelectorAll('.meter-wire[d]:not([d=""])').length,
          writes:curveWrites, attempts:curveAttempts, orbit:orbitClock.angle, node:first('.node-symbol')?.style.transform,
          wing:first('.bird-near-wing')?.style.transform, marker:first('.current-marker')?.getAttribute('transform')};
      }).catch(error=>{if(stage==='open' && /context was destroyed/.test(error.message))return null;throw error;});
      record({stage,t:(performance.now()-started)/1000,seconds:(performance.now()-start)/1000,paints,memory,dom});
      return dom;
    }
    async function stage(name,seconds,expected) {
      const start=performance.now();
      const probes=process.env.VANE_TRACE_PAINT ? (name==='open'?[18]:[60,300,900].filter(time=>time<=seconds)) : [];
      let last;
      do {
        last=await sample(name,start);
        if(probes.length && (performance.now()-start)/1000 >= probes[0]) await paintWindow(name,probes.shift());
        await delay(Math.max(0,Math.min(name==='recovery'?5000:1000,seconds*1000-(performance.now()-start))));
      } while(performance.now()-start<seconds*1000);
      last=await sample(name,start);
      for(const checkpoint of probes) await paintWindow(name,checkpoint);
      assert.equal(last.active,expected); assert.equal(last.markers,expected); assert.equal(last.nodes,6); assert.equal(last.paths,6);
    }
    await stage('open',30,12);
    await navigation;
    fixture.fake.publish(requests.map(row=>({...row,phase:'done',status:200})));
    await page.waitForFunction(()=>document.querySelectorAll('.current-marker').length===0 && document.querySelector('#live-metric-value').textContent.trim()==='0');
    await stage('recovery',duration,0);
    assert.deepEqual(errors,[]); record({completed:true});
  } finally {await browser?.close();fixture.stop();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
