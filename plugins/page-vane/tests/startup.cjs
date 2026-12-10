const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const serve = require('./serve-fixture.cjs');

async function check(browser, url, embedded, reducedMotion) {
  const page = await browser.newPage({ reducedMotion });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let fail = true;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.route('**/api/config?*', async route => {
      await gate;
      if (fail) await route.fulfill({ status: 503, body: '{}' });
      else await route.continue();
    });
    await page.addInitScript(() => {
      window.earlyFlights = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        if (this.matches('.hub') && document.documentElement.hasAttribute('data-starting')) window.earlyFlights++;
        return animate.apply(this, args);
      };
    });
    let target = page;
    if (embedded) {
      await page.setContent(`<iframe title="Vane" src="${url}?presentation=embedded"></iframe>`);
      target = page.frames().find(frame => frame.parentFrame());
    } else await page.goto(url);
    const mark = target.locator('[data-plugin-startup] .startup-mark');
    await mark.waitFor();
    assert.equal(await target.locator('[data-plugin-startup] img').evaluate(img => getComputedStyle(img).animationName), reducedMotion === 'reduce' ? 'none' : 'loader-lift');
    assert.equal(await target.locator('#hub-arrival-ring').evaluate(r => r.hidden), true);
    release();
    const retry = target.getByRole('link', { name: '重试' });
    await retry.waitFor();
    assert.equal(await mark.isHidden(), true);
    fail = false;
    await retry.click();
    await target.locator('#vane-settings-button').waitFor();
    assert.equal(await target.locator('[data-plugin-startup]').isHidden(), true);
    await target.locator('#vane-settings-button').click();
    await target.locator('dialog[open]').first().waitFor();
    await target.getByRole('tab', { name: '外观方案' }).click();
    await page.keyboard.press('Escape');
    assert.equal(await target.locator('[data-plugin-startup]').isHidden(), true);
    assert.equal(await target.evaluate(() => window.earlyFlights), 0);
    await target.evaluate(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    assert(await target.locator('[data-plugin-startup]').isHidden());
    assert.deepEqual(errors, []);
    console.log(embedded ? 'embedded' : 'standalone', reducedMotion, 'delay, hidden entrance, failure, retry, settings passed');
  } finally { release(); await page.close(); }
}

async function fastAndTimeout(browser, url) {
  const page = await browser.newPage();
  try {
    // Use the real shared component in a fresh, controlled document to measure the threshold without network jitter.
    await page.route('**/startup-harness', route => route.fulfill({ contentType: 'text/html', body: `<html data-starting><body><section data-plugin-startup><span class="startup-mark" hidden></span><p role="status"></p><a data-startup-retry hidden></a></section></body></html>` }));
    await page.goto(url + 'startup-harness');
    await page.clock.install();
    const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../page/shared/startup.js'), 'utf8');
    await page.evaluate(script => { Object.defineProperty(performance, 'timeOrigin', {value:Date.now(), configurable:true}); (0,eval)(script); }, source);
    await page.clock.runFor(199);
    assert(await page.locator('.startup-mark').isHidden());
    assert(await page.evaluate(() => pluginStartup.ready()));
    await page.clock.runFor(12001);
    assert(await page.locator('.startup-mark').isHidden());
    assert(await page.locator('[data-startup-retry]').isHidden());
    await page.evaluate(script => { Object.defineProperty(performance,'timeOrigin',{value:Date.now()}); (0,eval)(script); }, source);
    await page.clock.runFor(201);
    assert.equal(await page.locator('.startup-mark').getAttribute('hidden'), null);
    await page.clock.runFor(12000);
    assert.match(await page.locator('[role=status]').textContent(), /超时/);
    assert.equal(await page.evaluate(() => pluginStartup.ready()), false);
  } finally { await page.close(); }
}

(async () => {
  const fixture = await serve();
  try {
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch();
      try {
        await fastAndTimeout(browser, fixture.url);
        for (const embedded of [false, true]) for (const motion of ['no-preference','reduce']) await check(browser, fixture.url, embedded, motion);
      } finally { await browser.close(); }
    }
  } finally { fixture.stop(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
