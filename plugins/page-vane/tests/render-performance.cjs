'use strict';

// The same synthetic gateway and isolated configuration serve both source trees.
// node tests/render-performance.cjs [package directory] [sample seconds] [idle|active|busy|all]
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const target = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const seconds = Number(process.argv[3] || 10);
const requested = process.argv[4] || 'all';
const serve = require('./serve-fixture.cjs');
const providers = ['brook', 'lake', 'river'];
const workloads = { idle: [], active: ['brook'], busy: Array.from({ length: 12 }, (_, i) => providers[i % 3]) };
const viewports = { embedded: { width: 1100, height: 760 }, standalone: { width: 540, height: 960 } };
const round = value => Number(value.toFixed(2));

async function counters(pageSession, browserSession) {
  const [result, processes] = await Promise.all([
    pageSession.send('Performance.getMetrics'), browserSession.send('SystemInfo.getProcessInfo'),
  ]);
  const metrics = Object.fromEntries(result.metrics.map(({ name, value }) => [name, value]));
  const cpu = Object.fromEntries(processes.processInfo.map(p => [p.id, { type: p.type, seconds: p.cpuTime }]));
  return { metrics, cpu };
}

// Report independent RSS for each renderer and the GPU. The largest renderer
// in this otherwise empty browser is the board (or its isolated frame).
function processMemory(sample) {
  const ids = Object.keys(sample.cpu).filter(id => ['renderer', 'GPU'].includes(sample.cpu[id].type));
  const result = spawnSync('ps', ['-o', 'pid=,rss=', '-p', ids.join(',')], { encoding: 'utf8' });
  if (result.status !== 0 || !result.stdout.trim()) return null;
  const rows = result.stdout.trim().split('\n').map(line => line.trim().split(/\s+/).map(Number));
  const values = type => rows.filter(([pid]) => sample.cpu[pid].type === type).map(([, kib]) => round(kib / 1024));
  return { renderers: values('renderer').sort((a, b) => b - a), gpu: values('GPU') };
}

async function openBoard(page, url, scope) {
  if (scope === 'standalone') {
    await page.goto(url);
    return page.mainFrame();
  }
  const host = new URL('synthetic-host', url).href;
  await page.route(host, route => route.fulfill({ contentType: 'text/html', body:
    `<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style><iframe name="board" sandbox="allow-scripts" src="${url}?presentation=embedded"></iframe>` }));
  await page.goto(host);
  const frame = page.frame({ name: 'board' });
  assert(frame, 'isolated embedded frame');
  return frame;
}

async function run(scope, name, channels) {
  const fixture = await serve(channels, 900, target);
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: viewports[scope], deviceScaleFactor: 1, colorScheme: 'dark', reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      let x = 0x0440;
      Math.random = () => { x = (Math.imul(1664525, x) + 1013904223) >>> 0; return x / 4294967296; };
    });
    const frame = await openBoard(page, fixture.url, scope);
    await frame.waitForFunction(expected => document.getElementById('live-metric-value')?.textContent === String(expected) &&
      document.getElementById('chart').dataset.motion === 'on' && (typeof logicalFlows === 'undefined' ? document.querySelectorAll('.current-marker').length : logicalFlows.length) === expected &&
      document.querySelectorAll('#plot .node-card').length > 1, channels.length);
    // The synthetic snapshot starts with a dispatch. Move it to a returning stream once the SSE listener is up.
    if (channels.length) {
      for (let i = 0; i < 100 && !fixture.fake.streamCount(); i++) await new Promise(resolve => setTimeout(resolve, 25));
      assert(fixture.fake.streamCount() > 0);
      fixture.fake.event(0, 'responding');
      await frame.waitForFunction(n => (typeof logicalFlows === 'undefined' ? document.querySelectorAll('.current-marker[data-direction="return"]').length : logicalFlows.filter(r => r.returning).length) === n, channels.length);
    }
    await frame.waitForFunction(() => document.getElementById('chart').dataset.mood !== 'opening' &&
      [...document.querySelectorAll('#plot .node-card')].every(node => node.style.getPropertyValue('--port-presence') === '1'));
    await page.waitForTimeout(1100);
    const context = page.context();
    // A same-process frame does not get its own CDP target. Both pages use otherwise empty browser profiles.
    const renderer = await context.newCDPSession(frame).catch(() => context.newCDPSession(page));
    const processSession = await browser.newBrowserCDPSession();
    await renderer.send('Performance.enable');
    if (process.env.VANE_PERF_GC === '1') await renderer.send('HeapProfiler.collectGarbage');
    const start = await counters(renderer, processSession);
    const memoryStartMiB = processMemory(start);
    const measured = await frame.evaluate(async duration => {
      const intervals = [];
      let rewires = 0;
      const observer = new MutationObserver(records => { rewires += records.length; });
      observer.observe(document.getElementById('wires'), { childList: true });
      const firstAngle = orbitClock.angle;
      const elapsed = await new Promise(resolve => requestAnimationFrame(first => {
        let last = first;
        function tick(now) {
          intervals.push(now - last);
          last = now;
          if (now - first >= duration) resolve(now - first);
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }));
      observer.disconnect();
      intervals.sort((a, b) => a - b);
      return { elapsedMs: elapsed, frames: intervals.length, frameP95Ms: intervals[Math.ceil(intervals.length * .95) - 1],
        framesOver33Ms: intervals.filter(d => d > 34).length, rewires, presentNodes: document.querySelectorAll('#plot .node-card').length,
        responses: typeof logicalFlows === 'undefined' ? null : logicalFlows.filter(r => r.returning).length,
        clusters: document.querySelectorAll('.current-cluster').length,
        markers: document.querySelectorAll('.current-marker').length, fieldWidth: document.querySelector('.glass-field').width,
        fieldHeight: document.querySelector('.glass-field').height, motion: document.getElementById('chart').dataset.motion,
        scope: document.documentElement.dataset.presentation, mood: document.getElementById('chart').dataset.mood,
        angleAdvanced: orbitClock.angle > firstAngle };
    }, seconds * 1000);
    assert.equal(measured.scope, scope);
    assert.equal(measured.responses ?? measured.markers, channels.length);
    if (measured.responses !== null) {
      assert.equal(measured.markers, 2 * Math.min(3, channels.length));
      assert.equal(measured.clusters, measured.markers);
    }
    assert(measured.angleAdvanced, 'the idle and active light field must both keep moving');
    assert.deepEqual(errors, []);
    const end = await counters(renderer, processSession);
    const memoryEndMiB = processMemory(end);
    const forceGc = process.env.VANE_PERF_GC === '1';
    if (forceGc) await renderer.send('HeapProfiler.collectGarbage');
    const afterGc = forceGc ? await counters(renderer, processSession) : end;
    const elapsed = end.metrics.Timestamp - start.metrics.Timestamp;
    function cpuPercent(type) {
      let used = 0;
      for (const [pid, process] of Object.entries(end.cpu)) {
        if (process.type === type && start.cpu[pid]) used += process.seconds - start.cpu[pid].seconds;
      }
      return round(100 * used / elapsed);
    }
    console.log(JSON.stringify({ browser: browser.version(), platform: `${os.platform()} ${os.arch()} ${os.release()}`, cpu: os.cpus()[0].model,
      scope, viewport: viewports[scope], scenario: name, seconds, ...measured, frameP95Ms: round(measured.frameP95Ms),
      rendererCpuPct: cpuPercent('renderer'), gpuProcessCpuPct: cpuPercent('GPU'),
      taskMsPerSecond: round(1000 * (end.metrics.TaskDuration - start.metrics.TaskDuration) / elapsed),
      layoutCount: end.metrics.LayoutCount - start.metrics.LayoutCount,
      heapStartMiB: round(start.metrics.JSHeapUsedSize / 2 ** 20), heapEndMiB: round(end.metrics.JSHeapUsedSize / 2 ** 20),
      memoryStartMiB, memoryEndMiB, forceGc,
      heapAfterGcMiB: forceGc ? round(afterGc.metrics.JSHeapUsedSize / 2 ** 20) : undefined,
      nodesStart: start.metrics.Nodes, nodesEnd: afterGc.metrics.Nodes }));
  } finally {
    try { await browser?.close(); } finally { fixture.stop(); }
  }
}

(async () => {
  assert(Number.isFinite(seconds) && seconds > 0, 'sample seconds must be positive');
  assert(requested === 'all' || Object.hasOwn(workloads, requested), 'unknown scenario');
  for (const scope of Object.keys(viewports)) for (const [name, channels] of Object.entries(workloads)) {
    if (requested === 'all' || requested === name) await run(scope, name, channels);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
