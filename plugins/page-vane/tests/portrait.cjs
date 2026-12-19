// VANE_WINDOW_POSITION positions the headed probe on the portrait display (macOS).
// VANE_STAGE_SECONDS defaults to 450, giving 30 minutes across four stages.
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

function readings(pid) {
  const processes = execFileSync('ps', ['-axo', 'pid=,ppid=,pcpu=,rss='], { encoding: 'utf8' }).trim().split('\n').map(row => row.trim().split(/\s+/).map(Number));
  const ids = new Set([pid]);
  for (let size = 0; size !== ids.size;) {
    size = ids.size;
    for (const [id, owner] of processes) if (ids.has(owner)) ids.add(id);
  }
  let cpu = 0, rss = 0;
  for (const [id, , usage, mem] of processes) if (ids.has(id)) { cpu += usage; rss += mem; }
  let machineGPU = null;
  try {
    const gpu = execFileSync('ioreg', ['-r', '-c', 'IOAccelerator', '-d', '1', '-w', '0'], { encoding: 'utf8' });
    machineGPU = Number(/"Device Utilization %"=(\d+)/.exec(gpu)?.[1]) || 0;
  } catch {}
  return { browserCpu: +cpu.toFixed(1), rssMiB: Math.round(rss / 1024), machineGPU };
}

async function measure(page) {
  return page.evaluate(async () => {
    const deltas = [];
    let previous;
    let until;
    await new Promise(resolve => {
      function tick(now) {
        if (previous === undefined) until = now + 2000;
        else deltas.push(now - previous);
        previous = now;
        if (now >= until) resolve();
        else requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    deltas.sort((a, b) => a - b);
    return { motion: document.querySelector('#chart').dataset.motion, p95: +deltas[Math.ceil(deltas.length * .95) - 1].toFixed(2), over25: deltas.filter(ms => ms > 25).length, callbacks: deltas.length };
  });
}

async function main() {
  const target = process.env.VANE_WINDOW_POSITION || '0,0';
  const seconds = Number(process.env.VANE_STAGE_SECONDS || 450);
  const fixture = await serve(['brook', 'lake']);
  let browserServer, browser;
  try {
    browserServer = await chromium.launchServer({ headless: process.env.VANE_HEADLESS === '1', args: [`--window-position=${target}`, '--window-size=730,1280'] });
    browser = await chromium.connect(browserServer.wsEndpoint());
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    // Use a near-9:16 CSS viewport while retaining the actual portrait output.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Emulation.setDeviceMetricsOverride', { width: 648, height: 1152, deviceScaleFactor: 1, mobile: false });
    const host = fixture.url + 'portrait-host';
    await page.route(host, route => route.fulfill({ contentType: 'text/html',
      body: `<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style><iframe sandbox="allow-scripts" src="${fixture.url}"></iframe>` }));
    await page.goto(host);
    const inner = page.frameLocator('iframe');
    const frame = () => page.frames().find(f => f.url() === fixture.url);
    const visibility = visible => page.evaluate(value => {
      document.querySelector('iframe').contentWindow.postMessage({ magpie: 1, event: 'visibility', data: { visible: value } }, '*');
    }, visible);
    console.log(JSON.stringify({ screen: await page.evaluate(() => ({ x: screenX, y: screenY, width: innerWidth, height: innerHeight, display: [screen.width, screen.height] })), browser: browser.version() }));
    const cases = [
      ['one-return', ['brook', 'lake']],
      ['shared', ['brook', 'lake', 'lake', 'lake', 'lake', 'lake']],
      ['distributed', ['brook', 'lake', 'river', 'brook', 'lake', 'river']],
      ['paused', ['brook', 'lake', 'river', 'brook', 'lake', 'river']],
    ];
    for (const [name, names] of cases) {
      fixture.fake.load(names);
      await page.reload();
      await inner.locator('#chart[data-motion=on]').waitFor();
      if (name === 'paused') await inner.locator('#motion').click();
      const start = Date.now();
      do {
        const timing = await measure(frame());
        assert.equal(timing.motion, name === 'paused' ? 'off' : 'on');
        console.log(JSON.stringify({ name, elapsed: Math.round((Date.now() - start) / 1000), ...timing, ...readings(browserServer.process().pid) }));
        if (Date.now() - start < seconds * 1000) await page.waitForTimeout(Math.min(28000, Math.max(0, seconds * 1000 - (Date.now() - start))));
      } while (Date.now() - start < seconds * 1000);
    }
    await visibility(false);
    const start = Date.now();
    while (fixture.fake.streamCount() > 0 && Date.now() - start < 5000) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(fixture.fake.streamCount(), 0);
    fixture.fake.load(['river', 'river']);
    await visibility(true);
    await inner.getByRole('button', { name: /实时并发.*2 条在途/ }).waitFor();
    const resumed = Date.now();
    while (fixture.fake.streamCount() !== 1 && Date.now() - resumed < 5000) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(fixture.fake.streamCount(), 1);
    console.log(JSON.stringify({ hideAndRestore: true, streams: fixture.fake.streamCount() }));
  } finally {
    await browser?.close();
    await browserServer?.close();
    fixture.stop();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
