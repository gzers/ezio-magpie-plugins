import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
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

function pagedHost(rows) {
  const reads = [];
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/trace')) { reads.push('trace'); return Response.json({ routes: [] }); }
    const q = url.searchParams, route = Number(q.get('route')), offset = Number(q.get('offset')), limit = Number(q.get('limit'));
    const matches = route ? rows.filter(row => row.route_id === route) : rows;
    reads.push([offset, limit, route]);
    return Response.json({ total: matches.length, rows: matches.slice(offset, offset + limit) });
  } });
  const tools = createToolController({ gateway: server.url });
  return { reads, stop: () => server.stop(true), list: (args = {}) => tools.requests_list.execute(args, {}),
    detail: request_id => tools.request_get.execute({ request_id }, {}) };
}

test('excludes explicit ownership conflicts, preserves legacy advisors, and reserves the numeric route for the executor', async () => {
  for (const key of ['callerKeyId', 'callerIssuerId', 'session', 'native_session', 'subagent', 'parent_agent',
    'providerAccount', 'providerKeyId', 'session_provider', 'session_account']) {
    const owner = { ...executor, [key]: 'private-owner-A' };
    for (const compatible of [advisor, { ...advisor, [key]: 'private-owner-A' }]) {
      const report = ledger([compatible, owner]);
      expect(report.records).toMatchObject([{ id: 'gp', model: 'executor', usage: [{ input: 4 }, { input: 20 }] }]);
    }
    const other = { ...advisor, [key]: 'private-owner-B' };
    const reports = [ledger([other, owner]), ledger([owner, other])];
    for (const report of reports) {
      expect(report.pairs).toMatchObject([{ count: 2, tokens: 37 }]);
      expect(report.records.find(row => row.id === 'gp')).toMatchObject({ model: 'executor', usage: [{ input: 20 }] });
      const isolated = report.records.find(row => row.model === 'consultant');
      expect(isolated.id).toMatch(/^archive-v2-[a-f0-9]{32}-1$/);
      expect(isolated.usage).toMatchObject([{ input: 4 }]);
      expect(JSON.stringify(report)).not.toContain('private-owner');
    }
  }
  const recent = Array.from({ length: 59 }, (_, i) => ({ ...base, t: '2026-01-15T13:00:00Z', route_id: 900 + i }));
  const remappedClients = ledger([{ ...advisor, client: 'agent-one' }, { ...executor, client: 'agent-two' }]);
  expect(remappedClients.pairs).toMatchObject([{ count: 2, tokens: 37 }]);
  const rows = [...recent, { ...advisor, session: 'private-owner-B' }, { ...executor, session: 'private-owner-A' }];
  const host = pagedHost(rows);
  try {
    const first = await host.list(), second = await host.list({ cursor: first.cursor });
    const isolated = first.requests.at(-1), main = second.requests[0];
    expect([isolated.model, main.requestId]).toEqual(['consultant', 'gp']);
    expect(await host.detail(isolated.requestId)).toMatchObject({ model: 'consultant', usage: [{ input: 4 }] });
    expect(await host.detail(main.requestId)).toMatchObject({ model: 'executor', usage: [{ input: 20 }] });
  } finally { host.stop(); }
});

test('round-trips distinguishable and equivalent old ledger rows across cursors without exposing private identifiers', async () => {
  const oldRow = { ...base, provider: 'fixture', model: 'chosen', served: 'served', in: 3, out: 7, ms: 500 };
  const a = { ...oldRow, req: 'request-A', wire: 'wire-A', session: 'private-session', callerKeyId: 'private-caller-A' };
  const b = { ...a, req: 'request-B', wire: 'wire-B', callerKeyId: 'private-caller-B' };
  const recent = Array.from({ length: 59 }, (_, i) => ({ ...base, t: '2026-01-15T13:00:00Z', route_id: 900 + i }));
  const legacyFields = [t, 'fixture', 'fixture', 'chosen', 'served', 500, 200, { input: 3, output: 7, read: 0, write: 0, cacheUnknown: false }];
  const legacy = `archive-${createHash('sha256').update(JSON.stringify(legacyFields)).digest('hex').slice(0, 20)}-`;
  const rows = [...recent, a, b], host = pagedHost(rows);
  try {
    const first = await host.list(), second = await host.list({ cursor: first.cursor });
    expect([first.cursor, second.cursor]).toEqual(['60', null]);
    const aid = first.requests.at(-1).requestId, bid = second.requests[0].requestId;
    expect(aid).not.toBe(bid);
    expect(aid).toMatch(/^archive-v2-[a-f0-9]{32}-1$/);
    expect((await host.list({ role: 'agent', node_id: 'fixture', cursor: '60' })).requests[0].requestId).toBe(bid);
    host.reads.length = 0;
    const ad = await host.detail(aid), bd = await host.detail(bid);
    expect(ad).toMatchObject({ requestId: aid, requested: 'request-A', wire: 'wire-A' });
    expect(bd).toMatchObject({ requestId: bid, requested: 'request-B', wire: 'wire-B' });
    expect(JSON.stringify([first, second, ad, bd])).not.toContain('private-');
    expect(host.reads).toEqual([[0, 500, 0], [0, 500, 0]]);
    expect(await host.detail(legacy + '1')).toMatchObject({ status: 'ambiguous', missing: ['identity'] });
    expect(await host.detail(legacy + '2')).toMatchObject({ requestId: legacy + '2', requested: 'request-B' });
    rows.push({ ...a });
    expect(await host.detail(legacy + '2')).toMatchObject({ status: 'ambiguous', missing: ['identity'] });
    rows.pop();
    rows.splice(-2, 2, { ...b, priced: true, cost: 1, providerName: 'changed catalogue label' });
    expect((await host.list()).requests.at(-1).requestId).toBe(bid);
    expect(await host.detail(legacy + '1')).toMatchObject({ requested: 'request-B', wire: 'wire-B' });
    expect(await host.detail(legacy + '2')).toMatchObject({ status: 'unavailable' });
    expect(await host.detail(aid)).toMatchObject({ status: 'unavailable' });
    rows[59] = { ...b, agent: 'current-group', client: b.agent };
    expect(await host.detail(bid)).toMatchObject({ requested: 'request-B', agent: 'current-group' });

    rows.splice(-1, 1, a, { ...a });
    const duplicateFirst = await host.list(), duplicateSecond = await host.list({ cursor: duplicateFirst.cursor });
    const otherOccurrence = duplicateSecond.requests[0].requestId;
    expect(duplicateFirst.requests.at(-1).requestId).toBe(aid);
    expect(otherOccurrence).toBe(aid.slice(0, -1) + '2');
    expect(await host.detail(otherOccurrence)).toMatchObject({ requestId: otherOccurrence, requested: 'request-A', wire: 'wire-A' });
    expect(await host.detail(legacy + '1')).toMatchObject({ requested: 'request-A' });

    for (const key of ['req', 'wire', 'callerKeyId', 'client_ip', 'session', 'providerKeyId', 'archive', 'rid', 'response_id', 'ttft_ms']) {
      const changed = ledger([{ ...a, [key]: key === 'ttft_ms' ? 12 : 'private-single-field-change' }]);
      expect(changed.records[0].id).not.toBe(aid);
    }
    rows[60] = { ...b, t: '2026-01-15T11:00:00Z' };
    host.reads.length = 0;
    await host.list({ cursor: '60' });
    expect(host.reads).toEqual([[59, 61, 0]]);

    // Old pages each issued ordinal 2, first for A, then for B.
    rows.splice(0, rows.length, ...recent.slice(0, 58), a, a, b, b);
    expect(await host.detail(legacy + '2')).toMatchObject({ status: 'ambiguous', missing: ['identity'] });
  } finally { host.stop(); }
});

test('CLI counts each model once, resolves trace-only tools and preserves ambiguous completions', async () => {
  const rows = [
    { id: 'a', phase: 'attempt_done', attempt: 2 }, { id: 'a', attempt: 1 },
    { id: 'b', phase: 'responding', kind: 'collab_spawn' },
    { id: 'c', phase: 'attempt_done' }, { id: 'd', phase: 'attempt_done' },
    { id: 'e', kind: 'mcp' }, { id: 'f', source: 'probe' }, { id: 'g', phase: 'done' },
    { id: 'h', kind: 'web_search' }, { id: 'i', phase: 'responding', time: 'invalid' },
  ].map(r => ({ time: t, phase: 'attempt', attempt: 1, ...r }));
  let allowed = true;
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    if (new URL(req.url).pathname.endsWith('/snapshot')) return Response.json({ cursor: 'test:14', routes: rows });
    return allowed ? Response.json({ routes: [{ id: 10, kind: 'collab_spawn' }, { id: 12, kind: 'web_search' }] }) : new Response('', { status: 403 });
  } });
  try {
    const action = createToolController({ gateway: host.url }).activity_get;
    const first = await action.execute({}, {});
    expect(first.concurrent).toBe(2);
    expect(first.routes.map(r => [r.id, r.attempt, r.direction])).toEqual([['a', 2, null], ['b', 1, 'returning']]);
    expect(first.other.map(r => r.purpose)).toEqual(['search', 'pending', 'mcp', 'probe', 'search']);
    allowed = false;
    const next = await action.execute({}, {});
    expect(next.concurrent).toBe(1);
    expect(next.other.filter(r => r.purpose === 'pending')).toHaveLength(3);
  } finally { host.stop(true); }
});
