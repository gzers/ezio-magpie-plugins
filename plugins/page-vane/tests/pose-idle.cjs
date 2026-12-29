'use strict';
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
async function test(engine) {
  const fx = await serve([]),
    browser = await engine.launch();
  try {
    fx.fake.setLedger([], { calls: 0, errors: 0, canceled: 0, input: 0, output: 0 });
    const key = (await (await fetch(fx.url)).text()).match(/name="vane-api" content="([^"]+)"/)[1];
    const headers = { 'X-Vane-Key': key, 'Content-Type': 'application/json' };
    const errors = [];
    const page = await browser.newPage({ viewport: { width: 1024, height: 780 } });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(fx.url + 'host', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<iframe width="1000" height="740" sandbox="allow-scripts allow-downloads" src="${fx.url}?presentation=embedded"></iframe>`,
      }),
    );
    for (const scope of ['standalone', 'embedded']) {
      const endpoint = fx.url + 'api/config?scope=' + scope;
      for (const [bird, idle, custom] of [
        ['classic', 'fold', 'blossom'],
        ['spirit', 'flame', 'lotus'],
        ['paper', 'sheet', 'boat'],
        ['frog', 'frog-rest', 'frog-laugh'],
        ['avengers', 'assemble', 'fantastic'],
      ])
        for (const chosen of [false, true]) {
          const config = await (await fetch(endpoint, { headers })).json();
          const profileId = `empty-${scope}-${bird}-${chosen}`,
            id = profileId + ':1',
            action = chosen ? custom : idle;
          const version = {
            id,
            profileId,
            name: profileId,
            revision: 1,
            bird,
            settings: { ambient: 'off' },
            tokens: {},
            poseBindings: { [bird]: chosen ? { idle: custom, autonomy: false } : {} },
          };
          const response = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              generation: config.generation,
              appearance: { active: id, versions: [version] },
            }),
          });
          assert(response.ok, await response.clone().text());
          await page.goto(fx.url + (scope === 'embedded' ? 'host' : ''));
          const frame = scope === 'embedded' ? page.frames()[1] : page.mainFrame();
          const selector = `#gateway [data-action="${action}"][data-pose-state="idle"]`;
          await frame.waitForFunction(
            (s) =>
              document.querySelector('#chart').dataset.mood === 'empty' &&
              document.querySelector(s)?.getBoundingClientRect().width > 0,
            selector,
            { timeout: 8000 },
          );
          const sample = () => frame.locator(selector).evaluate((el) => el.dataset.frame || el.innerHTML);
          await page.waitForTimeout(850);
          const first = await sample();
          await page.waitForTimeout(530);
          assert.notEqual(await sample(), first, `${scope} ${bird} ${action}`);
          if (bird === 'frog' && !chosen) {
            await frame.click('#motion');
            await page.waitForTimeout(220);
            const paused = await sample();
            await page.waitForTimeout(350);
            assert.equal(await sample(), paused);
            await frame.click('#motion');
            if (scope === 'embedded') {
              const visible = (value) =>
                page.evaluate(
                  (visible) =>
                    document
                      .querySelector('iframe')
                      .contentWindow.postMessage({ magpie: 1, event: 'visibility', data: { visible } }, '*'),
                  value,
                );
              await visible(false);
              await page.waitForTimeout(350);
              assert.equal(fx.fake.streamCount(), 0);
              await visible(true);
              await frame.waitForFunction(() => connection === 'online');
              await page.waitForTimeout(500);
              assert.equal(fx.fake.streamCount(), 1);
              assert.notEqual(await sample(), paused);
            }
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await frame.waitForFunction(
              () => reducedMotion && document.querySelector('#gateway .frog-player').hidden,
            );
            await page.emulateMedia({ reducedMotion: 'no-preference' });
          }
          console.log(engine.name(), scope, bird, action, 'idle motion passed');
        }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    fx.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await test(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
