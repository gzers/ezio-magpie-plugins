'use strict';

// node plugins/page-vane/tests/render-pixels.cjs [reference package directory]
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

const candidate = path.resolve(__dirname, '..');
const release = '565b31a46fc4688e3ef5ab4b59f5192600806ecd';
const providers = ['brook', 'lake', 'river'];
const agents = ['codex', 'claude', 'opencode', 'unknown-agent'];
const sourceTime = Date.now() - 60_000;

function setComparableLedger(fake) {
  // Successful, fully metered single attempts give both releases the same wire widths.
  const rows = agents.map((agent, i) => ({ route_id: 1000 + i, agent, provider: providers[i % 3],
    t: new Date(sourceTime - i * 1000).toISOString(), model: 'fixture/model', status: 200,
    ms: 1200, ttft_ms: 200, in: 20, out: 5 }));
  fake.setLedger(rows, { calls: rows.length, errors: 0, canceled: 0, input: 20 * rows.length, output: 5 * rows.length });
  fake.keepTrace(false);
}

async function capture(browser, source, theme, active) {
  const fixture = await serve(active ? providers : [], 900, source);
  let page;
  try {
    setComparableLedger(fixture.fake);
    page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1,
      colorScheme: theme, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      let seed = 44;
      Math.random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
    });
    await page.goto(fixture.url);
    await page.waitForFunction(({ count, theme }) => archiveState === 'ready' && reducedMotion && state.theme === theme &&
      document.querySelectorAll('.meter-wire').length === 7 && activityRows.size === count &&
      // 0.5.3 draws both halves of each return path and one waiting port.
      // Earlier releases drew one marker per request.
      (typeof logicalFlows === 'undefined'
        ? document.querySelectorAll('.current-marker').length === count
        : logicalFlows.length === count && document.querySelectorAll('.current-marker').length === (count ? 5 : 0)) &&
      [...document.querySelectorAll('#plot .node-card')].every(card => card.style.getPropertyValue('--port-presence') === '1'),
    { count: active ? providers.length : 0, theme });
    const snapshot = await page.evaluate(async () => {
      await document.fonts.ready;
      drawWires();
      paintCurrent(performance.now());
      // Capture every layer in the same JS task, before yielding to another frame.
      const shapes = [...document.querySelectorAll('.meter-wire,.current-marker,.current-cluster,.current-tracer,.current-ribbon,.light-pool')]
        // Older packages preallocate unused fronts. Compare every front that participates in the scene.
        .filter(el => el.closest('.current-cluster, .light-pool')?.style.display !== 'none')
        .map(el => ({ id: el.id, kind: el.getAttribute('class'), path: el.getAttribute('d'), transform: el.getAttribute('transform'),
          opacity: el.getAttribute('opacity'), styleOpacity: el.style.opacity, display: el.style.display,
          width: getComputedStyle(el).strokeWidth, dash: el.getAttribute('stroke-dasharray') }));
      const canvases = [...document.querySelectorAll('.glass-field,.glass-sample')].map(async canvas => {
        const { width, height } = canvas;
        const id = canvas.closest('.node-card')?.dataset.node || (canvas.classList.contains('glass-field') ? 'field' : 'gateway');
        const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;
        const painted = rgba.some((value, index) => index % 4 === 3 && value > 0);
        const digest = await crypto.subtle.digest('SHA-256', rgba);
        const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        return { id, width, height, painted, sha256 };
      });
      return { shapes, canvases: await Promise.all(canvases) };
    });
    assert.deepEqual(errors, []);
    assert.equal(snapshot.canvases.length, 9);
    for (const canvas of snapshot.canvases) assert(canvas.painted, `empty canvas ${canvas.id}`);
    return snapshot;
  } finally {
    try { await page?.close(); } finally { fixture.stop(); }
  }
}

async function compare(reference) {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const sceneHashes = new Set();
      for (const theme of ['dark', 'light']) for (const active of [false, true]) {
        const scene = active ? 'active' : 'idle';
        const label = `${engine.name()} ${theme} ${scene}`;
        const expected = await capture(browser, reference, theme, active);
        const actual = await capture(browser, candidate, theme, active);
        assert.deepEqual(actual.shapes, expected.shapes, `${label} wire or packet attributes differ`);
        for (const [i, canvas] of expected.canvases.entries()) {
          assert.deepEqual(actual.canvases[i], canvas, `${label} RGBA or dimensions differ on ${canvas.id}`);
        }
        const rgbaBytes = actual.canvases.reduce((total, c) => total + c.width * c.height * 4, 0);
        const rgbaFingerprint = createHash('sha256').update(JSON.stringify(actual.canvases)).digest('hex');
        sceneHashes.add(rgbaFingerprint);
        console.log(JSON.stringify({ engine: engine.name(), version: browser.version(), theme, scene, canvases: actual.canvases.length,
          rgbaBytes, rgbaFingerprint, matchingRgba: true, matchingSvgElements: actual.shapes.length }));
      }
      assert.equal(sceneHashes.size, 4, `${engine.name()} expected visibly distinct theme and activity scenes`);
    } finally { await browser.close(); }
  }
}

async function main() {
  if (process.argv[2]) return compare(path.resolve(process.argv[2]));
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'vane-pixel-reference-'));
  try {
    const archive = execFileSync('git', ['archive', release, 'plugins/page-vane'], {
      cwd: path.resolve(candidate, '../..'), maxBuffer: 32 * 1024 * 1024,
    });
    execFileSync('tar', ['-xf', '-', '-C', sandbox], { input: archive });
    await compare(path.join(sandbox, 'plugins/page-vane'));
  } finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
