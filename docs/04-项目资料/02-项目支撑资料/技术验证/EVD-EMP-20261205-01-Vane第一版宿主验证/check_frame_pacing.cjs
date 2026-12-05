// Serve the Vane prototype directory and pass its URL as the last argument.
// PLAYWRIGHT_MODULE can point to an installed playwright-core package.
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { strict: assert } = require('node:assert');
const [engine, baseURL] = process.argv.slice(2);
const cases = [
  ['desktop-one', 1366, 768, 'normal'],
  ['portrait-one', 1080, 1920, 'normal'],
  ['portrait-three', 1080, 1920, 'concurrent'],
  ['portrait-paused', 1080, 1920, 'concurrent'],
];

async function sample(browser, [name, width, height, scene]) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  try {
    const url = new URL('board.html', baseURL);
    url.search = new URLSearchParams({ design: 'lens', scene });
    await page.goto(url.href);
    await page.waitForFunction(() => document.querySelectorAll('.glass-sample').length === 7);
    await page.evaluate(() => {
      for (const {key} of window.vanePreview.snapshot().replies) window.vanePreview.setRate(key, 52);
    });
    const paused = name.endsWith('paused');
    if (paused) await page.locator('#motion').click();
    assert.equal(await page.locator('#chart').getAttribute('data-motion'), paused ? 'off' : 'on');
    await page.waitForTimeout(1000);
    // Count optical repaints on a single lens; this also distinguishes paused
    // product rendering from the measurement's own requestAnimationFrame loop.
    return await page.evaluate(async () => {
      const ctx = document.querySelector('.glass-sample').getContext('2d');
      const clear = ctx.clearRect;
      let paints = 0;
      ctx.clearRect = function (...args) { paints++; return clear.apply(this, args); };
      const deltas = [];
      let elapsed = 0;
      try {
        await new Promise(resolve => {
          requestAnimationFrame(start => {
            let previous = start;
            function tick(now) {
              deltas.push(now - previous);
              previous = now;
              elapsed = now - start;
              if (elapsed >= 4000) resolve();
              else requestAnimationFrame(tick);
            }
            requestAnimationFrame(tick);
          });
        });
      } finally { delete ctx.clearRect; }
      deltas.sort((a,b) => a-b);
      return { callbacks: deltas.length, elapsedMs: Math.round(elapsed),
        rafHz: +(1000 * deltas.length / elapsed).toFixed(1),
        p95Ms: +deltas[Math.ceil(.95 * deltas.length) - 1].toFixed(1),
        over25Pct: +(100 * deltas.filter(dt => dt > 25).length / deltas.length).toFixed(1), lensPaints: paints };
    });
  } finally { await page.close(); }
}

async function main() {
  const browser = await ({ chromium, webkit })[engine].launch();
  try {
    for (const [index, list] of [cases, [...cases].reverse()].entries()) {
      for (const entry of list) {
        const result = await sample(browser, entry);
        console.log(JSON.stringify({ engine, version: browser.version(), pass: index + 1, scene: entry[0], ...result }));
      }
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
