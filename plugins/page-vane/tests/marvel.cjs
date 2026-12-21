'use strict';
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const assert = require('node:assert/strict');
const serve = require('./serve-fixture.cjs');
async function run(engine, embedded, narrow = false) {
  const fx = await serve([], 900, process.env.VANE_PACKAGE);
  const b = await engine.launch();
  try {
    const page = await b.newPage({
      viewport: narrow ? { width: 360, height: 800 } : { width: 1100, height: 840 },
      colorScheme: embedded ? 'light' : 'dark',
      reducedMotion: narrow ? 'reduce' : 'no-preference',
    });
    const errors = [],
      requests = [];
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => {
      errors.push(e.message);
      if (errors.length < 3) console.error(e.stack);
    });
    page.on('console', (m) => {
      if (m.text().includes('斗界')) console.error(m.text().slice(0, 200));
    });
    page.on('request', (r) => requests.push(new URL(r.url()).pathname));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(new URL(r.url()).pathname);
    });
    if (narrow)
      await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
          return kind.startsWith('webgl') ? null : get.call(this, kind, ...args);
        };
      });
    const host = fx.url + 'test-frame';
    if (embedded)
      await page.route(host, (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: `<style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe sandbox="allow-scripts allow-downloads" src="${fx.url}?presentation=embedded"></iframe>`,
        }),
      );
    const open = async () => {
      await page.goto(embedded ? host : fx.url);
      const f = embedded
        ? await (await page.locator('iframe').elementHandle()).contentFrame()
        : page.mainFrame();
      await f.waitForFunction(
        () =>
          !document.documentElement.hasAttribute('data-starting') &&
          document.documentElement.dataset.lookBird,
      );
      return f;
    };
    let f = await open();
    const click = (s) => f.locator(s).click();
    const enter = async () => {
      await click('#vane-settings-button');
      await click('[data-tab=appearance]');
      await click('button[data-category=profile]');
    };
    const back = async () => {
      await click('.vane-settings-back');
      await f.locator('#vane-options').waitFor({ state: 'hidden' });
    };
    const pose = () =>
      f.evaluate(() => [
        document.documentElement.dataset.lookBird,
        document.documentElement.dataset.lookNodes,
        document.querySelector('.stage-optics').dataset.liveEffect,
      ]);
    const world = ['avengers', 'glass', 'battleworld'];
    assert.deepEqual(await pose(), ['classic', 'glass', '']);
    assert.equal(requests.filter((s) => /marvel\/|battleworld\/(engine|sky|textures)/.test(s)).length, 0);
    await enter();
    const card = '[data-look-id=builtin-battleworld]';
    await click(card);
    await click('[data-choose]');
    await back();
    assert.deepEqual(await pose(), world);
    f = await open();
    await f.waitForFunction(() => vaneBattleworld.enabled);
    assert.deepEqual(await pose(), world);
    const d = '#vane-doujie-orbit';
    const hit = f.locator(d + ' .hit');
    const checkMap = async () => {
      const visible = await f.locator(d).evaluate((dialog) => {
        const canvas = dialog.querySelector('.planet');
        const sky = dialog.querySelector('.sky');
        return dialog.open && !!dialog.dataset.device && canvas.width > 0 && canvas.height > 0 && sky.naturalWidth > 0;
      });
      assert.ok(visible, 'Map canvas or sky was released during exploration');
    };
    const exerciseMap = async () => {
      await hit.click();
      await checkMap();
      const box = await hit.boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      for (const offset of [64, -32]) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + offset, y + 12, { steps: 4 });
        await page.mouse.up();
        await checkMap();
      }
    };
    await f.waitForFunction(() => document.querySelector('#vane-doujie-orbit').dataset.device);
    const device = await f.locator(d).getAttribute('data-device');
    if (narrow) assert.notEqual(device, 'gl');
    if (!narrow) {
      await f.locator('.hub .marvel-player').waitFor();
      const frame = await f.locator('.hub .marvel-player').getAttribute('data-frame');
      await f.waitForFunction(
        (n) => document.querySelector('.hub .marvel-player').dataset.frame !== n,
        frame,
      );
    } else assert.equal(requests.filter((s) => s.includes('/acting/marvel/')).length, 0);
    const shot = async (name) => {
      if (process.env.VANE_SHOTS)
        await page.screenshot({
          path: `${process.env.VANE_SHOTS}/${engine.name()}-${embedded ? 'embed' : narrow ? 'small' : 'web'}-${name}.png`,
        });
    };
    await page.waitForTimeout(2600);
    await shot('board');
    if (!narrow) {
      const row = {
        id: 'av1',
        route_id: 14005,
        agent: 'codex',
        model: 'fixture',
        time: new Date().toISOString(),
        provider: 'brook',
        attempt: 1,
      };
      const publish = (phase, extra = {}) => fx.fake.publish([{ ...row, phase, ...extra }]);
      publish('responding');
      await f.waitForFunction(() => logicalFlows.some((r) => r.returning));
      await f.locator('.hub .marvel-player[data-form=fantastic]').waitFor({ timeout: 23000 });
      await shot('active');
      publish('attempt_done', { status: 429 });
      await f.waitForFunction(() => document.querySelector('#vane-doujie-orbit').dataset.phase === '429');
      publish('attempt', { attempt: 2, provider: 'lake' });
      await f.waitForFunction(() => document.querySelector('#vane-doujie-orbit').dataset.phase === 'reroute');
      publish('done', { attempt: 2, provider: 'lake', status: 200 });
      await f.waitForFunction(() => activityRows.size === 0);
    }
    await click('#explore-battleworld');
    await f.locator(d).waitFor();
    await exerciseMap();
    await click(d + ' [data-zoom="1"]');
    await shot('orbit');
    await click(d + ' .cancel');
    assert.equal(await f.evaluate(() => vaneBattleworld.snapshot().zoom), 1);
    await click('#explore-battleworld');
    for (const type of ['pointercancel', 'lostpointercapture']) {
      await hit.evaluate((target, eventType) => {
        target.addEventListener('pointerdown', (event) => {
          target.dispatchEvent(new PointerEvent(eventType, { pointerId: event.pointerId }));
        }, { once: true });
      }, type);
      await hit.click();
      await checkMap();
    }
    const originalOrbit = await f.evaluate(() => vaneBattleworld.snapshot().orb);
    await exerciseMap();
    await click(d + ' [data-zoom="1"]');
    await click(d + ' .switch');
    assert.ok(await f.evaluate(() => vaneBattleworld.snapshot().zoom > 1));
    assert.notDeepEqual(await f.evaluate(() => vaneBattleworld.snapshot().orb), originalOrbit);
    await enter();
    await click('button[data-category=background]');
    await click(card);
    await click('[data-explore-world]');
    await exerciseMap();
    await click(d + ' .switch');
    await click('.combo-close');
    await click('button[data-category=profile]');
    await click('[data-look-id=default]');
    await click('[data-choose]');
    await back();
    assert.deepEqual(await pose(), ['classic', 'glass', '']);
    assert.equal(await f.locator('.marvel-player').count(), 0);
    assert.equal(await f.locator('#explore-battleworld').isVisible(), false);
    await f.waitForFunction(() => !document.querySelector('#vane-doujie-orbit').dataset.device);
    await enter();
    await click(card);
    await click('[data-choose]');
    await back();
    await f.waitForFunction(() => document.querySelector('#vane-doujie-orbit').dataset.device);
    await click('#explore-battleworld');
    await exerciseMap();
    await click(d + ' .city-toggle');
    assert.ok((await f.locator('#vane-world-atlas [data-city]').count()) >= 40);
    await page.keyboard.press('Escape');
    await click(d + ' .cancel');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ engine: engine.name(), embedded, narrow, device, passed: true }));
  } finally {
    await b.close();
    await fx.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit])
    for (const [embed, small] of [
      [false, false],
      [true, false],
      [false, true],
    ])
      await run(engine, embed, small);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
