// Exercise the host visibility boundary and capture only the displayed SVG image.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const testDir=require('node:path').resolve('plugins/page-vane/tests');const serve = require(testDir+'/serve-fixture.cjs');
const custom = require(testDir+'/soak-effects.cjs');

async function check(engine) {
  const fixture = await serve([],900,process.argv[2]);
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
      const second=await page.screenshot();
      if (await board.locator('[data-look-list]').inputValue()===versions[0].id) {
        const fs=require('node:fs'),dir=process.env.LAB+'/results/'+engine.name()+'-'+require('node:path').basename(process.argv[2]);
        fs.writeFileSync(dir+'-static-a.png',first);fs.writeFileSync(dir+'-static-b.png',second);
      }
      return !first.equals(second);
    }
    assert.equal(await visiblyMoves(), false, 'A static SVG stays visually still');
    for (const version of versions.slice(1)) {
      await select(version.id);
      await notify(true);
      await waitSelected(version.id);
      assert.equal(await visiblyMoves(), true, `${version.profileId} moves with zero requests`);
      await notify(false);
      await board.locator('#chart[data-motion="off"]').waitFor({ state: 'attached' });
      await notify(true);
      await board.locator('#chart[data-motion="on"]').waitFor({ state: 'attached' });
      assert.equal(await visiblyMoves(), true, `${version.profileId} resumes after the host becomes visible`);
    }
    await captureStyle.evaluate(style => style.remove());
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
      const card = board.locator(`[data-look-id="${version.id}"]`);
      await card.hover();
      await card.click();
      await board.locator('.vane-look-sample img[src]').waitFor();
      await board.getByRole('button', { name: '返回看板', exact: true }).click();
      await board.waitForFunction(() => !document.querySelector('[data-look-grid] canvas,.look-play,.vane-look-sample img[src]'));
      assert.equal(await board.locator('canvas').count(), before);
    }
    assert.deepEqual(errors, []);
    console.log(`${engine.name()} ${browser.version()} · static, independent and managed SVG, host hide/show, ${cycles} theme, appearance and gallery cycles: passed`);
  } finally { await browser?.close(); fixture.stop(); }
}
(async () => { for (const engine of [chromium, webkit]) await check(engine); })().catch(error => { console.error(error); process.exitCode = 1; });
