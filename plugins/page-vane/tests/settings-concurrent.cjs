'use strict';
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function verify(engine) {
  const fx = await serve([]);
  const browser = await engine.launch();
  const errors = [];
  try {
    const key = (await (await fetch(fx.url)).text()).match(/name="vane-api" content="([^"]+)"/)[1];
    const read = (scope) =>
      fetch(`${fx.url}api/config?scope=${scope}`, { headers: { 'X-Vane-Key': key } }).then((r) => r.json());
    const active = (cfg) => cfg.appearance.versions.find((row) => row.id === cfg.appearance.active);
    async function entry(embedded) {
      const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
      page.setDefaultTimeout(7000);
      page.on('pageerror', (e) => errors.push(e.message));
      if (embedded)
        await page.route(fx.url + 'host', (r) =>
          r.fulfill({
            contentType: 'text/html',
            body: `<iframe style="width:1080px;height:740px" sandbox="allow-scripts allow-downloads" src="${fx.url}?presentation=embedded"></iframe>`,
          }),
        );
      await page.goto(fx.url + (embedded ? 'host' : ''));
      const board = embedded ? page.frames()[1] : page.mainFrame();
      const el = (s) => board.locator(s);
      return {
        page,
        board,
        el,
        async open() {
          await el('#vane-settings-button').click();
          await el('[data-tab=appearance]').click();
          await el('.look-card').first().waitFor();
        },
        async choose(kind, name) {
          await el(`button[data-category=${kind}]`).click();
          await el(`[data-look-id=${name}]`).click();
          await el('[data-choose]').click();
        },
        async close(esc = false) {
          if (esc) await page.keyboard.press('Escape');
          else await el('.vane-settings-back').click();
          await el('#vane-options').waitFor({ state: 'hidden' });
        },
      };
    }
    const a = await entry(true),
      b = await entry(false);
    await a.open();
    await b.open();
    await b.choose('nodes', 'wing');
    await b.close();
    await a.choose('bird', 'paper');
    await a.close(true);
    assert.equal(active(await read('embedded')).bird, 'paper');
    assert.equal(active(await read('standalone')).nodes, 'wing');
    await a.open();
    await b.open();
    await a.choose('nodes', 'mist');
    await a.close();
    await b.choose('bird', 'frog');
    await b.close();
    const embedded = active(await read('embedded')),
      standalone = active(await read('standalone'));
    assert.equal(embedded.nodes, 'mist');
    assert.equal(embedded.bird, 'paper');
    assert.equal(standalone.nodes, 'wing');
    assert.equal(standalone.bird, 'frog');
    await a.open();
    await a.el('label:has(input[name=appearanceScope][value=standalone])').click();
    await a.el('input[name=appearanceScope][value=standalone]:checked').waitFor({ state: 'attached' });
    await a.choose('nodes', 'glow');
    await a.el('label:has(input[name=appearanceScope][value=embedded])').click();
    await a.el('input[name=appearanceScope][value=embedded]:checked').waitFor({ state: 'attached' });
    await a.choose('nodes', 'prism');
    await a.close();
    assert.equal(active(await read('standalone')).nodes, 'glow');
    assert.equal(active(await read('embedded')).nodes, 'prism');
    const prior = await read('standalone');
    let writes = 0;
    await b.open();
    await b.choose('nodes', 'bare');
    await b.page.route('**/api/config?**', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      writes++;
      const result = await route.fetch();
      assert.equal(result.status(), 200);
      await route.abort('failed');
    });
    await b.close();
    assert.equal(writes, 1);
    const saved = await read('standalone');
    assert.equal(active(saved).nodes, 'bare');
    assert.equal(saved.appearance.versions.length, prior.appearance.versions.length + 1);
    await b.page.unroute('**/api/config?**');
    const other = await entry(false);
    await b.open();
    await other.open();
    await other.choose('nodes', 'wing');
    await b.choose('nodes', 'glow');
    await b.close();
    await other.el('.vane-settings-back').click();
    await other.el('[data-action=refresh]').waitFor();
    assert(await other.el('#vane-options').isVisible());
    assert.equal(active(await read('standalone')).nodes, 'glow');
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'both orders, Esc, switch, lost response, conflict + draft passed');
  } finally {
    await browser.close();
    fx.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await verify(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
