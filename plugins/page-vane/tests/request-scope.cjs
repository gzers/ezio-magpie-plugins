'use strict';
// Real Vane service, one sandboxed embedded page and one independent page.
// Host identifiers, including those used to check the diagnostic export, are synthetic.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
const { setTimeout: wait } = require('node:timers/promises');

async function open(browser, fixture, scope, errors) {
  const embedded = scope === 'embedded';
  const page = await browser.newPage({
    viewport: embedded ? { width: 1100, height: 760 } : { width: 540, height: 960 },
    colorScheme: embedded ? 'dark' : 'light',
    reducedMotion: 'no-preference',
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(8000);
  let frame;
  if (embedded) {
    const url = fixture.url + 'frame';
    await page.route(url, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<style>*{margin:0;border:0}iframe{width:100vw;height:100vh}</style><iframe sandbox="allow-scripts" src="${fixture.url}?presentation=embedded"></iframe>`,
      })
    );
    await page.goto(url);
    frame = await (await page.locator('iframe').elementHandle()).contentFrame();
  } else {
    await page.goto(fixture.url);
    frame = page.mainFrame();
  }
  await frame.waitForFunction(
    () =>
      typeof connection !== 'undefined' &&
      connection === 'online' &&
      archiveState === 'ready' &&
      vaneBirdMotion.boardGate?.settled
  );
  return { page, frame, scope };
}
async function run(engine) {
  const fx = await serve([]),
    host = fx.fake,
    browser = await engine.launch(),
    errors = [],
    summary = { engine: engine.name() };
  try {
    host.keepTrace(false);
    const history = ['old', 'new', 'empty'].map((provider, i) => ({
      t: new Date(Date.now() - 18000 - i).toISOString(),
      route_id: 2100 + i,
      agent: 'codex',
      model: 'example',
      provider,
      status: 200,
      in: 30,
      out: 20,
    }));
    host.setLedger(history, { calls: 3, errors: 0, canceled: 0, input: 90, output: 60 });
    const surfaces = [];
    for (const scope of ['embedded', 'standalone']) surfaces.push(await open(browser, fx, scope, errors));
    const both = (fn) => Promise.all(surfaces.map(({ frame, page, scope }) => fn(frame, page, scope)));
    const until = (fn, arg) => both((frame) => frame.waitForFunction(fn, arg));
    const read = (fn) => both((frame) => frame.evaluate(fn));
    const stamp = new Date().toISOString();
    const route = (id, phase, provider = 'old', extra = {}) => ({
      id,
      time: stamp,
      phase,
      agent: 'codex',
      provider,
      model: 'fixture-private-model',
      attempt: 1,
      ...extra,
    });
    const trace = (id, extra) => ({
      id: parseInt(id, 36),
      time: stamp,
      agent: 'codex',
      provider: 'old',
      model: 'fixture-private-model',
      tries: [{ model: 'fixture-private-model', start: stamp }],
      ...extra,
    });
    assert.equal(host.streamCount(), 2);
    await both(async (frame) => {
      const diagnostics = frame.locator('[data-diagnostics]');
      assert.equal(await diagnostics.locator('input').isChecked(), false);
      assert.equal(await diagnostics.locator('[data-log-actions]').isVisible(), false);
      await frame.evaluate(() => document.querySelector('[data-diagnostics] input').click());
    });
    assert.deepEqual(await read(() => vaneBirdMotion.liveState().rules.busyActions), [false, false]);
    host.publish([route('long', 'responding')]);
    await until(() => activityRows.size === 1 && vaneBirdMotion.liveState().key === 'output');
    // No business kind in the SSE payload. Only trace supplies the purpose.
    host.publish(
      [route('tool', 'attempt_done', 'search', { failed: true }), route('tool', 'done', 'search', { failed: true })],
      [trace('tool', { kind: 'web_search', done: true, error: 'fixture', provider: 'search' })]
    );
    await until(() => auxiliary.get('tool')?.purpose === 'search' && $('live-entries').textContent.includes('搜索'));
    assert.deepEqual(
      await read(() => [activityRows.size, !!traces.tool, vaneBirdMotion.liveState().key, archiveSummary.errors]),
      [
        [1, false, 'output', 0],
        [1, false, 'output', 0],
      ]
    );
    host.traceStatus(403);
    host.publish([
      route('mcp', 'done', 'old', { kind: 'mcp', failed: true }),
      route('maybe', 'attempt_done'),
      route('maybe', 'done'),
    ]);
    await until(() => auxiliary.get('maybe')?.purpose === 'pending' && traceAccess === 'denied');
    host.traceStatus(200);
    host.publish([], [trace('maybe', { kind: 'collab_spawn', done: true, status: 200 })]);
    await until(() => traces.maybe?.status === 'ok' && !auxiliary.has('maybe'));
    summary.purposes = await read(() => [...auxiliary.values()].map((r) => r.purpose).sort());
    assert.deepEqual(summary.purposes, [
      ['mcp', 'search'],
      ['mcp', 'search'],
    ]);
    // An open request follows the same ID, even without a second trace.
    host.traceStatus(403);
    host.publish([route('track', 'attempt', 'new')]);
    await until(() => !!traces.track && traceAccess === 'denied');
    await both(async (frame) => {
      await frame.locator('#providers .node-card').filter({ hasText: 'new' }).click();
      await frame.locator('[data-record="track"]').click();
      await frame.waitForFunction(() => state.inspect === 'record' && state.selected === 'track');
    });
    host.publish([route('track', 'attempt_done', 'new', { status: 429, failed: true })]);
    await until(
      () =>
        stageOf(liveFlows().find((f) => f.id === 'track')) === 'result' && vaneBirdMotion.liveState().key === 'dispatch'
    );
    host.publish([
      route('track', 'attempt', 'old', { attempt: 2 }),
      route('track', 'attempt_done', 'new', { status: 429, attempt: 1 }),
    ]);
    await until(() => activityRows.get('track')?.attempt === 2 && vaneBirdMotion.liveState().key === 'retry');
    summary.follow = await read(() => [
      state.inspect,
      state.selected === 'track',
      nameOf(traces.track.target),
      traces.track.tries.length,
      routeSignal().attempt,
    ]);
    for (const observed of summary.follow) assert.deepEqual(observed, ['record', true, 'old', 2, 2]);
    host.publish([
      route('track', 'responding', 'old', { attempt: 2, ttft_ms: 90 }),
      route('track', 'attempt', 'old', { attempt: 2 }),
    ]);
    await until(() => activityRows.get('track').phase === 'responding' && routeSignal().id === 'track');
    host.publish([
      route('track', 'done', 'old', { status: 200, attempt: 2 }),
      route('track', 'done', 'old', { status: 502, attempt: 2 }),
    ]);
    await until(() => traces.track.status === 'ok' && requestScope.result?.id === 'track');
    assert.deepEqual(await read(() => [activityRows.size, requestScope.result.result]), [
      [1, 'success'],
      [1, 'success'],
    ]);
    await both(async (frame) => {
      await frame.evaluate(() => returnLevel());
      await frame.waitForFunction(
        () => state.inspect === 'node' && !liveFlows().some(flowInFocus) && routeSignal().phase === 'idle'
      );
      await frame.evaluate(() => returnLevel(true));
    });
    host.publish([route('two', 'attempt'), route('two', 'done', 'old', { status: 200, failed: true })]);
    await until(() => traces.two?.status === 'failure' && requestScope.summary === '失败 1');
    assert.deepEqual(
      await read(() => [vaneBirdMotion.liveState().key, !!requestScope.result, !!requestScope.pending]),
      [
        ['output', false, false],
        ['output', false, false],
      ]
    );
    host.publish([route('long', 'done', 'old', { status: 200 })]);
    await until(() => activityRows.size === 0 && !requestScope.result);
    // Same-batch, opposite-order and split-frame cases must end neutrally.
    for (let i = 0; i < 4; i++) {
      const a = 'aa' + i,
        b = 'bb' + i;
      host.publish([route(a, 'responding'), route(b, 'attempt')]);
      await until(() => activityRows.size === 2);
      const end = [route(a, 'done', 'old', { status: 200 }), route(b, 'done', 'old', { status: 502 })];
      if (i % 2) end.reverse();
      if (i > 1) {
        host.publish([end[0]]);
        await wait(58);
        host.publish([end[1]]);
      } else host.publish(end);
      await until(() => !activityRows.size && requestScope.summary === '完成 1 · 失败 1');
      await wait(325);
      assert.deepEqual(await read(() => !!(requestScope.pending || requestScope.result)), [false, false]);
    }
    // A short idle gap must not queue an obsolete result.
    host.publish([route('gap', 'responding')]);
    await until(() => activityRows.size === 1);
    host.publish([route('gap', 'done', 'old', { status: 200 })]);
    await until(() => !!requestScope.pending);
    await wait(100);
    host.publish([route('keep', 'responding')]);
    await until(() => !!activityRows.get('keep'));
    await wait(350);
    assert.deepEqual(await read(() => [vaneBirdMotion.liveState().key, !!requestScope.result]), [
      ['output', false],
      ['output', false],
    ]);
    host.publish([route('keep', 'done')]);
    await until(() => traces.keep?.status === 'stale' && !requestScope.pending);
    // Two tries can enter and leave within one presentation frame. A trace
    // refusal must not discard the 429 or invent successful output.
    host.publish([
      route('bat', 'attempt', 'old'),
      route('bat', 'attempt_done', 'old', { status: 429, failed: true }),
      route('bat', 'attempt', 'new', { attempt: 2 }),
      route('bat', 'responding', 'new', { attempt: 2, ttft_ms: 41 }),
      route('bat', 'attempt_done', 'new', { attempt: 2, status: 502, failed: true }),
      route('bat', 'done', 'new', { attempt: 2, status: 502, failed: true }),
    ]);
    await until(() => traces.bat?.status === 'failure' && !activityRows.size);
    for (const attempts of await read(() => traces.bat.tries.map((t) => [t.httpStatus, t.first])))
      assert.deepEqual(attempts, [
        [429, null],
        [502, 41],
      ]);
    // Skip a cursor, refuse an old snapshot, then reject a cursor and restart the gateway.
    host.stale([route('keep', 'responding')]);
    host.gap();
    host.publish([route('back', 'responding')]);
    await until(() => connection === 'online' && activityRows.has('back') && !activityRows.has('keep'));
    let streams = host.metrics.streams;
    host.expire();
    for (let i = 0; i < 80 && host.metrics.streams < streams + 2; i++) await wait(100);
    assert.equal(host.streamCount(), 2);
    host.restart([route('keep', 'attempt')]);
    await until(
      () =>
        connection === 'online' &&
        activityRows.get('keep')?.phase === 'attempt' &&
        activityRows.size === 1 &&
        !requestScope.result
    );
    const embed = surfaces[0].page;
    const visibility = (visible) =>
      embed.evaluate(
        (visible) =>
          document
            .querySelector('iframe')
            .contentWindow.postMessage({ magpie: 1, event: 'visibility', data: { visible } }, '*'),
        visible
      );
    await visibility(false);
    await surfaces[0].frame.waitForFunction(() => !pageVisible() && !requestScope.pending && !flowFrame);
    for (let i = 0; i < 80 && host.streamCount() !== 1; i++) await wait(100);
    assert.equal(host.streamCount(), 1, 'Hidden client must unsubscribe');
    const priorSubscriptions = host.metrics.streams;
    host.publish([route('keep', 'done', 'old', { status: 200 }), route('next', 'responding')]);
    await visibility(true);
    await until(
      () => activityRows.size === 1 && activityRows.has('next') && !requestScope.result && !requestScope.pending
    );
    // The snapshot can arrive before the replacement event subscription.
    // Publish the disposable diagnostic events only once both clients listen.
    for (let i = 0; i < 80 && host.streamCount() !== 2; i++) await wait(100);
    assert.equal(host.streamCount(), 2);
    assert.ok(host.metrics.streams > priorSubscriptions);
    // A diagnostic log has a fixed lifetime and does not expose host values.
    host.publish(
      Array.from({ length: 560 }, (_, i) => route('discard' + i, 'done', 'private-target', { kind: 'mcp' }))
    );
    await until(() => auxiliary.has('discard559'));
    summary.entries = await both(async (frame, page, scope) => {
      const button = frame.locator('[data-log-export]');
      let exported;
      if (scope === 'embedded') {
        await button.evaluate((b) => b.click());
        exported = await frame.locator('[data-log-text]').inputValue();
      } else {
        const [download] = await Promise.all([page.waitForEvent('download'), button.evaluate((b) => b.click())]);
        exported = require('node:fs').readFileSync(await download.path(), 'utf8');
      }
      const { entries } = JSON.parse(exported);
      assert.equal(entries.length, 512);
      assert(!/discard|private-target|fixture-private-model|codex|\d{4}-\d{2}-\d{2}|credential|apiKey/.test(exported));
      assert(entries.every((e) => Number.isFinite(e.elapsedMs) && (!e.request || Number.isInteger(e.request))));
      await frame.locator('[data-diagnostics] input').evaluate((el) => el.click());
      assert.equal(await frame.locator('[data-log-text]').inputValue(), '');
      return entries.length;
    });
    summary.streams = host.streamCount();
    assert.equal(summary.streams, 2);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(summary));
  } finally {
    await browser.close();
    fx.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await run(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
