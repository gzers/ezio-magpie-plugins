const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

async function sample(browser, service, scope, choices) {
  const viewport = scope === 'embedded' ? { width: 1100, height: 760 } : { width: 540, height: 960 };
  const page = await browser.newPage({ viewport, timezoneId: 'UTC', reducedMotion: 'reduce' });
  try {
    let board = page;
    if (scope === 'embedded') {
      await page.route(service + 'fixture-host', route => route.fulfill({ contentType: 'text/html',
        body: `<iframe sandbox="allow-scripts" style="border:0;position:fixed;inset:0;width:100%;height:100%" src="${service}?presentation=embedded"></iframe>` }));
      await page.goto(service + 'fixture-host');
      board = await (await page.locator('iframe').elementHandle()).contentFrame();
    } else {
      await page.goto(service);
    }
    await board.waitForFunction(() => archiveState === 'ready');
    const periods = {};
    for (const [name, choice] of Object.entries(choices)) {
      await board.locator('#period-toggle').click();
      if (choice.key === 'custom') {
        const form = board.locator('#period-form');
        await form.locator('[name="from"]').fill(choice.from);
        await form.locator('[name="to"]').fill(choice.to);
        await form.locator('[type="submit"]').click();
      } else {
        await board.locator(`[data-window="${choice.key}"]`).click();
      }
      await board.waitForFunction(c => state.period.key === c.key && (!c.from || state.period.from === c.from) && archiveState === 'ready', choice, { timeout: 6000 })
        .catch(async error => {
          const actual = await board.evaluate(() => ({ period: state.period, archiveState, inputs: Array.from(document.querySelectorAll('#period-form input'), i => [i.value, i.validity.valid]) }));
          throw new Error(`${browser.browserType().name()}/${scope}/${name}: ${JSON.stringify(actual)}`, { cause: error });
        });
      // Archive completion schedules the paint on the next animation frame.
      await board.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      periods[name] = await board.evaluate(() => ({
        request: state.period.request, zone, start: new Date(state.period.start).toISOString(),
        range: document.querySelector('#window-range').textContent,
        caption: document.querySelector('#period-toggle span').textContent,
        metric: Number(document.querySelector('[data-reading="0"] .metric-value').textContent),
        rows: Array.from(document.querySelectorAll('#requests [data-record]'), button => ({
          id: parseInt(button.dataset.record, 36), clock: button.querySelector('time').getAttribute('title'),
        })),
      }));
    }
    return { scope, periods };
  } finally {
    await page.close();
  }
}

(async () => {
  const { service, choices } = JSON.parse(process.env.VANE_CALENDAR_FIXTURE || '{}');
  if (!service || new URL(service).hostname !== '127.0.0.1') throw new Error('Run tests/period-boundaries.py with an isolated Magpie');
  const results = [];
  const engines = process.env.VANE_CALENDAR_BROWSER === 'chromium' ? [chromium] : [chromium, webkit];
  for (const engine of engines) {
    const browser = await engine.launch();
    try {
      const [embedded, standalone] = [await sample(browser, service, 'embedded', choices), await sample(browser, service, 'standalone', choices)];
      for (const key of Object.keys(choices)) {
        assert.deepEqual(embedded.periods[key].rows, standalone.periods[key].rows, key);
        assert.equal(embedded.periods[key].metric, standalone.periods[key].metric, key);
      }
      results.push({ engine: engine.name(), ...embedded }, { engine: engine.name(), ...standalone });
    } finally {
      await browser.close();
    }
  }
  console.log(JSON.stringify(results));
})().catch(error => { console.error(error); process.exitCode = 1; });
