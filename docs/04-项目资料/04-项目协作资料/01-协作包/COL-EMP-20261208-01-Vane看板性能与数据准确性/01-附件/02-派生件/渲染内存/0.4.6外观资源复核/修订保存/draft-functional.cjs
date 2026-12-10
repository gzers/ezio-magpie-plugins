'use strict';
const assert=require('node:assert/strict');const path=require('node:path');
const {chromium,webkit}=require(process.env.PLAYWRIGHT_MODULE);const tests=path.resolve('plugins/page-vane/tests');
const serve=require(path.join(tests,'serve-fixture.cjs'));const [source,kind]=process.argv.slice(2);
async function trial(engine,scope){
  const fx=await serve([],900,source);let browser;
  try{
    const html=await(await fetch(fx.url)).text();const headers={'X-Vane-Key':/name="vane-api" content="([^"]+)"/.exec(html)[1],'Content-Type':'application/json'};
    const url=fx.url+'api/config?scope='+scope;const read=async()=>await(await fetch(url,{headers})).json();
    const versions=Array.from({length:24},(_,i)=>{const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><title>${i}</title><circle cx="20" cy="20" r="10"/></svg>`;return {id:`synthetic:${i+1}`,profileId:'synthetic',revision:i+1,name:'动画测试',effect:{name:'s.svg',svg},settings:{},tokens:{}};});
    const seed=await fetch(url,{headers,method:'POST',body:JSON.stringify({generation:(await read()).generation,appearance:{active:'synthetic:24',versions}})});assert(seed.ok,await seed.text());const initial=await read();
    browser=await engine.launch();const page=await browser.newPage({viewport:{width:960,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{const clone=window.structuredClone;window.fullCatalogClones=0;window.structuredClone=function(value,...args){if(value?.versions?.some?.(v=>v.id==='builtin-stars'))window.fullCatalogClones++;return clone.call(window,value,...args);};});
    let board=page.mainFrame();if(scope==='embedded'){const host=fx.url+'fixture-host';await page.route(host,r=>r.fulfill({contentType:'text/html',body:`<iframe style="width:96vw;height:95vh" sandbox="allow-scripts" src="${fx.url}?presentation=embedded"></iframe>`}));await page.goto(host);board=await(await page.locator('iframe').elementHandle()).contentFrame();}else await page.goto(fx.url);
    const button=name=>board.getByRole('button',{name,exact:true});const selected=id=>board.waitForFunction(id=>document.querySelector('[data-look-list]')?.value===id,id);await selected('synthetic:24');
    await button('设置').click();await button('返回看板').click();await board.waitForFunction(()=>!document.querySelector('#vane-options').open);assert.equal((await read()).generation,initial.generation);
    await button('设置').click();await board.getByRole('tab',{name:'外观方案',exact:true}).click();await board.locator('[data-look-id="synthetic:24"]').click();await board.getByRole('spinbutton',{name:'动画速度倍率'}).fill('1.25');
    const p=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/config');await button('保存新版本').click();const saved=await p;assert(saved.ok(),await saved.text());const changes=saved.request().postDataJSON().appearance;assert.equal(changes.versions.length,1);assert.equal(changes.versions[0].revision,25);await board.locator('[data-look-status]').getByText(/已保存/).waitFor({state:'attached'});await button('返回看板').click();await board.waitForFunction(()=>!document.querySelector('#vane-options').open);const after=await read();assert.deepEqual(after.appearance.versions.slice(0,24),initial.appearance.versions);assert.equal(after.appearance.active,'synthetic:25');assert.equal(after.appearance.versions[24].settings.motionScale,1.25);
    const fullCatalogClones=await board.evaluate(()=>window.fullCatalogClones);assert(kind==='base'?fullCatalogClones>0:fullCatalogClones===0);assert.deepEqual(errors,[]);console.log(JSON.stringify({engine:engine.name(),scope,kind,fullCatalogClones,stored:after.appearance.versions.length,sent:changes.versions.length}));
  }finally{await browser?.close();fx.stop();}
}
(async()=>{for(const engine of [chromium,webkit])for(const scope of ['embedded','standalone'])await trial(engine,scope);})().catch(e=>{console.error(e);process.exitCode=1;});
