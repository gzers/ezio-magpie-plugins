import { expect, test } from 'bun:test';
import { activity, archive, trace } from '../projection.mjs';
import { createToolController } from '../configuration/tools.mjs';

const t = '2026-01-15T12:00:00.000Z';
const base = { t, agent: 'fixture', status: 200 };
const executor = { ...base, route_id: 601, provider: 'fixture', model: 'executor', in: 20, out: 10, ms: 500, ttft_ms: 100 };
const advisor = { ...base, route_id: 601, provider: 'fixture', model: 'consultant', kind: 'advisor', in: 4, out: 3 };

function ledger(rows) {
  const result = archive(1);
  rows.forEach(result.add);
  return result.finish();
}

test('counts terminal requests and attributes every billed attempt to its provider', () => {
  const { pairs, records, timed, p50 } = ledger([
    { ...base, route_id: 10, provider: 'north', status: 429, handed_on: true, in: 7, cache_read: 90 },
    { ...base, route_id: 10, provider: 'south', in: 20, out: 13, ttft_ms: 400, ms: 1100, req: 'group', model: 'chosen', wire: 'outbound', served: 'reported' },
    { ...base, route_id: 11, provider: 'north', in: 8, out: 2, ttft_ms: 600, ms: 1500 },
    { ...base, route_id: 12, provider: 'north', status: 499, err: 'magpie stopped waiting', ttft_ms: 20 },
    { ...base, route_id: 13, provider: 'south', status: 499, canceled: true, ttft_ms: 9999 },
  ]);
  expect(pairs.find(p => p.provider === 'north')).toMatchObject({ count: 2, fail: 1, canceled: 0, tokens: 17 });
  expect(pairs.find(p => p.provider === 'south')).toMatchObject({ count: 2, fail: 0, canceled: 1, tokens: 33 });
  expect(records).toHaveLength(4);
  expect({ timed, p50 }).toEqual({ timed: 2, p50: 500 });
  expect(records[0]).toMatchObject({ id: 'a', provider: 'south', model: 'group', served: 'reported', ms: 1100, ttft: 400, tries: [] });
  expect(records.map(r => r.status)).toEqual(['ok', 'ok', 'failure', 'cancel']);
});

test('distinguishes Magpie timeouts from agent cancellations across recent routes, attempts and old ledger rows', () => {
  const reason = 'the agent canceled the request';
  for (const [error, expected] of [[reason, 'cancel'], ['magpie stopped waiting', 'failure'], ['', 'failure']]) {
    const record = trace({ id: 25, time: t, done: true, status: 499, error, tries: [{ done: true, status: 499, error }] });
    expect(record.status).toBe(expected);
    expect(record.tries[0].state).toBe(expected);
    expect(ledger([{ ...base, status: 499, err: error }]).records[0].status).toBe(expected);
  }
  expect(ledger([{ ...base, status: 499, err_type: 'agent_canceled' }]).records[0].status).toBe('cancel');
});

test('keeps cache-only attempt metering distinct from unreported usage and terminal coverage', () => {
  const { pairs } = ledger([
    { ...base, route_id: 1, provider: 'first', status: 429, handed_on: true, cache_read: 60 },
    { ...base, route_id: 1, provider: 'second', status: 503 },
  ]);
  expect(pairs[0]).toMatchObject({ count: 0, tokens: 0, hasMetering: true, known: 0, missing: 0 });
  expect(pairs[1]).toMatchObject({ count: 1, tokens: 0, hasMetering: false, known: 0, missing: 1 });
});

test('retains the same request ID and replays two timed attempts through different providers', () => {
  const id = 321, agent = 'fixture', first = { id: 'first', provider: 'north', model: 'm1', kind: 'key' };
  const second = { id: 'second', provider: 'south', model: 'm2', kind: 'key' };
  const r = trace({ id, time: t, agent, model: 'route', done: true, status: 200, provider: first.provider,
    order: [first, second], ms: 1900, ttft: 700, out: 120, tries: [
      { id: first.id, model: 'm1', start: t, done: true, status: 429, ms: 100 },
      { id: second.id, model: 'm2', start: '2026-01-15T12:00:00.200Z', done: true, status: 200, ms: 1700, ttft: 500, served: 'm2-served', wire: 'm2-wire' },
    ] });
  const event = activity({ id: id.toString(36), time: t, phase: 'responding', model: 'm2-served', agent, provider: second.provider, attempt: 2, ttft_ms: 500 });
  expect(r).toMatchObject({ id: event.id, status: 'fallback', provider: second.provider, model: 'route', served: 'm2-served', ttft: 700, ms: 1900, speed: { value: 100, lowerBound: false } });
  expect(r.tries.map(tr => [tr.provider, tr.state, tr.offset, tr.ms])).toEqual([['north', 'failure', 0, 100], ['south', 'ok', 200, 1700]]);
  expect(r.tries[1]).toMatchObject({ selected: 'm2', wire: 'm2-wire', served: event.model, first: event.ttft });
});

test('combines only proven vendor advisor charges with their primary client request, including across pages', () => {
  for (const rows of [[advisor, executor], [executor, advisor]]) {
    const scan = archive(2);
    scan.add(rows[0]); // last row of one offset page
    scan.add(rows[1]); // first row of the next
    const report = scan.finish({ calls: 2, input: 24, output: 13, series: [{ time: t, calls: 2, input: 24, output: 13 }] });
    expect(report).toMatchObject({ pages: 2, p50: 100, timed: 1, summary: {
      calls: 1, input: 24, output: 13, series: [{ count: 1, tokens: 37 }],
    } });
    expect(report.pairs).toMatchObject([{ count: 1, tokens: 37 }]);
    expect(report.records).toMatchObject([{ id: 'gp', model: 'executor', ms: 500, ttft: 100, status: 'ok', usage: [
      { input: 4, output: 3 }, { input: 20, output: 10 },
    ] }]);
  }
  const failure = ledger([advisor, { ...executor, status: 503 }]);
  expect(failure.records).toMatchObject([{ id: 'gp', model: 'executor', status: 'failure' }]);
  expect(failure).toMatchObject({ timed: 0, p50: null });
  const advisorOnlyMetering = ledger([advisor, { ...executor, in: 0, out: 0 }]);
  expect(advisorOnlyMetering.pairs).toMatchObject([{ hasMetering: true, known: 0, missing: 1, tokens: 7 }]);
  expect(advisorOnlyMetering.records).toMatchObject([{ model: 'executor', usage: [{ input: 4, output: 3 }] }]);
  const multiple = ledger([advisor, { ...advisor, in: 2, out: 1 }, executor]);
  expect(multiple.pairs).toMatchObject([{ count: 1, tokens: 40 }]);
  expect(multiple.records[0].usage).toHaveLength(3);
  for (const independent of [
    { ...advisor, route_id: 602, ms: 180, ttft_ms: 70 },
    { ...advisor, t: '2026-01-15T12:00:00.000001Z' },
    { ...advisor, provider: 'other' }, { ...advisor, agent: 'other' }, { ...advisor, ms: 1 },
    { ...advisor, status: 499, err: 'magpie stopped waiting' },
  ]) {
    const separate = ledger([independent, executor]);
    expect(separate.records).toHaveLength(2);
    expect(new Set(separate.records.map(row => row.id)).size).toBe(2);
    expect(separate.pairs.reduce((sum, pair) => sum + pair.count, 0)).toBe(2);
  }
  const independent = ledger([{ ...advisor, route_id: 602, ms: 180, ttft_ms: 70 }]);
  expect(independent.records).toMatchObject([{ id: 'gq', model: 'consultant' }]);
  expect(independent).toMatchObject({ p50: 70, timed: 1 });
});

test('matches Magpie measured, lower-bound and unmeasured output rates', () => {
  const rates = [
    [{ ms: 4000, ttft: 1000, out: 900 }, { value: 300, lowerBound: false }],
    [{ ms: 4000, ttft: 1000, out: 900, reasoning: 300, firstReasoning: 800 }, { value: 281, lowerBound: false }],
    [{ ms: 4000, ttft: 1000, out: 900, reasoning: 300, firstText: 2000 }, { value: 300, lowerBound: false }],
    [{ ms: 4000, ttft: 1000, out: 900, reasoning: 300 }, { value: 200, lowerBound: true }],
    [{ ms: 4000, ttft: 1000, out: 900, reasoning: 300, flow: 200 }, null],
    [{ ms: 4000, out: 2000 }, { value: 500, lowerBound: true }],
    [{ ms: 4000, ttft: 1000, out: 500, reasoningHidden: true }, null],
    [{ ms: 5000, ttft: 4950, out: 500 }, null],
  ];
  for (const [reading, speed] of rates) {
    const r = trace({ ...reading, id: 42, time: t, done: true, status: 200 });
    expect(r.speed).toEqual(speed);
  }
});

test('CLI summary uses the same terminal success denominator as the board and omits an empty denominator', async () => {
  const rows = [
    { ...base, route_id: 41, in: 20, out: 5, ttft_ms: 500 },
    { ...base, route_id: 42, in: 20, out: 5, ttft_ms: 700 },
    { ...base, route_id: 43, status: 503 },
    { ...base, route_id: 44, status: 499, err: 'magpie stopped waiting' },
    { ...base, route_id: 45, status: 499, canceled: true },
  ];
  let result = { calls: 5, errors: 2, canceled: 1, input: 40, output: 10, total: rows.length, rows };
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => Response.json(result) });
  try {
    const tools = createToolController({ gateway: host.url });
    const read = () => tools.summary_get.execute({}, {});
    expect(await read()).toMatchObject({ successRate: 0.5, noncachedTokens: 50, firstContentP50: 600, timed: 2 });
    result = { calls: 1, errors: 0, canceled: 1, total: 1, rows: [{ ...base, status: 499, canceled: true }] };
    expect(await read()).toMatchObject({ successRate: null, firstContentP50: null, timed: 0 });
    result = { calls: 0, total: 0, rows: [] };
    expect(await read()).toMatchObject({ successRate: null, firstContentP50: null, timed: 0 });
    result = { calls: 2, input: 24, output: 13, total: 2, rows: [advisor, executor] };
    expect(await read()).toMatchObject({ calls: 1, successRate: 1, noncachedTokens: 37, firstContentP50: 100, timed: 1 });
  } finally { host.stop(true); }
});

test('CLI keeps an executor and its billed advisor together across the 500-row host page boundary', async () => {
  const newer = '2026-01-15T13:00:00.000Z';
  const recent = Array.from({ length: 499 }, (_, index) => ({ ...base, t: newer, route_id: 1000 + index, provider: 'recent' }));
  const rows = [...recent, advisor, executor];
  const reads = [];
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
    const query = new URL(request.url).searchParams;
    const offset = Number(query.get('offset')), limit = Number(query.get('limit'));
    reads.push([offset, limit]);
    return Response.json({ calls: rows.length, input: 24, output: 13, total: rows.length,
      series: [{ time: t, calls: 2, input: 24, output: 13 }, { time: newer, calls: 499 }], rows: rows.slice(offset, offset + limit) });
  } });
  try {
    const tools = createToolController({ gateway: host.url });
    const result = await tools.summary_get.execute({}, {});
    expect(reads).toEqual([[0, 500], [500, 500], [0, 1]]);
    expect(result).toMatchObject({ calls: 500, successRate: 1, noncachedTokens: 37, firstContentP50: 100, timed: 1,
      series: [{ count: 1, tokens: 37 }, { count: 499, tokens: 0 }] });
  } finally { host.stop(true); }
});

test('CLI lists and opens one primary route when its advisor and executor straddle a request list page', async () => {
  const recent = Array.from({ length: 59 }, (_, index) => ({ ...base, route_id: 1000 + index, provider: 'recent' }));
  const rows = [...recent, advisor, executor], reads = [];
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/trace')) return Response.json({ routes: [] });
    const route = url.searchParams.get('route'), offset = Number(url.searchParams.get('offset')), limit = Number(url.searchParams.get('limit'));
    reads.push([route, offset, limit]);
    const matches = route ? rows.filter(entry => entry.route_id === Number(route)) : rows;
    return Response.json({ total: matches.length, rows: matches.slice(offset, offset + limit) });
  } });
  try {
    const tools = createToolController({ gateway: host.url });
    const request = await tools.request_get.execute({ request_id: 'gp' }, {});
    expect(request).toMatchObject({ requestId: 'gp', model: 'executor', ttft: 100, status: 'ok', usage: [
      { input: 4, output: 3 }, { input: 20, output: 10 },
    ] });
    expect(reads).toEqual([['601', 0, 500]]);
    for (const tail of [[advisor, executor], [executor, advisor]]) {
      rows.splice(-2, 2, ...tail);
      const first = await tools.requests_list.execute({}, {});
      const second = await tools.requests_list.execute({ cursor: first.cursor }, {});
      const combined = [...first.requests, ...second.requests];
      expect(first.cursor).toBe('60');
      expect(second.cursor).toBeNull();
      expect(combined).toHaveLength(60);
      expect(combined.filter(row => row.requestId === 'gp')).toMatchObject([{ model: 'executor', ttft: 100 }]);
    }
  } finally { host.stop(true); }
});
