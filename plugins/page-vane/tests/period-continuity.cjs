'use strict';
// Move the clock in the test document only. Ledger zones, startup, requests and
// resets still go through the real service in a disposable profile.
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function open(browser, url, embedded, errors, instant) {
  const p = await browser.newPage({
    viewport: { width: embedded ? 1100 : 540, height: 800 },
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
  });
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  if (instant)
    await p.addInitScript((t) => {
      const start = Date.now;
      const offset = t - start();
      Date.now = () => start() + offset;
    }, instant);
  let board = p.mainFrame();
  if (embedded) {
    const host = new URL('test-host', url).href;
    await p.route(host, (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<iframe sandbox="allow-scripts" style="width:100%;height:100%;position:fixed;inset:0;border:0" src="${url}&presentation=embedded"></iframe>`,
      }),
    );
    await p.goto(host);
    board = await (await p.locator('iframe').elementHandle()).contentFrame();
  } else await p.goto(url);
  await board.waitForFunction(
    () =>
      typeof connection !== 'undefined' &&
      connection === 'online' &&
      archiveState === 'ready' &&
      document.querySelector('[data-reading="0"]'),
  );
  return { p, board };
}

async function calendar(browser, fx, embedded, errors) {
  // In New York the ledger day beginning March 7 at 04:00 lasts 23 hours.
  const at = Date.parse('2026-03-08T08:00:00Z');
  const march6 = Date.parse('2026-03-06T09:00:00Z'),
    march7 = Date.parse('2026-03-07T09:00:00Z');
  const cases = [
    ['yesterday', march6, march7, false],
    ['today', march7, at, true],
    ['7d', Date.parse('2026-03-01T09:00:00Z'), Date.parse('2026-03-02T09:00:00Z'), true],
    ['30d', Date.parse('2026-02-06T09:00:00Z'), Date.parse('2026-02-07T09:00:00Z'), true],
    ['custom&from=2026-03-07&to=2026-03-07', march7, march7, false],
    ['custom&from=2026-03-06&to=2026-03-06', march6, march6, false],
  ];
  for (const [query, from, to, live] of cases) {
    const { p, board } = await open(browser, fx.url + '?window=' + query, embedded, errors, at - 3000);
    const read = () =>
      board.evaluate(() => ({
        start: state.period.start,
        end: state.period.end,
        day: ledgerDay(Date.now()),
        live: state.period.live,
        range: state.period.request,
        zone,
        dayStart,
      }));
    const first = await read();
    assert.equal(first.zone, 'America/New_York');
    assert.equal(first.dayStart, 4);
    assert.equal(first.day, '2026-03-07');
    assert.equal(first.start, from);
    const old = fx.fake.metrics.ledgers.length;
    await board.waitForFunction((t) => Date.now() >= t + 450 && archiveState === 'ready' && !windowRead, at);
    const last = await read();
    assert.equal(last.day, '2026-03-08');
    assert.equal(last.start, to, query);
    assert.equal(last.live, live, query);
    const reads = fx.fake.metrics.ledgers.slice(old);
    if (query === 'yesterday') {
      assert.equal(first.range, '2026-03-06..2026-03-06');
      assert.equal(last.range, '2026-03-07..2026-03-07');
      assert.equal(last.end, at);
    }
    if (query.startsWith('custom')) assert.equal(first.range, last.range);
    if (first.live || query === 'yesterday') {
      assert(reads.length >= 2 && reads.every((row) => row.period === last.range), query);
    } else assert.equal(reads.length, 0, 'No repeat reads of fixed history');
    console.log(
      JSON.stringify({
        engine: browser.browserType().name(),
        scope: embedded ? 'embedded' : 'standalone',
        query,
        first,
        last,
        reads: reads.length,
      }),
    );
    await p.close();
  }
}

// Hold a pre-boundary response after it has reached the document. The old
// totals and the old replay must not return when the response is released.
async function expireReplay(browser, fx, embedded, errors, rolling) {
  const f = fx.fake;
  const boundary = Date.parse('2026-03-08T08:00:00Z');
  const time = new Date(boundary - 100000).toISOString();
  const totals = (calls) => ({ calls, errors: 0, canceled: 0, input: calls * 5, output: 0 });
  const archived = {
    route_id: 41,
    t: time,
    model: 'demo',
    agent: 'codex',
    provider: 'brook',
    status: 200,
    ms: 164,
    in: 5,
  };
  const active = {
    id: 'zl',
    time,
    agent: 'codex',
    provider: 'river',
    model: 'demo',
    phase: 'responding',
    attempt: 1,
  };
  f.setLedger([archived], totals(1));
  f.traceStatus(200);
  f.publish(
    [active],
    [
      {
        ...archived,
        id: 41,
        time,
        done: true,
        tries: [{ model: 'demo', provider: 'brook', start: time, ms: 164, status: 200, done: true }],
      },
    ],
  );
  const query = rolling ? '1' : 'today';
  const { p, board } = await open(browser, fx.url + '?window=' + query, embedded, errors, boundary - 30000);
  try {
    await board.waitForFunction(() => traces['15']?.tries.length && activityRows.has('zl'));
    await board.locator('[data-record="15"]').click();
    await board.locator('[data-replay=start]').click();
    await board.waitForFunction(() => !!state.playback);
    if (rolling) {
      // The moving one-hour range keeps the same request key after a wake.
      f.setLedger([], totals(0));
      await board.evaluate((t) => {
        Date.now = () => t;
        return refreshArchive();
      }, boundary + 3600000);
    } else {
      await board.evaluate(() => {
        const original = window.fetch;
        window.fetch = async (...args) => {
          const result = await original(...args);
          if (String(args[0]).startsWith('api/archive?')) {
            window.fetch = original;
            await new Promise((resolve) => {
              window.deliver = resolve;
            });
          }
          return result;
        };
        void refreshArchive();
      });
      await board.waitForFunction(() => typeof window.deliver === 'function');
      f.setLedger([], totals(0));
      await board.evaluate((t) => {
        Date.now = () => t;
        window.deliver();
      }, boundary + 2000);
    }
    await board.waitForFunction(
      (t) =>
        state.period.start === t &&
        !windowRead &&
        archiveState === 'ready' &&
        !state.playback &&
        state.inspect === 'overview' &&
        !document.querySelector('[data-record="15"]') &&
        document.querySelector('[data-reading="0"] .metric-value').textContent === '0' &&
        $('live-metric-value').textContent === '1' &&
        logicalFlows.length === 1 &&
        logicalFlows[0].id === 'zl',
      boundary,
    );
    assert.equal(f.streamCount(), 1);
    console.log(
      JSON.stringify({
        engine: browser.browserType().name(),
        scope: embedded ? 'embedded' : 'standalone',
        case: rolling ? 'expired-hour' : 'cross-day-response',
        expiredReplayClosed: true,
        previousTotalsDiscarded: true,
        active: 1,
      }),
    );
  } finally {
    await p.close();
    f.publish([{ ...active, phase: 'done', status: 200 }]);
    f.traceStatus(403);
  }
}

async function readings(browser, fx, embedded, errors) {
  const f = fx.fake,
    time = new Date().toISOString();
  const entry = {
    t: time,
    route_id: 22,
    agent: 'codex',
    provider: 'brook',
    in: 12,
    out: 4,
    ms: 300,
    ttft_ms: 100,
    status: 200,
  };
  const totals = (n) => ({ calls: n, input: n * 12, output: n * 4, errors: 0, canceled: 0 });
  f.setLedger([entry], totals(1));
  const { p, board } = await open(browser, fx.url + '?window=24', embedded, errors);
  const trigger = board.locator('[data-reading="0"]');
  await trigger.focus();
  await trigger.press('Enter');
  const detail = board.locator('#metric-detail');
  await detail.waitFor({ state: 'visible' });
  const value = detail.locator('header span');
  assert.equal(await value.innerText(), '1');
  await board.evaluate(() => (window.trigger = document.querySelector('[data-reading="0"]')));
  const event = { id: 'rp', agent: 'codex', provider: 'brook', time, phase: 'responding', attempt: 1 };
  f.publish([event]);
  await board.waitForFunction(() => $('live-metric-value').innerText === '1');
  const stable = () =>
    board.evaluate(
      () =>
        trigger.isConnected &&
        document.activeElement === trigger &&
        trigger.getAttribute('aria-expanded') === 'true' &&
        $('metric-detail').matches(':popover-open'),
    );
  assert(await stable());
  f.setLedger([{ ...entry, route_id: parseInt(event.id, 36) }, entry], totals(2));
  f.publish([{ ...event, phase: 'done', status: 200 }]);
  await board.waitForFunction(() => $('metric-detail').querySelector('header span')?.textContent === '2');
  assert(await stable());
  assert.equal(await trigger.locator('.metric-value').innerText(), '2');
  await trigger.press('Escape');
  await detail.waitFor({ state: 'hidden' });
  await board.waitForFunction(() => trigger.getAttribute('aria-expanded') === 'false');
  assert(await board.evaluate(() => document.activeElement === trigger));
  for (const id of [1, 2, 3]) {
    const button = board.locator('[data-reading="' + id + '"]');
    await button.focus();
    await button.press('Enter');
    await detail.waitFor({ state: 'visible' });
    await board.evaluate(() => render());
    assert.equal(await value.textContent(), await button.locator('.metric-value').textContent());
    await button.press('Enter');
    await detail.waitFor({ state: 'hidden' });
  }
  console.log(
    JSON.stringify({
      engine: browser.browserType().name(),
      scope: embedded ? 'embedded' : 'standalone',
      metrics: 4,
      counts: [1, 2],
      focus: true,
    }),
  );
  await p.close();
}
(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const embedded of [true, false]) {
        const f = await serve([], 900, process.env.VANE_PACKAGE);
        const errors = [];
        try {
          f.fake.keepTrace(false);
          f.fake.traceStatus(403);
          writeFileSync(
            join(dirname(f.providerFile), 'settings.json'),
            JSON.stringify({ timeZone: 'America/New_York', dayStart: 4 }),
          );
          await calendar(browser, f, embedded, errors);
          await expireReplay(browser, f, embedded, errors, false);
          await expireReplay(browser, f, embedded, errors, true);
          await readings(browser, f, embedded, errors);
          assert.deepEqual(errors, []);
        } finally {
          f.stop();
        }
      }
    } finally {
      await browser.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
