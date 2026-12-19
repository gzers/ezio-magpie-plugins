'use strict';

// Isolated browser processes make the two renderer groups separately measurable.
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

const source = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const candidateVersion = require(path.join(source, 'package.json')).version;
const stageSeconds = Number(process.argv[3] || 900);
const sampleSeconds = Number(process.env.VANE_SOAK_INTERVAL || 30);
const channel = process.env.VANE_SOAK_CHANNEL || undefined;
const appearance = process.env.VANE_SOAK_APPEARANCE || 'default';
const dpi = Number(process.env.VANE_SOAK_DPR || 1);
const staticStars = process.env.VANE_SOAK_STATIC_STARS === '1';
const classic = process.env.VANE_SOAK_CLASSIC === '1';
const softwareCanvas = process.env.VANE_SOAK_SOFTWARE_CANVAS === '1';
const round = value => +value.toFixed(2);
const phases = ['idle', 'busy', 'recovery'];
const stages = Object.fromEntries(phases.map((phase, index) => [phase, index]));
const viewports = { embedded: { width: 1100, height: 760 }, standalone: { width: 800, height: 1237 } };
const providers = ['brook', 'lake', 'river'];

let nativeRSS;
async function residentMemory(ids) {
  if (process.platform === 'darwin') {
    nativeRSS ??= require('./macos-rss.cjs')();
    return nativeRSS.read(ids);
  }
  for (let retry = 0; ; retry++) {
    try {
      const rows = execFileSync('/bin/ps', ['-o', 'pid=,rss=', '-p', ids.join(',')], { encoding: 'utf8' });
      return Object.fromEntries(rows.trim().split('\n').map(line => {
        const [pid, kib] = line.trim().split(/\s+/).map(Number);
        return [pid, kib / 1024];
      }));
    } catch (error) {
      if (error.code !== 'EAGAIN' || retry >= 8) throw error;
      await delay(300 * (retry + 1));
    }
  }
}

function energy(ids) {
  if (!process.env.VANE_SOAK_ENERGY) return null;
  const lines = execFileSync(process.env.VANE_SOAK_ENERGY, ids.map(String), { encoding: 'utf8' }).trim().split('\n');
  return lines.reduce((total, line) => total + Number(line.split(' ')[1]), 0) / 1e9;
}

async function surface(scope, url) {
  const args = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
  // Edge can start the sandboxed host frame in a separate renderer at the native scale.
  if (scope === 'embedded') args.push(`--force-device-scale-factor=${dpi}`);
  if (softwareCanvas) args.push('--disable-accelerated-2d-canvas');
  const browser = await chromium.launch({ channel, args });
  try {
    const page = await browser.newPage({ viewport: viewports[scope], deviceScaleFactor: dpi, colorScheme: 'dark', reducedMotion: 'no-preference' });
    if (staticStars) {
      await page.addInitScript(() => {
        const seek = SVGSVGElement.prototype.setCurrentTime;
        SVGSVGElement.prototype.setCurrentTime = function (seconds) {
          return seek.call(this, this.dataset.vaneEffect === 'starfield' ? 0 : seconds);
        };
      });
    }
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const target = new URL(url);
    if (classic) target.searchParams.set('design', 'classic');
    let board = page.mainFrame();
    if (scope === 'embedded') {
      const host = new URL('synthetic-host', url).href;
      target.searchParams.set('presentation', 'embedded');
      await page.route(host, route => route.fulfill({ contentType: 'text/html', body:
        `<style>body{margin:0}iframe{display:block;width:100vw;height:100vh;border:0}</style><iframe name="board" sandbox="allow-scripts" src="${target.href.replaceAll('&', '&amp;')}"></iframe>` }));
      await page.goto(host);
      const element = await page.locator('iframe').elementHandle();
      board = await element.contentFrame();
    } else await page.goto(target.href);
    await board.locator('#chart[data-motion=on]').waitFor();
    await board.waitForFunction(() => document.querySelector('#chart').dataset.mood !== 'opening');
    const render = await page.context().newCDPSession(board).catch(() => page.context().newCDPSession(page));
    const processes = await browser.newBrowserCDPSession();
    await render.send('Performance.enable');
    return { browser, board, render, processes, errors, scope };
  } catch (error) { await browser.close(); throw error; }
}

function fixtureRoutes(offset, count) {
  return Array.from({ length: count }, (_, index) => {
    const id = 1000 + offset + index;
    const time = new Date().toISOString();
    const agent = ['codex', 'claude', 'opencode'][index % 3];
    const provider = providers[index % 3];
    return { id: id.toString(36), route_id: id, time, agent, provider, model: 'fixture/model', attempt: 1 };
  });
}

async function observe(surface, expected, collect = false) {
  const { browser, board, render, processes, errors, scope } = surface;
  const frame = await board.evaluate(async () => {
    const frames = [];
    let first, last;
    const startAngle = orbitClock.angle;
    await new Promise(resolve => {
      function next(now) {
        if (first === undefined) first = now;
        else frames.push(now - last);
        last = now;
        if (now - first >= 1000) resolve();
        else requestAnimationFrame(next);
      }
      requestAnimationFrame(next);
    });
    frames.sort((a, b) => a - b);
    const timeline = document.querySelector('.look-timeline:not([hidden])')?.shadowRoot?.querySelector('svg');
    return { version: document.querySelector('meta[name="vane-version"]').content,
      viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
      active: Number(document.querySelector('#live-metric-value').textContent),
      archived: Number(document.querySelector('#metrics .metric-value').textContent.replaceAll(',', '')),
      nodes: document.querySelectorAll('#plot .node-card').length,
      responses: typeof logicalFlows === 'undefined' ? null : logicalFlows.filter(r => r.returning).length,
      clocks: flowClocks.size, clusters: document.querySelectorAll('.current-cluster').length,
      markers: document.querySelectorAll('.current-marker[data-direction="return"]').length,
      action: document.querySelector('.hub .frog-player')?.dataset.action,
      poseFrame: document.querySelector('.hub .frog-player')?.dataset.frame,
      fieldAdvancing: startAngle !== orbitClock.angle,
      mood: document.querySelector('#chart').dataset.mood,
      motion: document.querySelector('#chart').dataset.motion,
      visibility: document.visibilityState,
      selectedAppearance: document.querySelector('#vane-looks [data-look-list]').value,
      appearance: (timeline && (timeline.dataset.vaneEffect || 'silk')) ||
        document.querySelector('.stage-optics').dataset.liveEffect ||
        (document.querySelector('#vane-effect-backdrop img:not([hidden])[src]') ? 'image' : 'default'),
      frameP95Ms: frames[Math.ceil(frames.length * .95) - 1],
      slowFrames: frames.filter(ms => ms > 34).length,
    };
  });
  const { processInfo } = await processes.send('SystemInfo.getProcessInfo');
  const ids = processInfo.filter(process => process.type === 'renderer').map(process => process.id);
  const rendererCpuSeconds = processInfo.filter(process => process.type === 'renderer').reduce((sum, process) => sum + process.cpuTime, 0);
  assert.ok(ids.length, 'Each dedicated browser must report renderer processes');
  const rendererMemory = await residentMemory(ids);
  const gpu = processInfo.filter(process => process.type === 'GPU').map(process => process.id);
  const reading = { scope, browser: browser.version(), ...frame, rendererIds: ids, rendererCpuSeconds,
    rendererMemory, rendererRssMiB: round(Object.values(rendererMemory).reduce((total, value) => total + value, 0)),
    gpuMemory: gpu.length ? await residentMemory(gpu) : {}, rendererEnergyJ: energy(ids) };
  if (collect) await render.send('HeapProfiler.collectGarbage');
  const { metrics } = await render.send('Performance.getMetrics');
  const measurement = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
  Object.assign(reading, { jsHeapMiB: round(measurement.JSHeapUsedSize / 2 ** 20), domNodes: measurement.Nodes, collected: collect });
  assert.equal(reading.version, candidateVersion);
  assert.equal(reading.dpr, dpi);
  assert.deepEqual(reading.viewport, [viewports[scope].width, viewports[scope].height]);
  assert.equal(reading.active, expected);
  assert.equal(reading.responses ?? reading.markers, expected);
  if (reading.responses !== null) {
    assert.equal(reading.clocks, expected);
    assert.equal(reading.markers, 2 * Math.min(3, expected));
    assert.equal(reading.clusters, reading.markers);
  }
  assert.equal(reading.nodes, 6, 'Three agents and three providers stay on the board');
  assert.equal(reading.selectedAppearance, appearance.startsWith('fixture-') ? `${appearance}:1` : appearance);
  const builtins = { default: 'default', 'builtin-reflection': 'reflection', 'builtin-wave': 'silk', 'builtin-halo': 'halo', 'builtin-stars': 'stars', 'builtin-ocean': 'ocean' };
  assert.equal(reading.appearance, builtins[appearance] || 'image');
  assert.deepEqual(errors, []);
  return reading;
}

async function main() {
  assert(!(process.env.VANE_SOAK_RSS_FILE && process.env.VANE_SOAK_GC === '1'), 'Measure forced GC in a separate run');
  assert.ok(Number.isFinite(stageSeconds) && stageSeconds >= 3);
  assert.ok(Number.isFinite(sampleSeconds) && sampleSeconds >= 2);
  const fixture = await serve([], 900, source);
  const clients = [];
  let stopSampler;
  let serial = 0;
  const book = fixtureRoutes(-100, providers.length).map(row => ({ ...row,
    t: row.time, ms: 1520, ttft_ms: 350, in: 20, out: 12, status: 200,
  }));
  function ledger() {
    fixture.fake.setLedger(book, { calls: book.length, errors: 0, canceled: 0, input: book.length * 20, output: book.length * 12 });
  }
  function startRoutes(n) {
    const started = fixtureRoutes(serial, n);
    serial += n;
    fixture.fake.publish(started.map(row => ({ ...row, phase: 'responding', ttft_ms: 350 })));
    return started;
  }
  function finishRoutes(rows) {
    book.unshift(...rows.map(row => ({ ...row, t: row.time, ms: 1520, ttft_ms: 350, in: 20, out: 12, status: 200 })));
    ledger();
    fixture.fake.publish(rows.map(row => ({ ...row, phase: 'done', status: 200 })));
  }
  const waitValues = async active => Promise.all(clients.map(({ board }) => board.waitForFunction(({ active, archived }) =>
    Number(document.querySelector('#live-metric-value')?.textContent) === active &&
    Number(document.querySelector('#metrics .metric-value')?.textContent.replaceAll(',', '')) === archived,
    { active, archived: book.length }, { timeout: 15000 })));
  try {
    ledger();
    const custom = appearance.startsWith('fixture-') ? require('./soak-effects.cjs')(appearance) : null;
    for (const scope of Object.keys(viewports)) {
      const page = await (await fetch(fixture.url)).text();
      const key = /<meta name="vane-api" content="([^"]+)"/.exec(page)?.[1];
      assert.ok(key);
      const headers = { 'X-Vane-Key': key, 'Content-Type': 'application/json' };
      const endpoint = `${fixture.url}api/config?scope=${scope}`;
      const config = await (await fetch(endpoint, { headers })).json();
      const existing = custom && config.appearance.versions.find(row => row.profileId === custom.profileId);
      const selection = { active: existing?.id || custom?.id || appearance, versions: custom && !existing ? [custom] : [] };
      const seeded = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ generation: config.generation, appearance: selection }) });
      assert.ok(seeded.ok, `Could not seed ${scope} appearance`);
      const stored = await (await fetch(endpoint, { headers })).json();
      assert.equal(stored.appearance.active, selection.active);
    }
    for (const scope of Object.keys(viewports)) clients.push(await surface(scope, fixture.url));
    if (process.env.VANE_SOAK_RSS_FILE) {
      stopSampler = await require('./soak-rss.cjs')(process.env.VANE_SOAK_RSS_FILE,
        clients.find(client => client.scope === 'standalone'), fixture.bun.pid, residentMemory);
    }
    const started = Date.now();
    let active = [];
    for (const phase of phases) {
      const markerCount = phase === 'busy' ? 12 : 0;
      if (markerCount) active = startRoutes(markerCount);
      else if (active.length) { finishRoutes(active); active = []; }
      await waitValues(markerCount);
      await Promise.all(clients.map(({ board }) => board.waitForFunction(() =>
        document.querySelector('#chart')?.dataset.mood !== 'opening')));
      const phaseStart = Date.now();
      let sample = 0;
      const deadline = phaseStart + stageSeconds * 1000;
      do {
        if (sample > 0 && phase === 'busy' && sample * sampleSeconds < stageSeconds) {
          finishRoutes(active.slice(0, 3));
          active = [...active.slice(3), ...startRoutes(3)];
          await waitValues(markerCount);
        }
        const memoryCheckpoint = process.env.VANE_SOAK_GC === '1' && (sample === 0 || Date.now() >= deadline);
        const surfaces = await Promise.all(clients.map(client => observe(client, markerCount, memoryCheckpoint)));
        console.log(JSON.stringify({ os: `${os.platform()} ${os.arch()} ${os.release()}`, dpi, appearance, channel, staticStars, classic, softwareCanvas, time: new Date().toISOString(),
          elapsedSeconds: round((Date.now() - started) / 1000), phase, phaseStart, sample, phaseIndex: stages[phase], streams: fixture.fake.streamCount(),
          service: { pid: fixture.bun.pid, rssMiB: (await residentMemory([fixture.bun.pid]))[fixture.bun.pid], energyJ: energy([fixture.bun.pid]) }, surfaces }));
        assert.equal(fixture.fake.streamCount(), 2);
        sample++;
        if (Date.now() >= deadline) break;
        await delay(Math.max(0, Math.min(phaseStart + sample * sampleSeconds * 1000, deadline) - Date.now()));
      } while (true);
    }
    const publishedAt = performance.now();
    const [last] = startRoutes(1);
    const response = await Promise.all(clients.map(async ({ scope, board }) => {
      await Promise.all([
        board.locator(`#requests button[data-record="${last.id}"] .status[data-phase=responding]`).waitFor(),
        board.waitForFunction(archived => document.querySelector('#live-metric-value')?.textContent === '1' &&
          Number(document.querySelector('#metrics .metric-value')?.textContent.replaceAll(',', '')) === archived, book.length),
      ]);
      return { scope, observedAfterMs: round(performance.now() - publishedAt) };
    }));
    finishRoutes([last]);
    await waitValues(0);
    console.log(JSON.stringify({ completed: true, archived: book.length, response, elapsedSeconds: round((Date.now() - started) / 1000) }));
  } finally {
    try { await stopSampler?.(); }
    finally {
      try { await Promise.all(clients.map(client => client.browser.close())); }
      finally { fixture.stop(); }
    }
  }
}

main().finally(() => nativeRSS?.close()).catch(error => { console.error(error); process.exitCode = 1; });
