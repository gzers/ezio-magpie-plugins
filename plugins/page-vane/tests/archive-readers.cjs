const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const serve = require('./serve-fixture.cjs');

async function verify() {
  const fixture = await serve([], 900, process.env.VANE_REPLAY_SOURCE);
  try {
    const timestamp = Date.now() - 86400000;
    const rows = Array.from({ length: 1005 }, (_, i) => ({
      route_id: 1005 - i, t: new Date(timestamp - i * 1000).toISOString(),
      agent: 'codex', provider: 'fixture', model: 'm', status: 200, in: 2, out: 1, ms: 500, ttft_ms: 250,
    }));
    fixture.fake.setLedger(rows, {
      calls: rows.length, errors: 0, canceled: 0, input: rows.length * 2, output: rows.length,
    }, 35);
    const html = await (await fetch(fixture.url)).text();
    const key = html.match(/<meta name="vane-api" content="([^"]+)"/)[1];
    async function read(period, signal, endpoint = 'archive') {
      const response = await fetch(new URL(`api/${endpoint}?window=${period}`, fixture.url), { headers: { 'X-Vane-Key': key }, signal });
      assert.equal(response.status, 200);
      return response.json();
    }

    const [embedded, standalone] = await Promise.all([read('last:24h'), read('last:24h')]);
    assert.deepEqual(embedded, standalone);
    assert.equal(embedded.p50, 250);
    assert.equal(embedded.pairs[0].count, rows.length);
    const simultaneous = fixture.fake.metrics.ledgers.length;

    const localDate = new Intl.DateTimeFormat('sv-SE').format(timestamp);
    const yesterday = `${localDate}..${localDate}`;
    const original = await read(yesterday);
    // A correction can keep the same row count, period, totals, and most recent timestamp.
    rows[500] = { ...rows[500], provider: 'recovered' };
    const corrected = await read(yesterday);
    const visible = corrected.pairs.find(row => row.provider === 'recovered')?.count || 0;
    assert.equal(original.pairs.length, 1);
    console.log('1,005 rows / two concurrent readers:', simultaneous, 'upstream reads; later corrected provider count:', visible);
    assert.deepEqual({ simultaneous, visible }, { simultaneous: 4, visible: 1 });

    const before = fixture.fake.metrics.ledgers.length;
    const cancel = new AbortController();
    const abandoned = assert.rejects(read('today', cancel.signal), { name: 'AbortError' });
    const surviving = read('today');
    const deadline = Date.now() + 2000;
    while (fixture.fake.metrics.ledgers.length === before && Date.now() < deadline) await delay(5);
    assert.ok(fixture.fake.metrics.ledgers.length > before);
    cancel.abort();
    await abandoned;
    assert.equal((await surviving).pairs.find(row => row.provider === 'recovered').count, 1);
    assert.equal(fixture.fake.metrics.ledgers.length - before, 4);

    const offset = fixture.fake.metrics.ledgers.length;
    const lastReader = new AbortController();
    const abandonedWindow = assert.rejects(read('7d', lastReader.signal), { name: 'AbortError' });
    const otherWindow = read('30d');
    const started = () => fixture.fake.metrics.ledgers.slice(offset).some(ledger => ledger.period === '7d');
    const until = Date.now() + 2000;
    while (!started() && Date.now() < until) await delay(5);
    assert.ok(started());
    lastReader.abort();
    await abandonedWindow;
    assert.equal((await otherWindow).summary.calls, rows.length);
    const windows = fixture.fake.metrics.ledgers.slice(offset);
    assert.equal(windows.filter(ledger => ledger.period === '7d').length, 1);
    assert.equal(windows.filter(ledger => ledger.period === '30d').length, 4);

    // The page's opt-in cache is short-lived. A second surface 700 ms later
    // verifies the head, and identical totals cannot mask corrections indefinitely.
    const shared = () => read('last:6h&share=1');
    const firstCheck = fixture.fake.metrics.ledgers.length;
    const initial = await shared();
    await delay(700);
    assert.deepEqual(await shared(), initial);
    assert.equal(fixture.fake.metrics.ledgers.length - firstCheck, 5);
    rows[500] = { ...rows[500], provider: 'late' };
    await delay(600);
    assert.equal((await shared()).pairs.find(p => p.provider === 'late').count, 1);
    assert.equal(fixture.fake.metrics.ledgers.length - firstCheck, 9);
    rows[0] = { ...rows[0], route_id: 6006, provider: 'new-head' };
    assert.equal((await shared()).pairs.find(p => p.provider === 'new-head').count, 1);
    const updatedTotals = { calls: rows.length, errors: 0, canceled: 0, input: rows.length * 2, output: rows.length + 5 };
    rows[500] = { ...rows[500], out: 6 };
    fixture.fake.setLedger(rows, updatedTotals);
    assert.equal((await shared()).pairs.find(p => p.provider === 'late').tokens, 8);
    console.log('Page overlap, 700 ms offset, expiry, changed head with same timestamp and late metering passed');

    fixture.fake.setOnline(false);
    await assert.rejects(read('today'));
    fixture.fake.setOnline(true);
    assert.equal((await read('today')).summary.calls, rows.length);
    console.log('Remaining reader, separate windows, last-reader cancellation and retry passed');

    for (const cache_read of [0, 100]) {
      const row = { ...rows[0], in: 0, out: 0, cache_read };
      fixture.fake.setLedger([row], { calls: 1, input: 0, output: 0, cache_read });
      const quick = await read('today', undefined, 'summary');
      const full = await read('today');
      assert.equal(quick.hasMetering, cache_read > 0);
      assert.equal(full.pairs[0].hasMetering, quick.hasMetering);
    }
  } finally { fixture.stop(); }
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
