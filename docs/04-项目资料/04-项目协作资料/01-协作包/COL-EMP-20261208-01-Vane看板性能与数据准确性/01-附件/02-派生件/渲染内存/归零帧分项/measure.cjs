'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');
const serve = require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const [arm, sourceArg, outputArg] = process.argv.slice(2);
assert.ok(['os','infra'].includes(arm));
const source = path.resolve(sourceArg), out = path.resolve(outputArg);
fs.mkdirSync(out,{recursive:true});
const short = process.env.VANE_SMOKE === '1';
const log = record => fs.appendFileSync(path.join(out,'stages.jsonl'), JSON.stringify({ms:Date.now(),...record})+'\n');
const until = time => delay(Math.max(0,time-Date.now()));
async function waitFor(fn, ms=25000) {
  const start=Date.now();
  while (Date.now()-start<ms) { const value=await fn(); if(value)return value; await delay(150); }
  throw Error('timeout: '+String(fn).slice(0,170));
}
// A fresh websocket per checkpoint leaves the OS-only run detached between transitions.
async function openCDP(url) {
  const ws=new WebSocket(url); await once(ws,'open'); const pending=new Map(), events=[];let id=0;
  ws.addEventListener('message',({data})=>{ const m=JSON.parse(data); if(m.id) {
    const p=pending.get(m.id); pending.delete(m.id); if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result);
  } else events.push(m); });
  return {events,send(method,params={}){return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('CDP timeout '+method)),25000); pending.set(++id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});ws.send(JSON.stringify({id,method,params}));});},
    async close(){const done=once(ws,'close');ws.close();await done;}};
}
async function run(){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'vane-single-'));let fixture,edge,sampler;
 try {
  fixture=await serve([],900,source);fixture.fake.keepTrace(false);
  const rows=Array.from({length:12},(_,i)=>({id:(200+i).toString(36), route_id:200+i,time:new Date().toISOString(),agent:['codex','claude','opencode'][i%3],provider:['brook','lake','river'][i%3],phase:'responding',attempt:1,model:'fixture/model'}));
  fixture.fake.setLedger(rows.slice(0,3).map((r,i)=>({...r,route_id:1000+i,t:r.time,status:200,in:20,out:12,ms:1500})),{calls:3,errors:0,canceled:0,input:60,output:36});
  const executable=process.env.VANE_EDGE || '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
  edge=spawn(executable,['--headless','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--disable-sync','--disable-component-update','--disable-background-timer-throttling','--disable-renderer-backgrounding','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',`--user-data-dir=${home}`,'--window-size=808,1321','--force-device-scale-factor=2','--force-dark-mode','about:blank'],{stdio:'ignore'});
  const finished=once(edge,'exit');
  const fd=fs.openSync(path.join(out,'rss.jsonl'),'w');sampler=spawn('/usr/bin/python3',[path.join(__dirname,'rss.py'),String(edge.pid)],{stdio:['ignore',fd,'inherit']});fs.closeSync(fd);
  const port=await waitFor(()=>{try{return fs.readFileSync(path.join(home,'DevToolsActivePort'),'utf8').split('\n')[0]}catch{return false}});
  const endpoint=`http://127.0.0.1:${port}`;
  const version=await (await fetch(endpoint+'/json/version')).json();
  let pageId; const pageSocket=async()=>{const tabs=await(await fetch(endpoint+'/json/list')).json(); const t=tabs.find(x=>x.type==='page' && (x.id===pageId||x.url==='about:blank'||x.url.startsWith(fixture.url))); assert.ok(t,'page target missing: '+JSON.stringify(tabs.map(x=>[x.type,x.url.split('?')[0]])));pageId=t.id;return openCDP(t.webSocketDebuggerUrl)};
  async function inspect(label,expected){const s=await pageSocket();try {
    const {result,exceptionDetails}=await s.send('Runtime.evaluate',{expression:`(() => ({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,visibility:document.visibilityState,theme:document.documentElement.dataset.theme,version:document.querySelector('meta[name="vane-version"]')?.content,active:Number(document.querySelector('#live-metric-value')?.textContent),markers:document.querySelectorAll('.current-marker').length,nodes:document.querySelectorAll('.node-card').length,documentElements:document.getElementsByTagName('*').length,svgElements:document.querySelectorAll('#wires *,#current-overlay *').length,angle:typeof orbitClock==='undefined'?null:orbitClock.angle,canvases:[...document.querySelectorAll('canvas')].map(c=>[c.width,c.height])}))()`,returnByValue:true});assert.ok(!exceptionDetails);const v=result.value;
    if(expected!==null && (v.active!==expected||v.markers!==expected||v.nodes<6||v.angle===null))return false;
    if(v.width!==800 || v.height!==1237){
      assert.ok(['blank','idle-start'].includes(label),'viewport changed during a scored stage');
      const browser=await openCDP(version.webSocketDebuggerUrl);try{
        const {windowId,bounds}=await browser.send('Browser.getWindowForTarget',{targetId:pageId});
        log({resize:label,width:v.width,height:v.height});
        await browser.send('Browser.setWindowBounds',{windowId,bounds:{width:bounds.width+800-v.width,height:bounds.height+1237-v.height}});
      }finally{await browser.close()}return false;
    }
    assert.equal(v.dpr,2);log({inspect:label,...v});return true;
   }finally{await s.close()}}
  async function identify(label){
    const browser=await openCDP(version.webSocketDebuggerUrl), tab=await pageSocket();
    try {
      await browser.send('Tracing.start',{transferMode:'ReportEvents',traceConfig:{excludedCategories:['*'],includedCategories:['blink.user_timing']}});
      const mark='vane-pid-'+label;
      await tab.send('Runtime.evaluate',{expression:`performance.mark(${JSON.stringify(mark)});performance.clearMarks(${JSON.stringify(mark)})`});
      await browser.send('Tracing.end'); await waitFor(()=>browser.events.some(e=>e.method==='Tracing.tracingComplete'));
      const hit=browser.events.flatMap(e=>e.params?.value||[]).find(e=>e.name===mark);
      assert.ok(hit,'missing target marker');const {processInfo}=await browser.send('SystemInfo.getProcessInfo');
      log({identity:label,renderer:hit.pid,gpu:processInfo.find(p=>p.type==='GPU')?.id});
    } finally {await tab.close();await browser.close()}
  }
  async function dump(label){if(arm!=='infra')return; const b=await openCDP(version.webSocketDebuggerUrl);try{
    const {processInfo}=await b.send('SystemInfo.getProcessInfo');const roles=Object.fromEntries(processInfo.filter(x=>['GPU','renderer'].includes(x.type)).map(x=>[x.id,x.type]));
    await b.send('Tracing.start',{transferMode:'ReportEvents',traceConfig:{excludedCategories:['*'],includedCategories:['disabled-by-default-memory-infra'],memoryDumpConfig:{triggers:[]}}});
    const {success,dumpGuid}=await b.send('Tracing.requestMemoryDump',{levelOfDetail:'detailed',deterministic:false});assert.ok(success);
    await b.send('Tracing.end');await waitFor(()=>b.events.some(e=>e.method==='Tracing.tracingComplete'));
    const dumps=b.events.filter(e=>e.method==='Tracing.dataCollected').flatMap(e=>e.params.value).filter(e=>e.ph==='v' && roles[e.pid] && e.args?.dumps && (e.args.dumps.allocators||e.args.dumps.process_totals)).map(e=>({pid:e.pid,role:roles[e.pid],id:e.id,dumps:e.args.dumps}));
    assert.ok(dumps.some(e=>e.role==='renderer'&&e.dumps.allocators));fs.writeFileSync(path.join(out,label+'.json.gz'),zlib.gzipSync(JSON.stringify(dumps)));
    const p=await pageSocket();try{const dom=await p.send('Memory.getDOMCounters');const heap=await p.send('Runtime.getHeapUsage');log({dump:label,dumpGuid,dom,heap});}finally{await p.close()}
  }finally{await b.close()}}
  async function probe(method,params){const p=await pageSocket();try{await p.send(method,params)}finally{await p.close()}}
  const stage=(name)=>{const ms=Date.now();log({stage:name});return ms};
  const mode = process.argv[5];
  assert.ok(['control','nodes','paths','optics'].includes(mode));
  log({arm,mode,browser:version.Browser,version:require(path.join(source,'package.json')).version});
  stage('navigation'); await probe('Page.navigate',{url:fixture.url});
  await waitFor(()=>inspect('idle-start',0)); const origin=stage('ready');
  const at=seconds=>until(origin+seconds*1000);
  async function counters(label, activate=false) {
    const tab=await pageSocket();
    try {
      const {result,exceptionDetails}=await tab.send('Runtime.evaluate',{returnByValue:true,expression:`(() => {
        if (${activate}) frameProbe.mode=${JSON.stringify(mode)};
        return {...frameProbe, angle:orbitClock.angle, elapsed:bankClock.elapsed,
          port:wireEdges[0].port.x, hub:hubMotion.point.x};
      })()`});
      assert.ok(!exceptionDetails);log({counter:label,...result.value});
    } finally {await tab.close();}
  }
  async function checkpoint(label,sec,expected){
    await at(sec);const start=Date.now();await waitFor(()=>inspect(label,expected));await counters(label);await dump(label);
    log({checkpoint:label,seconds:sec,actualStart:(start-origin)/1000,actualEnd:(Date.now()-origin)/1000});
  }
  await checkpoint('before',15,0);
  for(let i=0;i<12;i++){await at(25+i);fixture.fake.publish([rows[i]]);await waitFor(()=>inspect('added-'+(i+1),i+1));}
  await checkpoint('all12',44,12);
  for(let i=0;i<12;i++){await at(51+i);fixture.fake.publish([{...rows[i],phase:'done',status:200}]);await waitFor(()=>inspect('ended-'+(i+1),11-i));}
  // Activate in the same order in every arm, including control. All pre-zero work is identical.
  await counters('zero',true);await dump('zero');
  await checkpoint('plus2',64,0); await checkpoint('plus10',72,0); await checkpoint('plus60',122,0);
  if(arm==='os')await checkpoint('endRecovery',365,0);
  stage('end');await identify('product');
  sampler.kill();edge.kill('SIGTERM');await finished;log({completed:true});
 }finally{if(sampler && !sampler.killed)sampler.kill();if(edge && edge.exitCode===null&&!edge.killed)edge.kill('SIGTERM');fixture?.stop();fs.rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:250})}
}
run().catch(e=>{console.error(e);process.exitCode=1});
