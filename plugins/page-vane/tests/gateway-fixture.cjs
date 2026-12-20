// Local deterministic protocol fixture for render load and playback checks.
const http = require('node:http');

async function gateway() {
  const streams = new Set();
  const muted = new WeakSet();
  const metrics = { ledgers: [], streams: 0, closed: 0 };
  let ledgerRows = null, ledgerTotals, ledgerDelay = 0;
  const book = [
    { route_id: 100, agent: 'codex', provider: 'brook', status: 429, handed_on: true, in: 3 },
    { route_id: 100, agent: 'codex', provider: 'lake', status: 200, in: 20, out: 12, ttft_ms: 900 },
    { route_id: 101, agent: 'claude', provider: 'lake', status: 200, in: 50, cache_read: 40, out: 5, ttft_ms: 1100 },
    { route_id: 102, agent: 'opencode', provider: 'brook', status: 503 },
    { route_id: 103, agent: 'codex', provider: 'brook', status: 499, canceled: true },
    { route_id: 104, agent: 'unknown-agent', provider: 'river', status: 200, in: 22, out: 6, ttft_ms: 1700 },
  ].map((r, i) => ({ t: new Date(Date.now() - (i + 1) * 60000).toISOString(), ms: 3100, model: 'fixture/model', ...r }));
  let epoch = 'fixture', pid = 1, snapshotOverride, rejects = 0;
  let routes = [], seq = 0, online = true, active = [], rateSamples = null, traceStatus = 200, keepTrace = true;
  const trace = {
    id: 100, time: book[1].t, agent: 'codex', model: 'fixture/model', served: 'actual', swapped: true, provider: 'brook', done: true, status: 200, ms: 3100, ttft: 900, firstText: 1100, out: 220, effort: 'high',
    group: { name: 'fixture-group', routing: 'order' }, rule: { n: 2, use: 'lake/model', folder: '/private/rule' },
    left: [{ id: 'secret3', provider: 'river', kind: 'key', model: 'fixture/model', window: 8000 }],
    tries: [{ id: 'secret1', model: 'fixture/model', start: book[1].t, status: 429, ms: 300, done: true, error: 'raw upstream body' },
      { id: 'secret2', model: 'fixture/model', wire: 'outgoing', served: 'actual', swapped: true, start: new Date(Date.parse(book[1].t) + 300).toISOString(), status: 200, ms: 2800, ttft: 600, done: true, net: { own: 20, send: 40, wait: 500, head: 560 } }],
    order: [{ id: 'secret1', model: 'fixture/model', provider: 'brook', kind: 'key' }, { id: 'secret2', model: 'fixture/model', provider: 'lake', kind: 'key' }],
    prompt: { tokens: 134, window: 256, counted: true, parts: [{ kind: 'chat', tokens: 55 }, { kind: 'results', tokens: 79, items: [{ name: 'raw file path', tokens: 79 }] }] },
  };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    function send(data, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); }
    if (!online) return send({}, 503);
    if (u.pathname.endsWith('/route-events/snapshot')) {
      const snapshot = snapshotOverride || { cursor: `${epoch}:${seq}`, routes: active };
      snapshotOverride = null;
      return send(snapshot);
    }
    if (u.pathname.endsWith('/route-events')) {
      if (rejects) { rejects--; return send({},409); }
      if (u.searchParams.get('after') !== `${epoch}:${seq}`) return send({}, 409);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.flushHeaders();
      const heartbeat = setInterval(() => {
        if (!muted.has(res)) res.write('event: heartbeat\ndata: {}\n\n');
      }, 1500);
      streams.add(res); metrics.streams++;
      res.on('close', () => { clearInterval(heartbeat); streams.delete(res); metrics.closed++; });
      return;
    }
    if (u.pathname.endsWith('/trace')) {
      if (traceStatus !== 200) return send({}, traceStatus);
      if (rateSamples) routes.forEach((route, i) => {
        const rate = rateSamples[i];
        if (rate === null) return;
        route.contentAt = (route.contentAt || 1000) + 1000;
        route.estTok = (route.estTok || 20) + rate;
      });
      return send({ pid, routes: keepTrace ? [trace, ...routes] : routes });
    }
    if (u.pathname.endsWith('/requests')) {
      const offset = +u.searchParams.get('offset'), limit = +u.searchParams.get('limit'), period = u.searchParams.get('period');
      metrics.ledgers.push({ period, limit });
      const rows = ledgerRows ?? (period.includes('..') ? [] : book);
      const totals = ledgerTotals ?? { calls: rows.length ? 5 : 0, errors: rows.length ? 1 : 0, canceled: rows.length ? 1 : 0,
        input: rows.length ? 95 : 0, output: rows.length ? 23 : 0 };
      const reply = () => send({ total: rows.length, ...totals, rows: rows.slice(offset, offset + limit) });
      return setTimeout(reply, ledgerRows ? ledgerDelay : period === 'all' && limit > 1 ? 700 : 0);
    }
    return send({}, 404);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    address: `127.0.0.1:${server.address().port}`, metrics, streamCount: () => streams.size,
    setLedger(rows, totals, delay = 0) { ledgerRows = rows; ledgerTotals = totals; ledgerDelay = delay; },
    // Simulate a stalled existing socket. New connections and snapshots still work.
    stallStreams() { for (const stream of streams) muted.add(stream); },
    gap() { seq++; },
    expire() { rejects = 1; for (const stream of streams) stream.write('event: reset\ndata: {}\n\n'); },
    stale(rows) { snapshotOverride = {cursor: `${epoch}:${Math.max(0,seq-1)}`, routes:rows}; },
    restart(rows = []) {
      pid++; epoch = 'fixture' + pid; seq = 0; active = rows; routes = []; rateSamples = null;
      for (const stream of streams) stream.end();
    },
    setOnline(value) { online = value; if (!online) streams.forEach(s => s.end()); },
    load(channelNames) {
      rateSamples = null;
      active = channelNames.map((provider, i) => ({ id: (200 + i).toString(36), time: new Date().toISOString(), agent: ['codex', 'claude', 'opencode'][i % 3],
        provider, phase: provider ? (i ? 'responding' : 'attempt') : 'started', model: 'fixture/model', attempt: provider ? 1 : 0 }));
      routes = active.map(r => ({ id: parseInt(r.id, 36), time: r.time, agent: r.agent, provider: r.provider, tries: [{ model: r.model }] }));
    },
    loadModels() {
      const fixtures = [
        ['brook', 'sonnet', 64], ['lake', 'deepseek-v4.1-flash', 181], ['lake', 'gpt-6.1-sol', 92],
        ['river', 'gpt-6.2-astra', 56], ['river', 'gpt-6.2-astra', 48], ['river', 'gpt-6.3-sol', 82], ['river', 'sonnet', null],
      ];
      rateSamples = fixtures.map(row => row[2]);
      active = fixtures.map(([provider, model, rate], i) => ({ id: (200 + i).toString(36), time: new Date().toISOString(), agent: ['codex', 'claude', 'opencode'][i % 3],
        provider, phase: rate === null ? 'attempt' : 'responding', model: `fixture/${model}`, attempt: 1 }));
      routes = active.map((r, i) => ({ id: parseInt(r.id, 36), time: r.time, agent: r.agent, provider: r.provider, model: r.model, tries: [{ model: fixtures[i][1] }] }));
    },
    traceStatus(value) { traceStatus = value; },
    keepTrace(value) { keepTrace = value; },
    finish(index) {
      const record = routes[index];
      if (record) {
        Object.assign(record, { done: true, status: 200, ms: 1520, ttft: 350, out: 220 });
        Object.assign(record.tries[0], { done: true, ms: 1480, ttft: 310, status: 200 });
      }
      this.event(index, 'done');
    },
    event(index, phase) {
      const route = { ...active[index], phase, status: phase === 'attempt_done' ? 429 : phase === 'done' ? 200 : undefined };
      // Keep one cursor sequence for both single updates and SSE batches.
      this.publish([route]);
    },
    publish(rows, records = []) {
      for (const record of records) {
        routes = routes.filter(previous => previous.id !== record.id);
        routes.push(record);
      }
      const events = rows.map(route => {
        const index = active.findIndex(previous => previous.id === route.id);
        if (['done', 'dropped'].includes(route.phase)) {
          if (index !== -1) active.splice(index, 1);
        } else if (index !== -1) active[index] = route;
        else active.push(route);
        const cursor = `${epoch}:${++seq}`;
        return `id: ${cursor}\nevent: route\ndata: ${JSON.stringify({ route, cursor, active: active.length })}\n\n`;
      });
      for (const stream of streams) if (!muted.has(stream)) stream.write(events.join(''));
    },
    stop() { streams.forEach(s => s.end()); server.closeAllConnections(); server.close(); },
  };
}
module.exports = gateway;
