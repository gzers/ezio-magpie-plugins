// Exercise the host visibility boundary and capture only the displayed SVG image.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
const custom = require('./soak-effects.cjs');

async function check(engine) {
  const fixture = await serve([], 900, process.env.VANE_PACKAGE);
  let browser;
  try {
    const html = await (await fetch(fixture.url)).text();
    const key = /name="vane-api" content="([^"]+)"/.exec(html)[1];
    const headers = { 'X-Vane-Key': key, 'Content-Type': 'application/json' };
    const endpoint = `${fixture.url}api/config?scope=embedded`;
    const versions = ['fixture-static', 'fixture-independent', 'fixture-managed'].map(custom);
    const config = async () => (await fetch(endpoint, { headers })).json();
    async function select(active, versions = []) {
      const { generation } = await config();
      const applied = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ generation, appearance: { active, versions } }) });
      assert.ok(applied.ok, await applied.text());
    }
    await select(versions[0].id, versions);
    browser = await engine.launch();
    const page = await browser.newPage({ viewport: { width: 960, height: 720 }, reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const host = fixture.url + 'appearance-host';
    await page.route(host, route => route.fulfill({ contentType: 'text/html', body:
      `<style>*{margin:0}iframe{width:100vw;height:100vh;border:0}</style><iframe sandbox="allow-scripts" src="${fixture.url}?presentation=embedded"></iframe>` }));
    await page.goto(host);
    const board = await (await page.locator('iframe').elementHandle()).contentFrame();
    const notify = visible => page.evaluate(value => document.querySelector('iframe').contentWindow.postMessage(
      { magpie: 1, event: 'visibility', data: { visible: value } }, '*'), visible);
    const waitSelected = id => board.waitForFunction(id => document.querySelector('[data-look-list]').value === id, id);
    await waitSelected(versions[0].id);
    const image = board.locator('#vane-effect-backdrop img:not([hidden])');
    const captureStyle = await board.addStyleTag({ content: `
      body * { visibility: hidden !important }
      #vane-effect-backdrop, #vane-effect-backdrop img { visibility: visible !important; opacity: 1 }
      #vane-effect-backdrop { z-index: 999; background: #030710 }
    ` });
    async function visiblyMoves() {
      await image.evaluate(img => img.decode());
      const first = await page.screenshot();
      await delay(630);
      return !first.equals(await page.screenshot());
    }
    assert.equal(await visiblyMoves(), false, 'A static SVG stays visually still');
    for (const version of versions.slice(1)) {
      await select(version.id);
      await notify(true);
      await waitSelected(version.id);
      assert.equal(await visiblyMoves(), true, `${version.profileId} moves with zero requests`);
      await notify(false);
      await board.locator('#chart[data-motion="off"]').waitFor({ state: 'attached' });
      assert.equal(await visiblyMoves(), false, `${version.profileId} stops while the sidebar is hidden`);
      await notify(true);
      await board.locator('#chart[data-motion="on"]').waitFor({ state: 'attached' });
      assert.equal(await visiblyMoves(), true, `${version.profileId} resumes after the host becomes visible`);
    }
    await captureStyle.evaluate(style => style.remove());
    await board.getByRole('button', { name: '设置', exact: true }).click();
    await board.locator('[data-tab=appearance]').click();
    const cases = [['profile', versions[1].id], ['background', 'default'], ['background', 'builtin-stars'],
      ['background', 'builtin-ocean'], ['bird', 'paper'], ['bird', 'avengers'], ['nodes', 'prism']];
    for (const [category, id] of cases) {
      await board.locator(`button[data-category="${category}"]`).click();
      await board.locator(`[data-look-id="${id}"]`).click();
      const playing = () => board.waitForFunction(category => {
        const stage = document.querySelector('.combo-stage .is-playing');
        return pageVisible() && stage && (category === 'bird' ? !!vaneBirdMotion.previewGate : !!stage.querySelector('.look-play'));
      }, category);
      await playing();
      await notify(false);
      await board.waitForFunction(() => !pageVisible() && !document.querySelector('.is-playing,.look-play') && !vaneBirdMotion.previewGate);
      assert(await board.locator('#vane-looks[data-drawer=preview]').isVisible());
      await notify(true);
      await playing();
      await board.locator('.combo-close').click();
      await board.waitForFunction(() => !document.querySelector('.look-play') && !vaneBirdMotion.previewGate);
      assert.equal(await board.locator('.mini-hub .avengers-player').count(), 0);
    }
    // Host visibility can change while the settings dialog remains open.
    // A hidden backup tab must not poll the service or forget dirty fields.
    const requests = [];
    page.on('request', r => {
      if (new URL(r.url()).pathname.endsWith('/api/webdav') && r.method() !== 'OPTIONS') requests.push(r.method());
    });
    const nextStatus = () => page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/api/webdav') && r.request().method() === 'GET');
    await Promise.all([nextStatus(), board.locator('[data-tab=backup]').click()]);
    const account = board.locator('[name=davAccount]');
    await account.fill('synthetic-edit');
    await notify(false);
    await board.waitForFunction(() => !pageVisible());
    const beforeHidden = requests.length;
    await delay(3400);
    assert.equal(requests.length, beforeHidden);
    await Promise.all([nextStatus(), notify(true)]);
    assert.equal(await account.inputValue(), 'synthetic-edit');
    assert(requests.every(method => method === 'GET'));
    await board.getByRole('button', { name: '返回看板', exact: true }).click();
    await board.locator('#vane-options').waitFor({ state: 'hidden' });
    const closed = requests.length;
    const before = await board.locator('canvas').count();
    const cycles = 15;
    for (let i = 0; i < cycles; i++) {
      const version = versions[i % versions.length];
      await page.emulateMedia({ colorScheme: i % 2 ? 'light' : 'dark' });
      await select(version.id);
      await notify(true);
      await waitSelected(version.id);
      await board.getByRole('button', { name: '设置', exact: true }).click();
      await board.getByRole('tab', { name: '外观方案', exact: true }).click();
      await board.locator('button[data-category=profile]').click();
      const card = board.locator(`[data-look-id="${version.id}"]`);
      await card.hover();
      await card.click();
      await board.locator('.combo-stage .combo-effect[src]:not(.look-play)').waitFor({state:'attached'});
      await board.getByRole('button', { name: '返回看板', exact: true }).click();
      await board.waitForFunction(() => !document.querySelector('[data-look-grid] canvas,.look-play,.combo-stage .combo-effect[src]'));
      assert.equal(await board.locator('canvas').count(), before);
    }
    assert.equal(requests.length, closed, 'No background reads after closing the panel');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ engine: engine.name(), previews: cases.length, hiddenReads: 0, keptDraft: true }));
    console.log(`${engine.name()} ${browser.version()} · static, independent and managed SVG, host hide/show, ${cycles} theme, appearance and gallery cycles: passed`);
  } finally { await browser?.close(); fixture.stop(); }
}
(async () => { for (const engine of [chromium, webkit]) await check(engine); })().catch(error => { console.error(error); process.exitCode = 1; });
