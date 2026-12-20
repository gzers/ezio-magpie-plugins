'use strict';
// Visible, hidden and stalled pages use the same local SSE service and no personal data.
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function open(browser, url, embedded, faults) {
  const page = await browser.newPage({
    viewport: { width: embedded ? 1100 : 540, height: 800 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => faults.push(e.message));
  if (!embedded) {
    await page.goto(url);
    return { page, board: page.mainFrame() };
  }
  const parent = url + 'test-host';
  await page.route(parent, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<iframe sandbox="allow-scripts" style="border:0;position:fixed;inset:0;width:100%;height:100%" src="${url}?presentation=embedded"></iframe>`,
    }),
  );
  await page.goto(parent);
  return {
    page,
    board: await page
      .locator('iframe')
      .elementHandle()
      .then((e) => e.contentFrame()),
  };
}

async function run(engine) {
  const fx = await serve([], 900, process.env.VANE_PACKAGE),
    host = fx.fake,
    faults = [];
  const browser = await engine.launch();
  const summary = { engine: engine.name() };
  try {
    host.keepTrace(false);
    host.traceStatus(403);
    const make = (id, phase) => ({
      id,
      agent: 'codex',
      model: 'demo',
      provider: 'brook',
      attempt: 1,
      time: new Date().toISOString(),
      phase,
    });
    host.setLedger(
      [
        {
          route_id: 22,
          t: new Date().toISOString(),
          agent: 'codex',
          provider: 'brook',
          in: 12,
          out: 4,
          ms: 300,
          status: 200,
        },
      ],
      { calls: 1, input: 12, output: 4, errors: 0, canceled: 0 },
    );
    const frames = [await open(browser, fx.url, true, faults), await open(browser, fx.url, false, faults)];
    const each = (fn) => Promise.all(frames.map(({ board }) => fn(board)));
    const state = () =>
      each((p) =>
        p.evaluate(() => ({
          live: [...activityRows.keys()],
          count: $('live-metric-value').textContent,
          connection,
          clocks: flowClocks.size,
          signals: !!requestScope.result || !!requestScope.pending,
        })),
      );
    const current = (id) =>
      each((p) =>
        p.waitForFunction(
          (id) =>
            connection === 'online' &&
            archiveState === 'ready' &&
            activityRows.size === (id ? 1 : 0) &&
            (!id || activityRows.has(id)) &&
            $('live-metric-value').textContent === (id ? '1' : '0') &&
            flowClocks.size === (id ? 1 : 0),
          id,
        ),
      );
    await current(null);
    assert.equal(host.streamCount(), 2);
    const first = make('z1', 'responding');
    host.publish([first]);
    await current(first.id);
    // A host update may leave a stream open without delivering events, including heartbeats.
    host.stallStreams();
    const start = performance.now();
    host.publish([{ ...first, phase: 'done', status: 200 }, make('z2', 'responding')]);
    while (performance.now() - start < 53000 && host.metrics.streams < 4) await wait(150);
    await wait(300);
    summary.reconnectedAfterMs = host.metrics.streams >= 4 ? Math.round(performance.now() - start) : null;
    summary.repaired = await state();
    summary.opened = host.metrics.streams;
    summary.closed = host.metrics.closed;
    console.log(JSON.stringify({ ...summary, case: 'silent' }));
    assert(
      summary.reconnectedAfterMs && summary.reconnectedAfterMs < 53000,
      'a stalled stream must resnapshot',
    );
    await current('z2');
    assert.equal(host.streamCount(), 2);
    assert.equal(host.metrics.streams, 4);
    assert((await state()).every((v) => !v.signals));
    const visibility = (visible) =>
      frames[0].page.evaluate(
        (visible) =>
          document
            .querySelector('iframe')
            .contentWindow.postMessage({ magpie: 1, event: 'visibility', data: { visible } }, '*'),
        visible,
      );
    const countStreams = async (number) => {
      const start = performance.now();
      while (host.streamCount() !== number && performance.now() - start < 4000) await wait(50);
      assert.equal(host.streamCount(), number);
    };
    await visibility(false);
    await countStreams(1);
    // A page restore must not override a still-hidden Magpie sidebar.
    await frames[0].board.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
    );
    await wait(600);
    assert.equal(host.streamCount(), 1);
    const last = make('z3', 'responding');
    host.publish([make('z2', 'done'), last]);
    await visibility(true);
    await countStreams(2);
    await current('z3');
    const restored = await state();
    assert(!restored[0].signals);
    await each((p) =>
      p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))),
    );
    await countStreams(0);
    host.publish([{ ...last, phase: 'done', status: 200 }]);
    await each((p) =>
      p.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))),
    );
    await countStreams(2);
    await current(null);
    assert((await state()).every((v) => !v.signals));
    console.log(
      JSON.stringify({
        engine: engine.name(),
        case: 'restored',
        active: restored,
        after: await state(),
        streams: host.streamCount(),
      }),
    );
    // Simulate the wall-clock gap after a wake. A queued completion can beat
    // the watchdog callback. Only the resnapshot is authoritative in this case.
    const stale = make('z4', 'responding');
    host.publish([stale]);
    await current(stale.id);
    const prior = host.metrics.streams;
    await each((p) =>
      p.evaluate(() => {
        const now = Date.now;
        Date.now = () => now() + 120000;
      }),
    );
    const resumed = performance.now();
    host.publish([{ ...stale, phase: 'done', status: 502, failed: true }, make('z5', 'responding')]);
    await current('z5');
    await countStreams(2);
    assert.equal(host.metrics.streams, prior + 2);
    assert(
      (await each((p) => p.evaluate(() => !eventRecords.has('z4') && !requestScope.summary))).every(Boolean),
    );
    console.log(
      JSON.stringify({
        engine: engine.name(),
        case: 'wake',
        gapMs: 120000,
        afterMs: Math.round(performance.now() - resumed),
        active: await state(),
        streams: host.streamCount(),
      }),
    );
    assert.deepEqual(faults, []);
  } finally {
    await browser.close();
    fx.stop();
  }
}
(async () => {
  const failures = [];
  for (const engine of [chromium, webkit]) {
    try {
      await run(engine);
    } catch (e) {
      failures.push(e);
    }
  }
  if (failures.length) throw new AggregateError(failures);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
