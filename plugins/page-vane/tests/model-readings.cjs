const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function check(engine) {
  const fixture = await serve();
  const browser = await engine.launch();
  try {
    fixture.fake.loadModels();
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(fixture.url);
    const card = name => page.locator('#providers .node-card').filter({ has: page.locator('.node-title', { hasText: name }) });
    await card('river').locator('.model-speed').getByText('104', { exact: false }).waitFor();
    for (const [channel, model, speed, more] of [['brook', 'Sonnet', 64, ''], ['lake', 'deepseek-v4.1-flash', 181, '+1'], ['river', 'GPT-6.2 Astra', 104, '+2']]) {
      const node = card(channel);
      assert.equal(await node.locator('.model-name').textContent(), model);
      assert.match(await node.locator('.model-speed').textContent(), new RegExp(`${speed} tok/s`));
      if (more) assert.ok((await node.locator('.model-more').textContent()).startsWith(more));
      else assert.equal(await node.locator('.model-more').count(), 0);
    }
    const order = () => page.locator('#providers .node-card:not([inert])').evaluateAll(cards => cards.map(card => card.dataset.node));
    const before = await order();
    await card('river').click();
    assert.deepEqual(await order(), before);
    assert.equal(await page.locator('#provider-models .model-reading').count(), 3);
    assert.equal(await page.locator('#provider-models .model-detail-head strong').textContent(), '已测 186 tok/s');
    assert.match(await page.locator('#provider-models .model-detail-head').textContent(), /1 等待/);
    await page.keyboard.press('Escape');
    for (const [width, height] of [[1100,760],[540,960],[390,844],[900,420],[280,700],[1080,1920]]) {
      await page.setViewportSize({ width, height });
      const result = await page.evaluate(() => {
        const client = document.querySelector('#clients .node-value');
        const provider = document.querySelector('#providers .model-speed');
        const font = node => { const s = getComputedStyle(node); return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight]; };
        const toolbar = document.querySelector('.controls').getBoundingClientRect();
        return { fonts: [font(client),font(provider)], fits: document.documentElement.scrollHeight <= innerHeight && toolbar.right <= innerWidth };
      });
      assert.deepEqual(result.fonts[0], result.fonts[1]);
      assert.ok(result.fits);
    }
    await page.setViewportSize({ width: 1100, height: 760 });
    if (await page.locator('#fullscreen').isEnabled()) {
      await page.locator('#fullscreen').click();
      await page.waitForFunction(() => Boolean(document.fullscreenElement));
      await page.locator('#fullscreen').click();
      await page.waitForFunction(() => !document.fullscreenElement);
    }
    fixture.fake.event(3, 'dropped');
    await card('river').locator('.model-speed').getByText('48', { exact: false }).waitFor();
    assert.equal(await card('river').locator('.model-name').textContent(), 'GPT-6.2 Astra');
    fixture.fake.setOnline(false);
    await page.waitForFunction(() => !document.querySelector('#providers [data-live-models]'));
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'single/multiple model projection, shared live sampling, stable ordering, detail, viewport, fullscreen, dropped and offline passed');
  } finally { await browser.close(); fixture.stop(); }
}
(async () => { for (const engine of [chromium, webkit]) await check(engine); })().catch(error => { console.error(error); process.exitCode = 1; });
