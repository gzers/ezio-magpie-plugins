// Replays the same Magpie phases through an isolated gateway, Vane service and board.
// VANE_REPLAY_SOURCE may point at a clean checkout of plugins/page-vane for a comparison.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

const referenceRun = Boolean(process.env.VANE_REPLAY_SOURCE);
const request = (id, time, phase, provider, model, attempt, extra = {}) => ({
  id: id.toString(36), time, agent: 'codex', phase, provider, model, attempt, ...extra,
});
const wait = ms => new Promise(done => setTimeout(done, ms));

async function openBoard(page, url, scope) {
  if (scope === 'standalone') {
    await page.goto(url);
    return page.mainFrame();
  }
  const host = url + 'replay-host';
  await page.route(host, route => route.fulfill({ contentType: 'text/html', body:
    `<style>*{margin:0;border:0}iframe{width:100vw;height:100vh;display:block}</style><iframe sandbox="allow-scripts" src="${url}?presentation=embedded"></iframe>` }));
  await page.goto(host);
  return (await page.locator('iframe').elementHandle()).contentFrame();
}

async function checkQuickMetering(browser, scope) {
  const fixture = await serve([], 900, process.env.VANE_REPLAY_SOURCE);
  try {
    for (const cacheTokens of [0, 100]) {
      const row = { t: new Date().toISOString(), route_id: 7, agent: 'codex', provider: 'fixture', status: 200, cache_read: cacheTokens };
      fixture.fake.setLedger([row], { calls: 1, input: 0, output: 0, cache_read: cacheTokens });
      const page = await browser.newPage();
      let allowArchive;
      const barrier = new Promise(resolve => { allowArchive = resolve; });
      try {
        await page.route('**/api/archive?*', async route => { await barrier; await route.continue(); }, { times: 1 });
        const board = await openBoard(page, fixture.url, scope);
        await board.locator('[data-reading="0"] .metric-value').filter({ hasText: /^1$/ }).waitFor();
        const value = board.locator('[data-reading="1"] .metric-value');
        const quick = await value.textContent();
        allowArchive();
        await board.waitForFunction(() => archiveState === 'ready');
        await board.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const full = await value.textContent();
        console.log(JSON.stringify({ engine: browser.browserType().name(), scope, cacheTokens, quick, full }));
        const expected = cacheTokens ? '0' : '—';
        assert.equal(full, expected);
        if (!referenceRun) assert.equal(quick, expected);
      } finally { allowArchive(); await page.close(); }
    }
  } finally { fixture.stop(); }
}

async function run(browser, scope) {
  const fixture = await serve([], 900, process.env.VANE_REPLAY_SOURCE);
  const portrait = scope === 'standalone';
  const page = await browser.newPage({ viewport: portrait ? { width: 540, height: 960 } : { width: 1100, height: 760 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    const time = new Date().toISOString();
    const history = ['brook', 'lake'].map((provider, i) => ({ route_id: 710 + i, agent: 'codex', provider, t: time, model: 'seed', status: 200, in: 1, out: 1, ms: 100 }));
    fixture.fake.keepTrace(false);
    fixture.fake.setLedger(history, { calls: 2, errors: 0, canceled: 0, input: 2, output: 2 });
    const board = await openBoard(page, fixture.url, scope);
    await board.waitForFunction(() => document.querySelector('[data-reading="0"] .metric-value')?.textContent === '2' &&
      [...document.querySelectorAll('#providers .node-card')].every(card => card.style.getPropertyValue('--port-presence') === '1'));
    for (let n = 0; n < 100 && !fixture.fake.streamCount(); n++) await wait(20);
    assert.equal(fixture.fake.streamCount(), 1);

    // The wrappers keep call order and arguments. Date.now() in source and browser shares the local wall clock.
    await board.evaluate(() => {
      const probe = window.responseProbe = { received: {}, merges: 0 };
      const receiveEvent = receive, merge = syncRecords;
      receive = (row, signal) => {
        probe.received[`${row.id}:${row.attempt}:${row.phase}`] = Date.now();
        return receiveEvent(row, signal);
      };
      syncRecords = () => { probe.merges++; return merge(); };
    });

    const phases = [];
    async function step(row, { count, direction, provider = row.provider, records = [] }) {
      const start = Date.now();
      fixture.fake.publish([row], records);
      const result = await board.evaluate(({ row, count, direction, provider, start }) => new Promise(resolve => {
        function measure() {
          const live = document.querySelector('#live-metric-value').textContent;
          const request = document.querySelector(`#requests [data-record="${row.id}"]`);
          const status = request?.querySelector('.status');
          const marker = document.querySelector(`.current-marker[data-request="${row.id}"]`);
          const node = [...document.querySelectorAll('#providers .node-card')].find(card => card.querySelector('.node-title').textContent === provider);
          const terminal = row.phase === 'done';
          const received = window.responseProbe.received[`${row.id}:${row.attempt}:${row.phase}`];
          const correctStatus = terminal ? status && !status.dataset.phase : status?.dataset.phase === row.phase;
          const correctTarget = !provider || request?.querySelector('.request-route').textContent.includes(provider);
          const correctBusy = !provider || node?.hasAttribute('data-busy') === !terminal;
          const correctWire = (marker?.dataset.direction ?? null) === direction;
          if ((received && live === String(count) && correctStatus && correctTarget && correctBusy && correctWire) || Date.now() - start > 4000) {
            return resolve({ fromSourceMs: received == null ? null : received - start, toDomMs: received == null ? null : Date.now() - received,
              consistent: Boolean(received && live === String(count) && correctStatus && correctTarget && correctBusy && correctWire),
              actual: [live, status?.dataset.phase || status?.className, marker?.dataset.direction || null], model: node?.querySelector('.model-name')?.textContent });
          }
          requestAnimationFrame(measure);
        }
        measure();
      }), { row, count, direction, provider, start });
      assert.ok(result.consistent, JSON.stringify({ scope, row, count, direction, result }));
      phases.push({ phase: row.phase, attempt: row.attempt, ...result });
    }

    const first = 720, second = 721;
    const firstRow = (phase, provider, model, attempt, extra) => request(first, time, phase, provider, model, attempt, extra);
    const other = (phase, extra) => request(second, time, phase, 'brook', 'concurrent', 1, extra);
    // Deliberately withhold optional trace to distinguish SSE data from trace-only fields.
    fixture.fake.traceStatus(403);
    await step(firstRow('started', '', '', 0), { count: 1, direction: 'send' });
    await step(firstRow('attempt', 'lake', 'model-a', 1), { count: 1, direction: 'send' });
    await step(other('attempt'), { count: 2, direction: 'send' });
    await step(other('responding', { ttft_ms: 160 }), { count: 2, direction: 'return' });
    await step(firstRow('attempt_done', 'lake', 'model-a', 1, { status: 429, failed: true }), { count: 2, direction: referenceRun ? 'send' : 'wait' });
    await step(other('done', { status: 200, ms: 500 }), { count: 1, direction: null });
    await step(firstRow('attempt', 'brook', 'model-b', 2), { count: 1, direction: 'send' });
    await step(firstRow('responding', 'brook', 'model-b', 2, { ttft_ms: 220 }), { count: 1, direction: 'return' });
    const complete = Date.now();
    const finalRows = [
      { route_id: first, agent: 'codex', provider: 'brook', t: time, status: 200, model: 'model-b', in: 7, out: 3, ms: 800 },
      { route_id: second, agent: 'codex', provider: 'brook', t: time, status: 200, model: 'concurrent', in: 2, out: 2, ms: 500 },
    ];
    fixture.fake.setLedger([...finalRows, ...history], { calls: 4, errors: 0, canceled: 0, input: 11, output: 7 });
    await step(firstRow('done', 'brook', 'model-b', 2, { status: 200, ms: 800 }), { count: 0, direction: null });
    const archivedAfterMs = await board.evaluate(at => new Promise(resolve => {
      function observe() {
        if (document.querySelector('[data-reading="0"] .metric-value').textContent === '4') return resolve(Date.now() - at);
        if (Date.now() - at > 6000) return resolve(null);
        requestAnimationFrame(observe);
      }
      observe();
    }), complete);
    assert.notEqual(archivedAfterMs, null);

    const outcomes = [];
    for (const [id, failed] of [[730, true], [731, false]]) {
      const started = new Date().toISOString();
      const route = (phase, extra) => request(id, started, phase, 'lake', 'outcome-model', 1, extra);
      const rid = id.toString(36);
      const trace = { id, time: started, agent: 'codex', model: 'outcome-model', provider: 'lake',
        order: [{ id: 'seat', provider: 'lake', model: 'outcome-model', kind: 'key' }],
        tries: [{ id: 'seat', start: started, model: 'outcome-model' }] };
      // A previously read trace is still active when the source sends the final SSE events.
      fixture.fake.traceStatus(200);
      await step(route('attempt'), { count: 1, direction: 'send', records: [trace] });
      await board.waitForFunction(id => traceRecords.get(id)?.tries.length === 1, rid);
      fixture.fake.traceStatus(403);
      await step(route('attempt_done', { status: 499, failed, ms: 210 }), { count: 1, direction: referenceRun ? 'send' : 'wait' });
      const attempt = await board.evaluate(id => traces[id].tries[0].state, rid);
      await step(route('done', { status: 499, failed, ms: 225 }), { count: 0, direction: null });
      if (!referenceRun) await board.waitForFunction(id => requestScope.result?.id === id, rid, {timeout: 2500});
      const observed = await board.evaluate(id => ({ row: document.querySelector(`#requests [data-record="${id}"] .status`).classList[1],
        signal: document.querySelector('#chart').dataset.result, lastAttempt: traces[id].tries[0].state }), rid);
      outcomes.push({ failed, attempt, ...observed });
    }

    // A read returning 64 route changes is common after briefly falling behind the SSE cursor.
    fixture.fake.traceStatus(200);
    const burst = Array.from({ length: 64 }, (_, i) => request(1000 + i, time, 'attempt', i % 2 ? 'brook' : 'lake', 'burst', 1));
    const before = await board.evaluate(() => window.responseProbe.merges);
    const sent = Date.now();
    fixture.fake.publish(burst);
    await board.waitForFunction(() => document.querySelector('#live-metric-value').textContent === '64');
    const burstResult = await board.evaluate(({ before, sent }) => ({ count: 64, merges: window.responseProbe.merges - before, elapsedMs: Date.now() - sent }), { before, sent });
    console.log(JSON.stringify({ engine: browser.browserType().name(), scope, phases, archivedAfterMs, outcomes, burst: burstResult }));
    if (!referenceRun) {
      assert.ok(burstResult.merges < 64, 'the burst should not merge all records once for each individual event');
      assert.equal(phases[1].model, 'model-a');
      assert.equal(phases.find(row => row.phase === 'responding' && row.attempt === 2).model, 'model-b');
      for (const outcome of outcomes) {
        const expected = outcome.failed ? 'failure' : 'cancel';
        assert.equal(outcome.attempt, expected);
        assert.equal(outcome.row, expected);
        assert.equal(outcome.signal, expected);
        assert.equal(outcome.lastAttempt, expected);
      }
    }
    assert.deepEqual(errors, []);
  } finally { await page.close(); fixture.stop(); }
}

(async () => {
  const replay = process.argv[2] === 'metering' ? checkQuickMetering : run;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try { for (const scope of ['embedded', 'standalone']) await replay(browser, scope); }
    finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
