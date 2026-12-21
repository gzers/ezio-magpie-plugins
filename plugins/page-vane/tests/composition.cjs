'use strict';

const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

const backgrounds = ['default', 'builtin-reflection', 'builtin-wave', 'builtin-halo', 'builtin-stars', 'builtin-ocean', 'builtin-battleworld'];
const figures = ['classic', 'spirit', 'paper', 'frog', 'avengers'];
const materials = ['glass', 'glow', 'bare', 'wing', 'mist', 'prism'];

async function verify(engine, viewport, colorScheme) {
  const fixture = await serve();
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport, colorScheme });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400 && !new URL(response.url()).pathname.startsWith('/api/')) errors.push(new URL(response.url()).pathname);
    });
    const host = fixture.url + 'composition-host';
    await page.route(host, route => route.fulfill({ contentType: 'text/html', body:
      `<style>body{margin:0}iframe{width:100vw;height:100vh;border:0;display:block}</style><iframe sandbox="allow-scripts allow-downloads" src="${fixture.url}?presentation=embedded"></iframe>` }));
    await page.goto(host);
    const board = await (await page.locator('iframe').elementHandle()).contentFrame();
    const l = selector => board.locator(selector);
    const category = value => l(`button[data-category=${value}]`).click();
    const card = value => l(`[data-look-id=${value}]`);
    const open = async () => {
      await board.getByRole('button', { name: '设置', exact: true }).click();
      await l('[data-tab=appearance]').click();
      await l('.look-card').first().waitFor();
    };
    const back = async () => {
      await l('.vane-settings-back').click();
      await l('#vane-options').waitFor({ state: 'hidden' });
    };
    const live = () => board.evaluate(() => [document.documentElement.dataset.lookBird, document.documentElement.dataset.lookNodes,
      document.querySelector('.stage-optics').dataset.liveEffect]);
    await open();
    assert.equal(await l('.look-card').count(), backgrounds.length);
    await category('background');
    assert.equal(await l('.look-card').count(), backgrounds.length);
    for (const id of backgrounds) {
      await card(id).click();
      assert.equal(await l('.combo-stage .mini-hub').count(), 0);
      await l('.combo-stage .bird-view').click();
      assert.equal(await l('.combo-stage .mini-hub').count(), 1);
      await l('.combo-stage .bird-view').click();
      const action = l('[data-choose]');
      const buttonBounds = await action.boundingBox();
      assert(buttonBounds && buttonBounds.y + buttonBounds.height <= viewport.height);
      assert.equal(await l('[data-sea-bit]').count(), id === 'builtin-ocean' ? 2 : 0);
      await l('.combo-close').click();
      assert.equal(await l('.look-play').count(), 0);
    }

    await card('builtin-ocean').click();
    await l('[data-bg-factor=speed] input[type=number]').fill('0.7');
    await l('[data-sea-bit="1"]').check();
    await l('[data-choose]').click();
    assert.equal((await live())[2], 'ocean');
    await l('[data-undo]').click();
    assert.equal((await live())[2], '');
    await card('builtin-ocean').click();
    await l('[data-sea-bit="2"]').check();
    await l('[data-choose]').click();
    await category('bird');
    assert.equal(await l('.look-card').count(), figures.length);
    for (const id of figures) {
      await card(id).click();
      assert.equal(await l('.figure-stills button').count(), 4);
      await l('[data-pose-view=rules]').click();
      assert.equal(await l('.pose-row').count(), 4);
      await l('.combo-close').click();
    }
    await card('paper').click();
    await l('[data-pose-view=rules]').click();
    await l('[data-pose-all]').click();
    assert(await l('[data-unused-actions]').isVisible());
    await l('[data-pose-reset]').click();
    assert.equal(await l('[data-idle-action][aria-pressed=true]').count(), 3);
    await l('[data-all-actions]').click();
    assert.equal(await l('[data-idle-action][aria-pressed=true]').count(), 4);
    await l('[data-frequency=high]').click();
    await l('[data-busy-actions]').uncheck();
    assert.equal(await l('[data-switch-mode=complete]').getAttribute('aria-pressed'), 'true');
    for (const mode of ['instant', 'complete', 'natural']) {
      await l(`[data-switch-mode=${mode}]`).click();
      assert.equal(await l(`[data-switch-mode=${mode}]`).getAttribute('aria-pressed'), 'true');
      await l('[data-pose-sequence]').click();
      assert.equal(await l('[data-pose-sequence]').getAttribute('aria-pressed'), 'true');
      await l('[data-pose-sequence]').click();
    }
    await l('[data-choose]').click();
    await category('nodes');
    assert.equal(await l('.look-card').count(), 6);
    for (const id of materials) {
      await card(id).click();
      if (id !== 'bare') await l('[data-factor=speed]').waitFor();
      assert.equal(await l('.node-tuning:not([hidden]) [data-factor]').count(), id === 'bare' ? 0 : 4, id);
      await l('.combo-close').click();
    }
    await card('prism').click();
    await l('[data-load="3"]').click();
    assert.match(await l('.node-level').innerText(), /1\.72×.*1\.49×/);
    await l('[data-factor=speed] input[type=number]').fill('1.2');
    await l('[data-choose]').click();
    await back();
    assert.deepEqual(await live(), ['paper','prism','ocean']);
    await Promise.all([page.waitForEvent('framenavigated', frame => frame === board),
      board.evaluate(() => setTimeout(() => location.reload(), 0))]);
    await board.waitForFunction(() => !document.documentElement.hasAttribute('data-starting'));
    await board.waitForFunction(() => document.documentElement.dataset.lookBird === 'paper');
    assert.deepEqual(await live(), ['paper','prism','ocean']);
    const rules = await board.evaluate(() => vaneBirdMotion.liveState().rules);
    assert.equal(rules.frequency, 'high');
    assert.equal(rules.busyActions, false);
    assert.equal(rules.switchMode, 'natural');
    assert.equal(rules.fullResult, undefined);
    assert.equal(rules.idleActions.length, 4);
    await open();
    await category('background');
    await card('builtin-ocean').click();
    assert(await l('[data-sea-bit="2"]').isChecked());
    assert(!(await l('[data-sea-bit="1"]').isChecked()));
    await l('.combo-close').click();
    await l('label:has(input[name=appearanceScope][value=standalone])').click();
    await board.waitForFunction(() => document.documentElement.dataset.lookBird === 'classic');
    assert.deepEqual(await live(), ['classic','glass','']);
    await category('background');
    await card('builtin-halo').click();
    await l('[data-choose]').click();
    await back();
    assert.deepEqual(await live(), ['paper','prism','ocean']);
    const side = await browser.newPage({ viewport, colorScheme });
    await side.goto(fixture.url);
    await side.waitForFunction(() => !document.documentElement.hasAttribute('data-starting'));
    assert.deepEqual(await side.evaluate(() => [document.documentElement.dataset.lookBird, document.documentElement.dataset.lookNodes,
      document.querySelector('.stage-optics').dataset.liveEffect]), ['classic','glass','halo']);
    assert.deepEqual(errors, []);
    console.log(engine.name(), viewport, 'seven backgrounds, five figures, four groups, six nodes, undo, save, split readback');
  } finally {
    await browser.close();
    fixture.stop();
  }
}

(async () => {
  await verify(chromium, { width: 1100, height: 760 }, 'dark');
  await verify(webkit, { width: 360, height: 700 }, 'light');
})().catch(error => { console.error(error); process.exitCode = 1; });
