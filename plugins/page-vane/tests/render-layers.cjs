'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
const candidateSource = path.join(__dirname, '..');
function seedScene() {
  let seed = 44;
  Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}

async function measureRedraw(browser, source) {
  const channels = Array.from({ length: 12 }, (_, i) => ['brook', 'lake', 'river'][i % 3]);
  const fixture = await serve(channels, 900, source);
  let page;
  try {
    page = await browser.newPage({ viewport: { width: 1100, height: 760 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.addInitScript(seedScene);
    await page.goto(fixture.url);
    await page.waitForFunction(() => archiveState === 'ready' && (typeof logicalFlows === 'undefined' ? document.querySelectorAll('.current-marker').length : logicalFlows.length) === 12);
    return await page.evaluate(async () => {
      async function sample() {
        const times = [];
        for (let i = 0; i < 70; i++) {
          const start = performance.now();
          drawWires();
          if (i >= 10) times.push(performance.now() - start);
          if (i % 5 === 0) await new Promise(resolve => requestAnimationFrame(resolve));
        }
        times.sort((a, b) => a - b);
        return { mean: times.reduce((a, b) => a + b) / times.length, p50: times[29], p95: times[56] };
      }
      const complete = await sample();
      const paint = paintCurrent;
      paintCurrent = () => {};
      try { return { complete, geometryAndSvg: await sample() }; }
      finally { paintCurrent = paint; }
    });
  } finally {
    try { await page?.close(); } finally { fixture.stop(); }
  }
}

// Pass an exported reference package as an optional argument to compare the results.
async function check(engine, source) {
  const fixture = await serve(['brook', 'lake', 'river'], 900, source);
  let browser;
  try {
    browser = await engine.launch();
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, colorScheme: 'dark', reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(seedScene);
    await page.goto(fixture.url);
    await page.waitForFunction(() => archiveState === 'ready' && (typeof logicalFlows === 'undefined' ? document.querySelectorAll('.current-marker').length : logicalFlows.length) === 3);
    const result = await page.evaluate(() => {
      // Advance the same scene twice at the same time. Attribute writes can never change pixels here.
      const fixed = performance.now();
      drawWires();
      paintCurrent(fixed);
      const branch = document.querySelector('.meter-wire');
      const train = document.querySelector('.live-pulse');
      const observer = new MutationObserver(() => {});
      observer.observe(document.getElementById('plot'), { subtree: true, attributes: true, attributeFilter: ['opacity'] });
      paintCurrent(fixed);
      const opacityWrites = observer.takeRecords().length;
      observer.disconnect();
      drawWires();
      // Endpoint geometry and scale use the actual plot and SVG, including in a portrait inspector.
      const validGradients = wireEdges.filter(edge => edge.connected).every(edge => {
        const gradient = document.getElementById(`wire-${edge.id}`);
        return ['x1','y1','x2','y2'].every((key,i) => Number(gradient.getAttribute(key)) === [edge.x, edge.y, edge.hub.x, edge.hub.y][i]);
      });
      return { retainedBranch: branch === document.querySelector('.meter-wire'), retainedMarker: train === document.querySelector('.live-pulse'),
        opacityWrites, validGradients };
    });
    await page.setViewportSize({ width: 540, height: 960 });
    await page.locator('#providers .node-card').first().click();
    await page.waitForFunction(() => (typeof logicalFlows === 'undefined' ? document.querySelectorAll('.current-marker').length : logicalFlows.length) === 3 && !!document.querySelector('.current-marker:is([opacity="0.13"],[opacity="0.16"])'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.current-marker:is([opacity="0.13"],[opacity="0.16"])'));
    assert.deepEqual(errors, []);
    assert(result.validGradients);
    return result;
  } finally {
    try { await browser?.close(); } finally { fixture.stop(); }
  }
}

(async () => {
  if (process.argv[3] === 'redraw') {
    const reference = path.resolve(process.argv[2]);
    const browser = await chromium.launch();
    try {
      for (const source of [reference, candidateSource, candidateSource, reference]) {
        console.log(JSON.stringify({ label: source === reference ? 'reference' : 'candidate', ...await measureRedraw(browser, source) }));
      }
    } finally { await browser.close(); }
    return;
  }
  for (const engine of [chromium, webkit]) {
    if (process.argv[2]) console.log(engine.name(), 'reference', await check(engine, path.resolve(process.argv[2])));
    const candidate = await check(engine, candidateSource);
    assert(candidate.retainedBranch && candidate.retainedMarker);
    assert.equal(candidate.opacityWrites, 0);
    console.log(engine.name(), 'candidate', candidate);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
