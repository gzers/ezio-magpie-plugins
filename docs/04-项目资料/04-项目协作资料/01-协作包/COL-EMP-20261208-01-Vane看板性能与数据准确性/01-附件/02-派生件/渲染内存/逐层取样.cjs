// From code/: node layer-check.cjs /path/to/page-vane full default 24
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require(path.resolve('plugins/page-vane/tests/serve-fixture.cjs'));
const [source, mode, profile, secondsText = '24'] = process.argv.slice(2);
const seconds = Number(secondsText);
assert.ok(source && ['full', 'blank', 'no-field', 'no-lenses', 'no-glow', 'no-both'].includes(mode));
assert.ok(['default', 'builtin-stars', 'custom'].includes(profile) && Number.isInteger(seconds) && seconds > 0);

async function run() {
  const fixture = await serve([], 900, path.resolve(source));
  let browser;
  try {
    const lensPath = path.join(path.dirname(fixture.modulePath), 'page/lens.js');
    let lens = fs.readFileSync(lensPath, 'utf8');
    function replace(before, after) { assert.ok(lens.includes(before)); lens = lens.replace(before, after); }
    if (mode === 'no-field' || mode === 'no-both') replace('    paintField(angle, hub.point', '    pool.strength=1; if(false) paintField(angle, hub.point');
    if (mode === 'no-lenses' || mode === 'no-both') replace('if (!port || !port.diameter) return', 'return; if (!port || !port.diameter) return');
    fs.writeFileSync(lensPath, lens); // serve() copied this tree into a temporary directory.
    const html = await (await fetch(fixture.url)).text();
    const headers = { 'X-Vane-Key': /name="vane-api" content="([^"]+)/.exec(html)[1], 'Content-Type': 'application/json' };
    const endpoint = fixture.url + 'api/config?scope=standalone';
    const { generation } = await (await fetch(endpoint, { headers })).json();
    const appearance = { active: profile, versions: [] };
    if (profile === 'custom') {
      appearance.active = 'sample@1';
      appearance.versions.push({ id: 'sample@1', profileId: 'sample', revision: 1, name: 'Sample', settings: {}, tokens: {},
        effect: { name: 'sample.svg', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><filter id="blur"><feGaussianBlur stdDeviation="4"/></filter></defs><g filter="url(#blur)"><circle cx="30" cy="50" r="20" fill="#48a"><animate attributeName="cx" values="30;70;30" dur="5s" repeatCount="indefinite"/></circle></g></svg>' } });
    }
    const applied = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ generation, appearance }) });
    assert.ok(applied.ok, await applied.text());
    browser = await chromium.launch({ channel: 'msedge', args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
    const page = await browser.newPage({ viewport: { width: 800, height: 1237 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(mode === 'blank' ? 'about:blank' : fixture.url);
    if (mode !== 'blank') await page.waitForFunction(() => typeof archiveState !== 'undefined' && archiveState === 'ready' && wireEdges.length > 0);
    if (mode === 'no-glow') await page.addStyleTag({ content: '.river-reflections,.river-glow,.travelling-pool{display:none!important}' });
    const cdp = await browser.newBrowserCDPSession();
    const rss = [];
    for (let t = 0; t <= seconds; t += 2) {
      if (t) await delay(2000);
      const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
      const ids = processInfo.filter(p => p.type === 'renderer').map(p => p.id);
      const kib = execFileSync('/bin/ps', ['-p', ids.join(','), '-o', 'rss='], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
      rss.push(Math.round(Math.max(...kib) / 1024));
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ mode, profile, rss, errors, canvas: await page.locator('canvas').count() }));
  } finally { await browser?.close(); fixture.stop(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
