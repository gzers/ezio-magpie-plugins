const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function run(engine, width, height) {
  const fixture = await serve(['gemini-web']);
  const browser = await engine.launch();
  const time = new Date().toISOString();
  const sample = { time, agent: 'codex', provider: 'gemini-web', model: 'example' };
  const record = { ...sample, id: 200, done: true, ms: 33030, status: 502,
    order: [{id:'seat', kind:'account', provider:sample.provider, name:'Gemini Web', model:sample.model}],
    tries: Array.from({length:7},()=>({id:'seat', model:sample.model, status:502, ms:1, done:true, start:time})) };
  fixture.fake.keepTrace(false);
  fixture.fake.publish([], [record]);
  const embedded = width === 950;
  const host = await browser.newPage({viewport:{width,height},colorScheme:embedded ? 'light' : 'dark',reducedMotion:embedded ? 'reduce' : 'no-preference'});
  const errors = [];
  host.on('pageerror', error=>errors.push(error.message));
  host.setDefaultTimeout(10000);
  try {
    if (embedded) await host.setContent(`<iframe style="position:fixed;inset:0;border:none;width:100%;height:100%" sandbox="allow-scripts" src="${fixture.url}?presentation=embedded"></iframe>`);
    else await host.goto(fixture.url);
    const page = embedded ? host.frames()[1] : host;
    const providers = page.locator('#providers .node-card');
    const selected = providers.filter({hasText:/Gemini Web|gemini-web/});
    await selected.first().click();
    const node = await selected.getAttribute('data-node');
    await page.locator('#inspector [data-record="5k"]').click();
    const attempts = page.locator('#trace-detail .ir-attempt');
    await attempts.nth(6).waitFor();
    fixture.fake.publish([{...sample, id:'5k', phase:'done', status:502, attempt:7}], [record]);
    await page.waitForFunction(()=>document.getElementById('live-metric-value').textContent==='0');
    const snapshot = () => page.evaluate(()=>({
      total:document.getElementById('hub-sub').textContent,
      cards:document.getElementById('providers').childElementCount,
      gemini:[...document.querySelectorAll('#providers .node-title')].filter(title=>title.textContent==='Gemini Web').length,
      attempts:document.querySelectorAll('#trace-detail .ir-attempt').length,
    }));
    const start=await snapshot();
    for(let index=0;index<42;index++) await attempts.nth(index%7).evaluate(button=>button.click());
    const after=await snapshot();
    assert.equal(start.gemini,1);
    assert.equal(after.gemini,1);
    assert.equal(after.attempts,7);
    assert.equal(after.cards,4);
    assert.match(after.total,/4 个渠道/);
    await page.locator('[data-replay=start]').click();
    await page.locator('.ui-notification').getByText(/开始回放/).waitFor();
    await page.locator('[data-replay=stop]').click();
    await page.locator('.ui-notification').getByText(/回放已结束/).waitFor();
    assert.equal((await snapshot()).gemini,1);
    await host.keyboard.press('Escape');
    await host.keyboard.press('Escape');
    await selected.waitFor({state:'detached'});
    // The base edge and selected overlay can both be present for the last
    // layout frame. Wait until neither remains rather than selecting one.
    await page.waitForFunction(id => !document.querySelector('[data-edge="' + id + '"], [data-record-edge="' + id + '"]'), node);
    const closed=await snapshot();
    assert.equal(closed.gemini,0);
    assert.equal(closed.cards,3);
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,JSON.stringify({start,after,closed}));
  } finally {await browser.close();fixture.stop();}
}
(async()=>{
  for (const engine of [chromium,webkit]) {
    await run(engine,950,740);
    await run(engine,540,960);
  }
})().catch(error=>{console.error(error);process.exitCode=1});
