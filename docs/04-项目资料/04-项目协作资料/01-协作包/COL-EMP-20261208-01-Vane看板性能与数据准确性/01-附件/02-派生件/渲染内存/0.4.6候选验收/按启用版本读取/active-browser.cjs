'use strict';
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE);
const serve=require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const [source,kind]=process.argv.slice(2);
function revision(i){
 const art=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><title>sample ${i}</title>`+'<circle cx="15" cy="45" r="4" fill="#3c8"/>'.repeat(1100)+'</svg>';
 return {id:`synthetic:${i}`,profileId:'synthetic',revision:i,name:'Synthetic test',settings:{},tokens:{},effect:{name:'sample.svg',svg:art,lightSvg:art.replaceAll('#3c8','#527')}};
}
async function trial(engine,scope){
 const fx=await serve([],900,path.resolve(source));let browser;
 try {
  fx.fake.keepTrace(false);const html=await(await fetch(fx.url)).text();const headers={'X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(html)[1],'Content-Type':'application/json'};
  const api=fx.url+'api/config?scope='+scope;
  async function activate(active,versions=[]){const prior=await(await fetch(api,{headers})).json();const r=await fetch(api,{method:'POST',headers,body:JSON.stringify({generation:prior.generation,appearance:{active,versions}})});assert(r.ok,await r.text());}
  const initial=scope==='embedded'?'default':'synthetic:1';await activate(initial,Array.from({length:24},(_,i)=>revision(i+1)));
  browser=await engine.launch(engine===chromium?{channel:'msedge'}:{});const page=await browser.newPage({viewport:{width:800,height:1237},deviceScaleFactor:2});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));let board=page.mainFrame();
  const initialRead=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/config' && r.request().method()==='GET');
  if(scope==='embedded'){const host=fx.url+'isolated-host';await page.route(host,r=>r.fulfill({contentType:'text/html',body:`<iframe style="width:98vw;height:96vh" sandbox="allow-scripts" src="${fx.url}?presentation=embedded"></iframe>`}));await page.goto(host);board=await(await page.locator('iframe').elementHandle()).contentFrame();}else await page.goto(fx.url);
  const first=await initialRead;const firstBody=await first.body();const projected=kind==='active';const firstVersions=JSON.parse(firstBody).appearance.versions.length;assert.equal(firstVersions,projected?(scope==='embedded'?0:1):24);
  const selected=id=>board.waitForFunction(id=>document.querySelector('[data-look-list]')?.value===id,id);await selected(initial);
  const isConfig=r=>new URL(r.url()).pathname==='/api/config' && r.request().method()==='GET';
  async function activateWindow(){const response=page.waitForResponse(isConfig);if(scope==='embedded')await page.evaluate(()=>document.querySelector('iframe').contentWindow.postMessage({magpie:1,event:'visibility',data:{visible:true}},'*'));else await board.evaluate(()=>window.dispatchEvent(new Event('focus')));return response;}
  // First wait for the startup readback, including the default preset that exists before the read.
  if(initial==='default') {await activate('synthetic:1');await activateWindow();await selected('synthetic:1');}
  let totalBytes=0;
  for(let i=0;i<10;i++){const response=await activateWindow();assert.equal(response.status(),kind==='base'?200:204);if(response.status()===200){const raw=await response.body();assert.equal(JSON.parse(raw).appearance.versions.length,24);totalBytes+=raw.length;}}
  await activate('synthetic:24');const changed=await activateWindow();assert.equal(changed.status(),200);const j=await changed.json();assert.equal(j.appearance.versions.length,projected?1:24);await selected('synthetic:24');
  if(projected){
   const intercept=r=>{const u=new URL(r.request().url());return u.searchParams.get('view')==='board'?r.continue():r.fulfill({status:503,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/json'},body:'{}'});};
   await page.route('**/api/config?**',intercept);
   const failed=page.waitForResponse(r=>isConfig(r) && r.status()===503);await board.getByRole('button',{name:'设置',exact:true}).click();await failed;
   await board.waitForFunction(()=>document.querySelector('#announce')?.textContent?.includes('重新打开') || document.querySelector('[aria-live]')?.textContent?.includes('重新打开'));
   assert.equal(await board.locator('#vane-options').evaluate(el=>el.open),false);await page.unroute('**/api/config?**',intercept);
  }
  const openResponse=page.waitForResponse(r=>isConfig(r) && !new URL(r.url()).searchParams.has('knownGeneration') && !new URL(r.url()).searchParams.has('view')); await board.getByRole('button',{name:'设置',exact:true}).click();const opened=await openResponse;assert.equal(opened.status(),200);assert.equal((await opened.json()).appearance.versions.length,24);
  await board.getByRole('tab',{name:'外观方案',exact:true}).click();await board.locator('[data-look-id="synthetic:24"]').click();const list=board.locator('[data-look-list]');assert.equal(await list.locator('option').count(),24);assert.equal(await list.inputValue(),'synthetic:24');
  await board.getByRole('button',{name:'返回看板',exact:true}).click();await board.waitForFunction(()=>!document.querySelector('#vane-options').open);if(projected)await board.waitForFunction(()=>document.querySelector('[data-look-list]')?.options.length===1);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({kind,engine:engine.name(),scope,revisions:24,focused:10,initialBodyBytes:firstBody.length,initialVersions:firstVersions,updatedBodyBytes:(await changed.body()).length,failedEditorReadRetried:projected,unchangedResponseBodyBytes:totalBytes,updatedRevision:24,visibleVersions:24}));
 }finally{await browser?.close();fx.stop();}
}
(async()=>{for(const engine of [chromium,webkit])for(const scope of ['standalone','embedded'])await trial(engine,scope)})().catch(e=>{console.error(e);process.exitCode=1});
