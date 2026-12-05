// Compare the product's 900 px light field with a temporary 720 px candidate.
const { join } = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function check(engine, size) {
  const { stop, url } = await serve(['brook', 'lake', 'lake'], size);
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    await page.goto(url);
    await page.waitForFunction(() => document.querySelectorAll('.current-marker').length === 3);
    await page.waitForTimeout(1000);
    if (process.env.VANE_COMPARE_SHOTS) await page.screenshot({ path: join(process.env.VANE_COMPARE_SHOTS, `${engine.name()}-${size}.png`) });
    const result = await page.evaluate(async () => {
      const values = [];
      const paint = lensStudy.paint;
      lensStudy.paint = (...args) => {
        const start = performance.now();
        paint(...args);
        values.push(performance.now() - start);
      };
      const intervals = [];
      await new Promise(resolve => requestAnimationFrame(begin => {
        let previous = begin;
        function tick(now) {
          intervals.push(now - previous);
          previous = now;
          if (now - begin > 3000) resolve();
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }));
      lensStudy.paint = paint;
      const percentile = (times, p) => times.sort((a, b) => a - b)[Math.ceil(times.length * p) - 1];
      const field = document.querySelector('.glass-field');
      return { pixels: [field.width, field.height], paintP50Ms: percentile(values, .5), paintP95Ms: percentile(values, .95), intervalP95Ms: percentile(intervals, .95) };
    });
    console.log(JSON.stringify({ engine: engine.name(), size, ...result }));
  } finally { await browser.close(); stop(); }
}
(async () => {
  for (const engine of [chromium, webkit]) for (const size of [900, 720, 720, 900]) await check(engine, size);
})().catch(error => { console.error(error); process.exitCode = 1; });
