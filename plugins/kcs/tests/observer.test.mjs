import { test, expect } from 'bun:test';
import { history } from '../history.mjs';
import { uniqueRoute, onRequest, installObserver } from '../hooks.mjs';
import { channel } from '../diagnostics.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('a repeated or late completion cannot undo conflict or send duplicate notifications after restart', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'kcs-history-'));
  const path = join(tmp, 'events.db');
  let store = history(path);
  try {
    const time = Date.now(),
      event = { session: 'aaaaaa', writer: 'key-1', provider: 'p', model: 'test', seal: 'one', time };
    store.record(event);
    store.record(event);
    const conflict = { session: event.session, time: time + 2, incoming: 'one', conflict: 'q' };
    store.record(conflict);
    store.record({ ...conflict, time: time + 3 });
    store.close();
    store = history(path);
    const recover = { ...event, seal: undefined, incoming: 'one' };
    store.record({ ...recover, time: time + 1 });
    store.record({ ...recover, writer: 'wrong', time: time + 5 });
    expect(store.restrictions()[0].conflict).toBe('q');
    store.record({ ...recover, time: time + 6 });
    store.record({ ...recover, time: time + 7 });
    store.saveAlerts(['p'], { enabled: false, first: true, conflict: true, recovered: true });
    store.record({ ...event, session: 'bbbbbb', time: time + 8 });
    expect(
      store
        .events()
        .filter((r) => r.notify)
        .map((e) => e.kind),
    ).toEqual(['first', 'conflict', 'recovered']);
    expect(store.restrictions()).toHaveLength(2);
  } finally {
    store.close();
    rmSync(tmp, { recursive: true });
  }
});
test('requires one successful, identified final attempt', () => {
  const route = { session: 's', response_id: 'r', status: 200, provider: 'p', providerKeyId: 'k' };
  for (const rows of [
    [],
    [route, route],
    ...[
      { session: 'x' },
      { response_id: 'x' },
      { err: 'x' },
      { providerKeyId: '' },
      { handed_on: true },
      { subagent: 'x' },
      { status: 500 },
    ].map((data) => [{ ...route, ...data }]),
  ])
    expect(uniqueRoute(rows, 's', 'r')).toBeUndefined();
  expect(uniqueRoute([{ ...route, handed_on: true }, route], 's', 'r')).toEqual(route);
});
test('test sessions, labelled children and non-local clients are not tracked; overlapping requests remain ambiguous', () => {
  installObserver({});
  const body = { input: [{ type: 'compaction_trigger' }] };
  const capture = (extra) => {
    const ctx = { origin: 'local', protocol: 'responses', session: 's', state: {}, ...extra };
    onRequest(body, ctx);
    return ctx.state.kcs;
  };
  for (const data of [
    { session: 'kcs-test-any' },
    { kind: 'subagent' },
    { origin: 'remote' },
    { origin: 'gateway-key' },
  ])
    expect(capture(data)).toBeUndefined();
  const first = capture({}),
    second = capture({});
  expect(first.ambiguous && second.ambiguous).toBe(true);
});
test('provider projection drops credentials, URL query, fragments and hidden API models', () => {
  const raw = {
    id: 'p',
    key: 'not-public',
    responses: 'https://not-public:secret@localhost/path?token=not-public',
    models: ['one', 'two'],
    hiddenApiModels: ['one'],
  };
  const result = channel(raw);
  expect(result.models).toEqual(['two']);
  expect(JSON.stringify(result)).not.toContain('not-public');
  expect(result.stamp).not.toBe(channel({ ...raw, key: 'changed' }).stamp);
});
