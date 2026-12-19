// Synthetic contradictory, missing and terminal evidence. No personal request is sent.
'use strict';
const assert = require('node:assert/strict');
const pw = require(process.env.PLAYWRIGHT_MODULE),
  serve = require('./serve-fixture.cjs');
(async () => {
  for (const engine of [pw.chromium, pw.webkit]) {
    const fx = await serve([]),
      b = await engine.launch();
    try {
      const p = await b.newPage({ viewport: { width: 1100, height: 770 }, reducedMotion: 'no-preference' });
      p.setDefaultTimeout(11000);
      const f = fx.fake;
      f.keepTrace(false);
      const td = new Date().toISOString();
      f.setLedger([{ route_id: 99, agent: 'codex', provider: 'one', model: 'test', t: td, in: 1, status: 200 }], {
        calls: 1,
        errors: 0,
        input: 1,
        canceled: 0,
        output: 0,
      });
      await p.goto(fx.url);
      await p.waitForFunction(
        () =>
          typeof connection !== 'undefined' &&
          connection === 'online' &&
          archiveState === 'ready' &&
          vaneBirdMotion.boardGate?.settled
      );
      await p.waitForTimeout(3000);
      for (const [id, label, event, record] of [
        [960, 'noStatusAndTraceError', {}, { error: 'test' }],
        [961, '200ButTraceError', { status: 200 }, { error: 'test', status: 200 }],
        [962, '502NoBody', { status: 502, failed: true }, { status: 502, error: 'test' }],
        [963, 'cancelNoBody', { status: 499 }, { canceled: true, status: 499 }],
        [964, 'ok', { status: 200 }, { status: 200, ttft: 120 }],
        [965, '499TimedOut', { status: 499, failed: true }, { status: 499, error: 'timed out' }],
        [966, '502AfterContent', { status: 502, failed: true }, { status: 502, error: 'interrupted', ttft: 35 }],
        [967, 'partialResult', {}, {}],
      ]) {
        const time = new Date().toISOString(),
          key = id.toString(36),
          base = { id: key, time, provider: 'one', agent: 'codex', attempt: 1, model: 'test' };
        const trace = {
          ...base,
          id,
          done: true,
          ms: 161,
          ...record,
          order: [{ id: 'fixture', provider: 'one', kind: 'key', model: 'test' }],
          tries: [{ id: 'fixture', start: time, model: 'test', done: true, ms: 161, ...record }],
        };
        f.publish([{ ...base, phase: 'attempt' }]);
        await p.waitForTimeout(165);
        f.publish([{ ...base, ...event, phase: 'done' }], [trace]);
        await p.waitForFunction(
          (key) =>
            traceRecords.get(key)?.status !== 'active' && traces[key]?.source === 'trace' && !activityRows.has(key),
          key
        );
        await p.waitForTimeout(420);
        const x = await p.evaluate(
          (key) => ({
            event: eventRecords.get(key)?.status,
            trace: traceRecords.get(key)?.status,
            row: traces[key]?.status,
            terminal: terminalSignal?.result,
            board: document.querySelector('#chart').dataset.result,
            desired: vaneBirdMotion.liveState().key,
            attempt: traces[key].tries.at(-1).state,
            first: traces[key].tries.at(-1).first,
          }),
          key
        );
        const outcome =
          label === 'cancelNoBody' ? 'cancel' : label === 'ok' ? 'ok' : label === 'partialResult' ? 'stale' : 'failure';
        assert.equal(x.row, outcome, label);
        if (outcome !== 'ok') assert.notEqual(x.terminal, 'success', label);
        if (label === 'partialResult') {
          assert.equal(x.terminal, undefined);
          assert.equal(x.attempt, 'stale');
          assert.equal(await p.evaluate(() => !!requestScope.pending), false);
          console.log(JSON.stringify({ engine: engine.name(), label, x }));
          continue;
        }
        if (label !== '200ButTraceError' && label !== 'noStatusAndTraceError')
          assert.equal(x.terminal, outcome === 'ok' ? 'success' : outcome, label);
        const replay = await p.evaluate((key) => {
          state.inspect = 'record';
          state.selected = key;
          startPlayback();
          nextPlayback();
          return { label: playbackStep()?.label, live: routeSignal()?.result, flow: visibleFlows()[0]?.phase };
        }, key);
        await p.waitForTimeout(200);
        const visible = await p.evaluate(() => ({
          direction: document.querySelector('.current-marker.current-replay')?.dataset.direction,
          status: document.querySelector('#live-state').textContent.split('·')[1]?.trim(),
        }));
        const returned = label === 'ok' || label === '502AfterContent';
        assert.equal(replay.flow, returned ? 'responding' : 'attempt_done', label);
        assert.equal(visible.direction, returned ? 'return' : 'wait', label);
        assert.equal(visible.status, returned ? '← 回传' : '尝试结束', label);
        await p.evaluate(() => {
          stopPlayback(false);
          returnLevel(true);
        });
        console.log(JSON.stringify({ engine: engine.name(), label, x, replay, visible }));
      }
    } finally {
      await b.close();
      fx.stop();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
