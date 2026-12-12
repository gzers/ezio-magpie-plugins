import { test, expect } from 'bun:test';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createService } from '../service.mjs';
import { davPolicy } from '../sync/dav-policy.mjs';
import { webdavClient } from '../sync/dav-transport.mjs';

const config = {
  url: 'https://fixture.invalid/private/',
  account: 'fixture',
  password: 'hidden',
  phrase: 'another phrase',
};
function client(fetcher, limit = 16) {
  const events = [],
    waits = [];
  const dav = webdavClient(config, fetcher, {
    fileName: 'snapshot',
    envelopeLimit: limit,
    requestPolicy: davPolicy({ record: (e) => events.push(e), wait: (ms) => waits.push(ms) }),
  });
  return { dav, events, waits };
}
const broken = (code) => Object.assign(Error('hidden fixture.invalid/private/'), { cause: { code } });
for (const [code, kind, message] of [
  ['ENOTFOUND', 'dns', /DNS/],
  ['CERT_HAS_EXPIRED', 'tls', /TLS/],
  ['ECONNREFUSED', 'refused', /拒绝连接/],
  ['ETIMEDOUT', 'timeout', /超时/],
  ['ECONNRESET', 'interrupted', /中断/],
  ['ENETUNREACH', 'network', /网络/],
])
  test(`classify ${code}, redact raw error and cap read retries`, async () => {
    const signals = new Set();
    const { dav, events, waits } = client((url, opts) => {
      signals.add(opts.signal);
      throw broken(code);
    });
    const retries = kind === 'tls' ? 0 : 2;
    await expect(dav.get()).rejects.toThrow(message);
    expect(signals.size).toBe(retries + 1);
    expect(waits).toEqual(retries ? [300, 900] : []);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      method: 'GET',
      stage: 'snapshot',
      failures: Array(retries + 1).fill(kind),
      retries,
    });
    expect(JSON.stringify(events)).not.toMatch(/fixture|hidden|private|phrase/);
  });

test('retry a complete bounded GET, discarding partial bytes and stale ETag', async () => {
  let calls = 0;
  const { dav, events, waits } = client(() => {
    calls++;
    if (calls === 1) return new Response('busy', { status: 503 });
    if (calls === 2)
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array([1]));
          },
          pull(c) {
            c.error(broken('EPIPE'));
          },
        }),
        { headers: { etag: '"old"' } },
      );
    return new Response('final', { headers: { etag: '"new"' } });
  });
  const result = await dav.get();
  expect(result.bytes.toString()).toBe('final');
  expect(result.etag).toBe('"new"');
  expect(waits).toEqual([300, 900]);
  expect(events[0]).toMatchObject({ failures: ['http-503', 'body-interrupted'], status: 200, retries: 2 });
});

test('missing snapshot checks only the directory again on a transient failure', async () => {
  const methods = [];
  const { dav, events } = client((url, { method }) => {
    methods.push(method);
    return new Response(null, { status: [404, 502, 207][methods.length - 1] });
  });
  expect(await dav.get()).toBeNull();
  expect(methods).toEqual(['GET', 'PROPFIND', 'PROPFIND']);
  expect(events[0]).toMatchObject({ stage: 'directory', status: 207, retries: 1 });
});

test('redirect, credentials, conflicts, rate limits, server delays and oversized bytes stop immediately', async () => {
  for (const status of [301, 401, 403, 409, 412, 429, 503, 200]) {
    let calls = 0;
    const { dav } = client(() => {
      calls++;
      return new Response('extra', { status, headers: status === 503 ? { 'Retry-After': '60' } : {} });
    }, 2);
    await expect(dav.get()).rejects.toThrow(status === 200 ? /大小限制/ : /WebDAV|访问|权限/);
    expect(calls).toBe(1);
  }
});

test('no automatic write replay on HTTP failure or transport loss, including probes and locks', async () => {
  for (const method of ['PUT', 'MOVE', 'DELETE', 'LOCK', 'UNLOCK']) {
    for (const lost of [true, false]) {
      let calls = 0;
      const { dav, waits } = client(() => {
        calls++;
        if (lost) throw broken('ECONNRESET');
        return new Response(null, { status: 503 });
      });
      if (lost) await expect(dav.code('snapshot', method)).rejects.toThrow(/中断/);
      else expect(await dav.code('snapshot', method)).toBe(503);
      expect(calls).toBe(1);
      expect(waits).toEqual([]);
    }
  }
});

test('a diagnostic write error cannot change the result of a recovered request', async () => {
  const run = davPolicy({
    record: () => {
      throw Error('disk full');
    },
    wait: async () => {},
  });
  let calls = 0;
  const { response } = await run('GET', 'snapshot', () => {
    if (!calls++) throw broken('ETIMEDOUT');
    return new Response('ok');
  });
  expect(await response.text()).toBe('ok');
  expect(calls).toBe(2);
});

test('latest local diagnostic is bounded and contains no configuration or exception text', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sync-diagnostic-'));
  let svc;
  try {
    svc = await createService(dir, {
      fetcher: async () => {
        throw broken('CERT_HAS_EXPIRED');
      },
    });
    await expect(svc.execute('test', config)).rejects.toThrow(/TLS/);
    const file = await readFile(join(dir, 'plugin-sync', 'network-diagnostic.json'), 'utf8');
    expect(JSON.parse(file)).toEqual({
      at: expect.any(Number),
      elapsedMs: expect.any(Number),
      method: 'GET',
      stage: 'snapshot',
      retries: 0,
      status: null,
      failures: ['tls'],
    });
    expect(file).not.toMatch(/fixture|private|hidden|phrase/);
    expect((await svc.execute('status')).connected).toBe(false);
  } finally {
    svc?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('shared transport retains single-attempt behavior for consumers without the new policy', async () => {
  let calls = 0;
  const dav = webdavClient(
    config,
    () => {
      calls++;
      throw broken('ETIMEDOUT');
    },
    { fileName: 'snapshot', envelopeLimit: 16 },
  );
  await expect(dav.get()).rejects.toThrow('无法连接 WebDAV 服务器，或请求超时。');
  expect(calls).toBe(1);
});
