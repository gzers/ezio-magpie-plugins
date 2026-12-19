'use strict';
// Exercise live traffic without injecting any presentation state into the board.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { setTimeout: wait } = require('node:timers/promises');
const serve = require('./serve-fixture.cjs');

async function run(engine, embedded) {
  const fx = await serve([]),
    browser = await engine.launch();
  const scope = embedded ? 'embedded' : 'standalone';
  const results = { engine: engine.name(), scope };
  const errors = [];
  try {
    const host = fx.fake;
    host.keepTrace(false);
    host.traceStatus(403);
    const history = Array.from({ length: 4 }, (_, i) => ({
      t: new Date(Date.now() - 10000 - i).toISOString(),
      route_id: 110 + i,
      agent: 'agent' + i,
      provider: 'pool' + i,
      model: 'test',
      status: 200,
      in: 1,
      out: 4,
    }));
    host.setLedger(history, { calls: 4, errors: 0, canceled: 0, input: 4, output: 16 });
    const viewport = embedded ? { width: 1100, height: 760 } : { width: 540, height: 960 };
    const page = await browser.newPage({ viewport, colorScheme: embedded ? 'dark' : 'light', hasTouch: !embedded });
    page.setDefaultTimeout(10500);
    page.on('pageerror', (err) => errors.push(err.message));
    let frame;
    if (embedded) {
      const home = fx.url + 'host';
      await page.route(home, (r) =>
        r.fulfill({
          contentType: 'text/html',
          body: `<style>*{margin:0;border:0}iframe{width:100vw;height:100vh}</style><iframe name="board" sandbox="allow-scripts" src="${fx.url}?presentation=embedded"></iframe>`,
        })
      );
      await page.goto(home);
      frame = page.frame({ name: 'board' });
    } else {
      await page.goto(fx.url);
      frame = page.mainFrame();
    }
    const until = (fn, arg) => frame.waitForFunction(fn, arg);
    const read = (fn, arg) => frame.evaluate(fn, arg);
    const shot = async (name) => {
      if (process.env.VANE_SCREEN_DIR && engine === chromium)
        await page.screenshot({ path: process.env.VANE_SCREEN_DIR + '/' + scope + '-' + name + '.png' });
    };
    const click = (selector) => (embedded ? frame.locator(selector).click() : frame.locator(selector).tap());
    const time = new Map();
    const row = (id, phase, provider = 'pool0', agent = 'agent0', args = {}) => {
      if (!time.has(id)) time.set(id, new Date().toISOString());
      return {
        id,
        phase,
        agent,
        provider,
        time: time.get(id),
        attempt: 1,
        model: 'test',
        ...(phase === 'done' ? { status: 200 } : {}),
        ...args,
      };
    };
    const send = (...events) => host.publish(events);
    const drained = () =>
      until(
        () =>
          !activityRows.size &&
          !logicalFlows.length &&
          !flowClocks.size &&
          !document.querySelector('.current-marker,.current-cluster,.travelling-light')
      );
    await until(
      () =>
        typeof wireEdges !== 'undefined' &&
        connection === 'online' &&
        archiveState === 'ready' &&
        wireEdges.length >= 8 &&
        wireEdges.every((e) => e.traffic === 1)
    );
    assert.equal(host.streamCount(), 1);
    const broadcast = (prefix, first, n, phase) =>
      Array.from({ length: n }, (_, i) => row(prefix + (first + i), phase));
    const snapshot = async (n) => {
      await until(
        (n) =>
          logicalFlows.length === n &&
          paintedFlows.length === 2 &&
          paintedFlows.every(
            (group) =>
              group.id === 'q0' &&
              group.rows.length === n &&
              group.marker.isConnected &&
              group.cluster?.group.isConnected
          ),
        n
      );
      return read(() => {
        const leader = logicalFlows.find((r) => r.id === 'q0');
        const edges = paintedFlows.filter((g) => !g.selected);
        window.firstPair ??= {
          clock: leader.clock,
          markers: edges.map((g) => g.marker),
          elapsed: leader.clock.elapsed,
        };
        return {
          rows: logicalFlows.length,
          beams: paintedFlows.length,
          heads: document.querySelectorAll('.current-cluster').length,
          clock: leader.clock === window.firstPair.clock && leader.clock.elapsed >= window.firstPair.elapsed,
          markers: edges.length === 2 && edges.every((g) => window.firstPair.markers.includes(g.marker)),
          reached: edges.every((g) => Number(getComputedStyle(g.marker).opacity) > 0 && g.connection === 1),
          bounded: edges.every((g) => Math.abs(g.lanes.get(g.entry)) <= g.entry.width / 2),
        };
      });
    };
    send(row('q0', 'responding'));
    results.series = [await snapshot(1)];
    send(...broadcast('q', 1, 3, 'responding'));
    results.series.push(await snapshot(4));
    send(...broadcast('q', 4, 8, 'responding'));
    results.series.push(await snapshot(12));
    await click('#live-metric');
    const live = '#live-entries [data-live-record]';
    assert.equal(await frame.locator(live).count(), 12);
    await frame.locator(live).nth(11).focus();
    send(row('hold', 'attempt'));
    await until(
      () => activityRows.size === 13 && $('live-entries').querySelectorAll('[data-live-record]').length === 13
    );
    assert.equal(await read(() => document.activeElement.dataset.liveRecord), 'q11');
    await shot('live');
    await click('#live-entries [data-live-record="q11"]');
    await until(
      () =>
        state.inspect === 'record' && state.selected === 'q11' && paintedFlows.filter((g) => g.selected).length === 2
    );
    const counts = await read(() =>
      paintedFlows
        .filter((g) => g.returning)
        .map((g) => g.rows.length)
        .sort((a, b) => a - b)
    );
    assert.deepEqual(counts, [1, 1, 11, 11]);
    await read(() => returnLevel(true));
    send(row('hold', 'done'));
    await page.setViewportSize({ ...viewport, width: viewport.width + 35 });
    await wait(260);
    results.series.push(await snapshot(12));
    await page.setViewportSize(viewport);
    send(...broadcast('q', 1, 11, 'done'));
    results.series.push(await snapshot(1));
    for (const item of results.series)
      assert.deepEqual(item, {
        rows: item.rows,
        beams: 2,
        heads: 2,
        clock: true,
        markers: true,
        reached: true,
        bounded: true,
      });
    send(row('b', 'attempt'), row('c', 'attempt'));
    await until(
      () => paintedFlows.some((g) => g.tag === 'send') && document.querySelector('.mob-arrow[data-direction="both"]')
    );
    assert.equal(
      await read(() =>
        [...document.querySelectorAll('#plot .node-card[data-busy]')].every((el) => el.dataset.traffic === 'both')
      ),
      true
    );
    send(row('c', 'done'));
    await until(
      () => paintedFlows.some((g) => g.tag === 'hold') && document.querySelector('.mob-arrow[data-direction="return"]')
    );
    results.both = await read(() => ({
      active: activityRows.size,
      spoken: $('live-metric').getAttribute('aria-label'),
      moving: paintedFlows.filter((g) => g.returning).length,
      waiting: paintedFlows.filter((g) => g.tag === 'hold' && g.marker.classList.contains('at-port')).length,
    }));
    assert.match(results.both.spoken, /1 待首内容.*1 回传/);
    assert.equal(results.both.waiting, 1);
    assert.equal(results.both.moving, 2);
    await shot('mixed');
    await click('#live-metric');
    await click('#live-entries [data-live-record="b"]');
    await until(() => state.selected === 'b' && paintedFlows.some((g) => g.selected && g.tag === 'hold'));
    assert.equal(await read(() => routeSignal().id), 'b');
    send(row('b', 'attempt_done', 'pool0', 'agent0', { status: 429, failed: true }));
    await until(
      () => $('live-state').textContent.includes('待结果') && !$('live-state').textContent.includes('待首内容')
    );
    send(row('b', 'attempt', 'pool1', 'agent0', { attempt: 2 }));
    await until(() => logicalFlows.some((r) => r.id === 'b' && r.fromHub && r.attempt === 2) && state.selected === 'b');
    send(row('b', 'done', 'pool1', 'agent0', { attempt: 2 }));
    await read(() => returnLevel(true));
    send(row('q0', 'done'));
    await drained();
    send(...broadcast('w', 0, 12, 'attempt'));
    await until(
      () =>
        flowClocks.size === 12 &&
        paintedFlows.length === 1 &&
        paintedFlows[0].tag === 'hold' &&
        paintedFlows[0].rows.length === 12
    );
    send(...broadcast('w', 0, 6, 'responding'));
    await until(() => paintedFlows.length === 3 && paintedFlows.every((g) => g.rows.length === 6));
    results.split = await read(() => [
      $('live-state').textContent,
      flowClocks.size,
      paintedFlows.map((g) => g.tag).sort(),
    ]);
    assert.match(results.split[0], /6 待首内容.*6 回传/);
    send(...broadcast('w', 0, 12, 'done'));
    await drained();
    const six = (phase) => Array.from({ length: 6 }, (_, i) => row('d' + i, phase, 'cold' + i, 'agent' + i));
    send(...six('responding'));
    await until(
      () => activityRows.size === 6 && $('node-overflow').querySelectorAll('[data-live-record]').length === 2
    );
    results.folding = await read(() => ({
      summary: $('node-overflow-toggle').textContent,
      active: document.querySelectorAll('.mob-row.active-row').length,
      folded: [...$('node-overflow').querySelectorAll('[data-live-record]')].map((e) => e.dataset.liveRecord),
      recent: document.querySelectorAll('#requests [data-record]').length,
      requests: archiveSummary.calls,
      paths: document.querySelectorAll('.mob-row').length,
    }));
    assert.equal(results.folding.active, 6);
    assert.equal(results.folding.requests, 4);
    assert.equal(results.folding.recent, 5); // Four ledger pairs, the previous retry awaiting its ledger, and six new pairs.
    assert.equal(results.folding.paths, 11);
    const hidden = results.folding.folded.at(-1);
    await click('#node-overflow-toggle');
    await click('#node-overflow [data-live-record="' + hidden + '"]');
    await until(
      (id) => state.selected === id && logicalFlows.some((r) => r.id === id && r.clientEdge && r.providerEdge),
      hidden
    );
    await read(() => returnLevel(true));
    send(...six('done'));
    await drained();
    await until(
      () => document.querySelectorAll('.mob-row').length === 11 && !document.querySelector('.mob-row.active-row')
    );
    assert.equal(
      await read(
        () => [...document.querySelectorAll('.mob-row')].filter((r) => r.textContent.includes('待归档')).length
      ),
      7
    );
    results.final = await read(() => [
      activityRows.size,
      flowClocks.size,
      logicalFlows.length,
      paintedFlows.length,
      archiveSummary.calls,
    ]);
    assert.deepEqual(results.final, [0, 0, 0, 0, 4]);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify(results));
  } finally {
    await browser.close();
    fx.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) for (const embedded of [true, false]) await run(engine, embedded);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
