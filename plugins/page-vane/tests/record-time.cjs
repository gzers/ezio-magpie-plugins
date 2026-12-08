const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

async function check(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    await page.evaluate(() => {
      window.formattersBuilt = 0;
      Intl.DateTimeFormat = new Proxy(Intl.DateTimeFormat, {
        construct(target, args) { window.formattersBuilt++; return Reflect.construct(target, args); },
      });
    });
    const source = process.env.VANE_REPLAY_SOURCE || path.resolve(__dirname, '..');
    await page.addScriptTag({ path: path.join(source, 'page/periods.js') });
    const result = await page.evaluate(() => {
      const setZone = name => {
        if (typeof setDisplayZone === 'function') setDisplayZone(name);
        else zone = name; // Released 0.4.3 sets this when it receives the window summary.
      };
      const first = Date.parse('2026-03-08T06:59:59Z');
      const labels = [];
      for (const name of ['America/New_York', 'Asia/Shanghai']) {
        setZone(name);
        labels.push([dateParts(first), clockStamp(first), clockStamp(first + 1000)]);
      }
      const runs = [];
      const startCount = window.formattersBuilt;
      for (let round = 0; round < 11; round++) {
        const start = performance.now();
        // Average over 16 batches to resolve the faster path on coarse browser clocks.
        for (let row = 0; row < 16 * 64; row++) {
          const stamp = first + row * 1000;
          dateParts(stamp);
          clockStamp(stamp);
        }
        runs.push((performance.now() - start) / 16);
      }
      const samples = runs.slice(1).sort((a, b) => a - b);
      const medianMs = (samples[4] + samples[5]) / 2;
      return { labels, constructorsPerBatch: (window.formattersBuilt - startCount) / (16 * runs.length), medianMs };
    });
    assert.deepEqual(result.labels, [['2026-03-08', '01:59:59', '03:00:00'], ['2026-03-08', '14:59:59', '15:00:00']]);
    console.log(engine.name(), 'formatting date and time for 64 records:', JSON.stringify(result));
    if (!process.env.VANE_REPLAY_SOURCE) assert.equal(result.constructorsPerBatch, 0);
  } finally { await browser.close(); }
}

(async () => { for (const engine of [chromium, webkit]) await check(engine); })()
  .catch(error => { console.error(error); process.exitCode = 1; });
