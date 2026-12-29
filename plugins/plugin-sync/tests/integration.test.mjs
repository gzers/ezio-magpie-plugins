import { test, expect } from 'bun:test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, readFile, writeFile, mkdir, rm, symlink } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { createService } from '../service.mjs';
import { transport } from '../sync/webdav.mjs';
import { connectionFields, registration, mergeRegistration } from '../adapters/service-connection.mjs';
import { differences, keyOf } from '../sync/plan.mjs';
import { destination } from '../sync/files.mjs';
import { magpieProfilePath, resolveDevicePath } from '../paths.mjs';

test('Studio inherits shared transport policy unless its own override was exported', () => {
  const doc = (studio) => ({ plugins: [{ spec: 'magpie-gemini-web', options: { allowInsecureBaseURL: true, studio } }] });
  const target = doc({ allowInsecureBaseURL: false, requestTimeoutMs: 7000 });
  const inherited = registration(doc(undefined));
  expect(inherited).not.toHaveProperty('studioAllowInsecureBaseURL');
  mergeRegistration(target, inherited);
  expect(target.plugins[0].options).toEqual({ allowInsecureBaseURL: true, studio: { requestTimeoutMs: 7000 } });
  mergeRegistration(target, registration(doc({ allowInsecureBaseURL: false })));
  expect(target.plugins[0].options.studio).toEqual({ requestTimeoutMs: 7000, allowInsecureBaseURL: false });
});

async function fixture(fn, options = {}) {
  const root = await mkdtemp(join(tmpdir(), 'plugin-sync-'));
  let server;
  const clients = [];
  try {
    const key = join(root, 'tls.key'),
      cert = join(root, 'tls.pem');
    const openssl = Bun.spawnSync(
      [
        'openssl',
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost',
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stderr: 'pipe' },
    );
    if (openssl.exitCode) throw Error('Test certificate generation failed');
    const locks = new Map();
    const seen = new Set();
    const objects = new Map(),
      etag = (b) => '"' + createHash('sha256').update(b).digest('hex') + '"';
    server = Bun.serve({
      hostname: 'localhost',
      port: 0,
      tls: { key: await readFile(key), cert: await readFile(cert) },
      async fetch(req) {
        const name = new URL(req.url).pathname,
          data = objects.get(name);
        const reply = (status, body = null, headers = {}) => new Response(body, { status, headers });
        if (req.headers.get('authorization') !== 'Basic ' + Buffer.from('test:fixture').toString('base64'))
          return reply(401);
        if (req.method === 'PROPFIND') return reply(207);
        if (req.method === 'LOCK') {
          if (!options.locks) return reply(405);
          if (locks.has(name)) return reply(423);
          if (!data) return reply(412);
          const token = `<urn:uuid:${randomUUID()}>`;
          locks.set(name, token);
          return reply(200, null, { 'Lock-Token': token });
        }
        if (req.method === 'UNLOCK') {
          if (req.headers.get('lock-token') !== locks.get(name)) return reply(409);
          locks.delete(name);
          return reply(204);
        }
        if (req.method === 'MOVE') {
          if (!options.locks) return reply(405);
          const dest = new URL(req.headers.get('destination')).pathname;
          if (objects.has(dest) && req.headers.get('overwrite') === 'F') return reply(412);
          objects.set(dest, data);
          objects.delete(name);
          return reply(201);
        }
        if (req.method === 'DELETE') {
          objects.delete(name);
          return reply(204);
        }
        if (req.method === 'GET') {
          if (!data) return reply(404);
          const weak = options.freshWeak && !seen.has(name);
          seen.add(name);
          return reply(200, data, options.noTag ? {} : { ETag: (weak ? 'W/' : '') + etag(data) });
        }
        if (req.method === 'PUT') {
          const token = locks.get(name), submitted = req.headers.get('if');
          if (token && !submitted && !options.ignoreLock) return reply(423);
          if (submitted && (!token || submitted !== `(${token})`)) return reply(412);
          if (options.probeError && req.headers.has('if-match')) return reply(options.probeError);
          const bytes = Buffer.from(await req.arrayBuffer());
          const now = objects.get(name);
          if (
            (req.headers.get('if-none-match') === '*' && now) ||
            (req.headers.has('if-match') && (!now || req.headers.get('if-match') !== etag(now)))
          )
            return reply(412);
          objects.set(name, bytes);
          return reply(201);
        }
        return reply(405);
      },
    });
    const ca = await readFile(cert);
    const fetcher = async (url, opts) => {
      const snapshot = new URL(url).pathname.endsWith('/magpie-plugin-sync.v1');
      if (snapshot && options.readFailure && opts.method === 'GET') return new Response(null, { status: 503 });
      const response = await fetch(url, { ...opts, tls: { ca }, proxy: null });
      if (snapshot && options.loseReceipt && opts.method === 'PUT' && response.ok) throw Error('connection closed');
      return response;
    };
    const dav = {
      url: `https://localhost:${server.port}/sync/`,
      account: 'test',
      password: 'fixture',
      phrase: 'isolated fixture phrase',
    };
    async function peer(name, overrides) {
      const profile = join(root, name);
      await mkdir(profile);
      const pluginDir = join(profile, 'plugins', 'node_modules', 'magpie-gemini-web');
      await mkdir(pluginDir, { recursive: true });
      await writeFile(join(pluginDir, 'package.json'), JSON.stringify({ name: 'magpie-gemini-web', version: '0.21.0' }));
      await writeFile(
        join(profile, 'plugins.json'),
        JSON.stringify({
          plugins: [{ spec: 'magpie-gemini-web@latest', options: { allowInsecureBaseURL: true } }],
        }),
      );
      const service = await createService(profile, { fetcher, ...overrides });
      clients.push(service);
      return {
        profile,
        run: service.execute,
        retire: service.tryRetire,
        async connect() {
          await service.execute('test', dav);
          await service.execute('connect', { ...dav, name });
        },
      };
    }
    await fn({ root, peer, dav, fetcher, objects });
  } finally {
    for (const s of clients) s.close();
    if (server) server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
}
const read = async (p, file) => JSON.parse(await readFile(join(p, file)));
const save = (p, file, v) => writeFile(join(p, file), JSON.stringify(v));
async function apply(peer, restore = false, edit) {
  const p = await peer.run('preview', { restore });
  edit?.(p.rules, p);
  return peer.run('apply', { plan: p.id, rules: p.rules });
}

test('fresh target restores only selected service; decrypted credentials never enter preview or the undo journal of another provider', async () =>
  fixture(async ({ peer, objects, dav, fetcher }) => {
    const a = await peer('A'),
      b = await peer('B');
    const secret = 'synthetic-remote-api-key',
      unrelated = 'unrelated-credential';
    await save(a.profile, 'plugin-auth.json', {
      'gemini-web': { type: 'api', key: secret, metadata: { baseURL: 'https://web.example.test/v1' } },
      'ai-studio#s': {
        type: 'api',
        key: 'synthetic-studio',
        metadata: { mode: 'studio', managed: false, baseURL: 'https://studio.example.test/v1' },
      },
      irrelevant: { type: 'oauth', refresh: unrelated },
    });
    await save(a.profile, 'logins.json', [
      { agent: 'plugin:gemini-web', id: 'a-id', user: 'Service', home: 'gemini-web', on: true, auth: null },
    ]);
    await save(a.profile, 'providers.json', {
      providers: [
        {
          id: 'gemini-web',
          models: ['gemini-4-hydrogen'],
          proxy: 'direct',
          accountNames: { service: 'Unraid' },
        },
      ],
    });
    await save(b.profile, 'plugin-auth.json', { other: { type: 'oauth', refresh: unrelated } });
    await a.connect();
    await apply(a, false, (r) => {
      r.selected = ['gemini-web'];
    });
    expect(objects.get('/sync/magpie-plugin-sync.v1').includes(Buffer.from(secret))).toBe(false);
    const snapshot = (await transport(dav, fetcher).read()).snapshot;
    expect(JSON.stringify(snapshot)).not.toContain(unrelated);
    expect(Object.keys(snapshot.files).filter((k) => k.includes('plugin-registration'))).toHaveLength(1);
    await b.connect();
    const preview = await b.run('preview', { restore: true });
    expect(JSON.stringify(preview)).not.toContain(secret);
    const restoredResult = await b.run('apply', { plan: preview.id, rules: preview.rules });
    expect(restoredResult.restoredProviders).toEqual(['gemini-web']);
    const restored = await read(b.profile, 'plugin-auth.json');
    expect(restored['gemini-web'].key).toBe(secret);
    expect(restored.other.refresh).toBe(unrelated);
    expect(restored['ai-studio#s']).toBeUndefined();
    const cards = await read(b.profile, 'logins.json');
    expect(cards.length).toBe(1);
    expect(cards[0].id).not.toBe('a-id');
    expect(cards[0].home).toBe('gemini-web');
    expect((await read(b.profile, 'providers.json')).providers[0].accountNames.service).toBe('Unraid');
    expect(await readFile(join(b.profile, 'plugin-sync/undo.json'), 'utf8')).not.toContain(unrelated);
    await apply(b, true);
    expect((await read(b.profile, 'logins.json')).length).toBe(1);
    await b.run('undo');
    expect((await read(b.profile, 'plugin-auth.json')).other.refresh).toBe(unrelated);
    expect((await read(b.profile, 'plugin-auth.json'))['gemini-web']).toBeUndefined();
  }));

test('two profiles bind the same custom path to different real directories, retain rules, reject stale plans and protect newer local edits', async () =>
  fixture(async ({ root, peer }) => {
    const a = await peer('A'),
      b = await peer('B'),
      dirA = join(root, 'mac 文件'),
      dirB = join(root, 'target 文件');
    await mkdir(dirA);
    await mkdir(dirB);
    const item = 'custom-' + randomUUID(),
      source = 'p-' + randomUUID(),
      name = '长 文件.md';
    await writeFile(join(dirA, name), 'first');
    await a.run('custom_save', {
      name: '笔记',
      package: item,
      sources: [{ id: source, label: 'notes', kind: 'directory', scope: '模板' }],
      bindings: { [source]: dirA },
    });
    await a.connect();
    await apply(a, false, (r) => {
      r.selected = [item];
    });
    await b.connect();
    const unbound = await b.run('preview', { restore: true });
    expect(unbound.issues.join()).toContain('待绑定');
    expect(unbound.available).not.toContain(item);
    await expect(b.run('path_set', { plan: 'stale', item, bindings: { [source]: dirB } })).rejects.toThrow('重新预览');
    await b.run('path_set', { plan: unbound.id, item, bindings: { [source]: dirB } });
    await expect(b.run('apply', { plan: unbound.id })).rejects.toThrow();
    expect((await b.run('preview', { restore: true })).available).toContain(item);
    await b.run('schedule', { mode: 'receive', minutes: 3 });
    expect((await b.run('status')).nextCheck).toBeGreaterThan(Date.now());
    await b.run('schedule', { mode: 'manual', minutes: 3 });
    expect((await b.run('status')).nextCheck).toBeNull();
    await apply(b, true);
    expect(await readFile(join(dirB, name), 'utf8')).toBe('first');
    await writeFile(join(dirB, name), 'my edit');
    await expect(b.run('undo')).rejects.toThrow('变化');
    const plan = await a.run('preview');
    await writeFile(join(dirA, name), 'other edit');
    await expect(a.run('apply', { plan: plan.id, rules: plan.rules })).rejects.toThrow('变化');
    await apply(a);
    const conflict = await b.run('preview');
    expect(conflict.rows.find((r) => r.name === name).action).toBe('conflict');
  }));

test('portable paths, missing snapshot entries and symlink boundary', async () => {
  expect(magpieProfilePath({ platform: 'windows', home: 'D:\\用户\\李 四' })).toBe(
    'D:\\用户\\李 四\\.config\\magpie',
  );
  expect(resolveDevicePath('C:relative', { platform: 'windows' })).toBe('');
  expect(resolveDevicePath('\\\\host\\share\\数据', { platform: 'windows' })).toBe('\\\\host\\share\\数据');
  const key = keyOf('a', 'b', 'c');
  expect(differences({}, { [key]: { hash: 'x' } }, {}, new Set())).toEqual([]);
  const root = await mkdtemp(join(tmpdir(), 'sync-path-'));
  try {
    await expect(destination(root, '../bad')).rejects.toThrow();
    if (process.platform !== 'win32') {
      await symlink(tmpdir(), join(root, 'link'));
      await expect(destination(root, 'link/write')).rejects.toThrow();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  const parts = connectionFields('gemini-web', {
    auth: {
      'gemini-web': { type: 'api', key: 'fixture', metadata: { baseURL: 'http://127.0.0.1:8083/v1' } },
    },
    cards: [],
    settings: { providers: [] },
  });
  expect(parts.auth).toEqual([]);
});

test('old Gemini option schemas and plugins present on another device do not block other pulls', async () =>
  fixture(async ({ peer, root }) => {
    const a = await peer('A'), b = await peer('B');
    const custom = `custom-${randomUUID()}`, source = `p-${randomUUID()}`;
    const sampleA = join(root, 'source.txt'), sampleB = join(root, 'target.txt');
    await writeFile(sampleA, 'synced');
    await writeFile(sampleB, 'local');
    for (const [p, file] of [[a, sampleA], [b, sampleB]]) {
      await p.run('custom_save', { package: custom, name: 'Portable sample', sources: [{ id: source, label: 'sample', kind: 'file' }], bindings: { [source]: file } });
    }
    await save(a.profile, 'plugins.json', { plugins: [
      { spec: 'magpie-gemini-web@latest', options: { allowInsecureBaseURL: true } },
      { spec: '@fixture/remote-only' },
    ] });
    const old = { plugins: [{ spec: 'magpie-gemini-web@0.20.0', options: {} }] };
    await save(b.profile, 'plugins.json', old);
    await save(b.profile, 'plugins/node_modules/magpie-gemini-web/package.json', { name: 'magpie-gemini-web', version: '0.20.0' });
    await a.connect();
    await b.connect();
    expect((await a.run('status')).items.find(i => i.package === 'magpie-plugin-sync').sources.map(s => s.location))
      .toEqual(Array(2).fill(join(a.profile, 'plugin-sync', 'device.json')));
    await apply(a, false, (r) => {
      r.selected = [custom, 'gemini-web'];
      r.directions = { [custom]: 'push', 'gemini-web': 'push' };
    });
    const preview = await b.run('preview');
    expect(preview.items.find(i => i.package === 'magpie-gemini-web').unavailable).toContain('0.20.0');
    expect(preview.issues.join(' ')).toContain('@fixture/remote-only');
    expect(preview.localIssues.join(' ')).not.toContain('@fixture/remote-only');
    expect(preview.skippedPlugins).toEqual([
      { name: '@fixture/remote-only', devices: ['A'], reason: '本机尚未启用或安装。' },
      expect.objectContaining({ name: 'magpie-gemini-web', devices: ['B'], minimumVersion: '0.21.0' }),
    ]);
    expect(preview.rows.some(row => row.resource === '@gemini')).toBe(false);
    preview.rules.selected = [custom];
    preview.rules.directions[custom] = 'pull';
    const result = await b.run('apply', { plan: preview.id, rules: preview.rules });
    expect(result.pulled).toBe(1);
    expect((await b.run('status')).recent).toMatchObject({ pulled: 1, skippedPlugins: preview.skippedPlugins });
    expect(await readFile(sampleB, 'utf8')).toBe('synced');
    expect(await read(b.profile, 'plugins.json')).toEqual(old);
  }));

test('two profiles restore Vane through its backup validator, preserving generation semantics on undo', async () =>
  fixture(async ({ peer }) => {
    const a = await peer('Vane A'),
      b = await peer('Vane B');
    const { fileURLToPath } = await import('node:url');
    const source = fileURLToPath(new URL('../../page-vane/', import.meta.url));
    const { initialState } = await import('../../page-vane/configuration/data.mjs');
    for (const client of [a, b]) {
      await mkdir(join(client.profile, 'plugins/node_modules'), { recursive: true });
      await symlink(
        source,
        join(client.profile, 'plugins/node_modules/magpie-vane'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      await save(client.profile, 'plugins.json', { plugins: [{ spec: 'magpie-vane@latest' }] });
      await mkdir(join(client.profile, 'vane'));
      const config = initialState();
      if (client === a) config.displays.embedded.general.window = '7d';
      await save(client.profile, 'vane/config.json', config);
    }
    await a.connect();
    await apply(a, false, (r) => {
      r.selected = ['vane'];
    });
    await b.connect();
    await apply(b, true);
    expect((await read(b.profile, 'vane/config.json')).displays.embedded.general.window).toBe('7d');
    const generation = (await read(b.profile, 'vane/config.json')).generation;
    await b.run('undo');
    expect((await read(b.profile, 'vane/config.json')).generation).toBeGreaterThan(generation);
    expect((await read(b.profile, 'vane/config.json')).displays.embedded.general.window).not.toBe('7d');
  }));

test('remote CAS and device removal preserve provider settings and invalidate other plans', async () =>
  fixture(async ({ root, peer }) => {
    const a = await peer('primary'),
      b = await peer('secondary');
    await a.connect();
    await b.connect();
    const item = 'custom-' + randomUUID(),
      src = 'p-' + randomUUID(),
      dir = join(root, 'secondary data');
    await mkdir(dir);
    await b.run('custom_save', {
      package: item,
      name: 'local notes',
      sources: [{ id: src, label: 'docs', scope: 'notes', kind: 'directory' }],
      bindings: { [src]: dir },
    });
    const plan = await b.run('preview');
    const remote = await a.run('refresh');
    const id = (await b.run('status')).id;
    expect(remote.devices[id].name).toBe('secondary');
    await a.run('remove_device', { id });
    await expect(b.run('apply', { plan: plan.id, rules: plan.rules })).rejects.toThrow('变化');
    await expect(b.run('preview')).rejects.toThrow('登记');
    await b.connect();
    expect((await b.run('items_list')).find((i) => i.package === item).sources[0].mode).toBe('待绑定');
  }));

test('file directions cannot turn a missing source into a remote delete', async () => {
  const { resolveAction } = await import('../sync/plan.mjs');
  expect(
    resolveAction(
      { key: 'r', resource: 'p', action: 'push', local: false, remote: true },
      { directions: { p: 'push' } },
    ),
  ).toBe('skip');
  expect(
    resolveAction(
      { key: 'r', resource: 'p', action: 'conflict', local: true, remote: true },
      { directions: { p: 'pull' }, files: { r: 'auto' } },
    ),
  ).toBe('pull');
});


test('a directory without ETags can register two devices and protects concurrent creates and stale updates with DAV locks', async () =>
  fixture(async ({ peer, dav, fetcher, objects }) => {
    const client = transport({ ...dav, writeMode: 'lock' }, fetcher);
    const a = await peer('A'), b = await peer('B');
    expect(await a.run('test', dav)).toEqual({ ok: true, writeMode: 'lock' });
    expect(objects.size).toBe(0);
    const empty = await client.read();
    await a.connect();
    await expect(client.write(empty.snapshot, null)).rejects.toThrow('变化');
    const old = await client.read();
    await b.connect();
    await expect(client.write(old.snapshot, old.remote)).rejects.toThrow('变化');
    const latest = await client.read();
    expect(Object.keys(latest.snapshot.devices)).toHaveLength(2);
    const raced = await Promise.allSettled([client.write(latest.snapshot, latest.remote), client.write(latest.snapshot, latest.remote)]);
    expect(raced.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(objects.size).toBe(1);
  }, { noTag: true, locks: true }));

for (const [name, options, diagnostic] of [
  ['missing ETag and MOVE unavailable', { noTag: true }, /没有返回 ETag.*MOVE.*405/],
  ['lock ignored', { noTag: true, locks: true, ignoreLock: true }, /无令牌写入.*201/],
  ['upstream error during conditional request', { probeError: 503 }, /条件写入检查.*503/],
]) test(name, async () => fixture(async ({ peer, dav, objects }) => {
  const a = await peer('A');
  await expect(a.run('test', dav)).rejects.toThrow(diagnostic);
  await expect(a.run('connect', { ...dav, name: 'A' })).rejects.toThrow('测试当前连接');
  expect(objects.size).toBe(0);
}, options));


test('a newly written test file with a temporary weak ETag is re-read before choosing the write method', async () =>
  fixture(async ({ peer, dav, objects }) => {
    const a = await peer('A');
    expect(await a.run('test', dav)).toEqual({ ok: true, writeMode: 'etag' });
    expect(objects.size).toBe(0);
  }, { freshWeak: true }));

for (const direction of ['push', 'pull']) test(`individual ${direction} settles shared registration just like batch selection`, async () =>
  fixture(async ({ peer, dav, fetcher }) => {
    const a = await peer('A'), b = await peer('B');
    await a.connect();
    await apply(a);
    const registry = await read(b.profile, 'plugins.json');
    registry.plugins[0].options.allowInsecureBaseURL = false;
    await save(b.profile, 'plugins.json', registry);
    await b.connect();
    const plan = await b.run('preview');
    const row = plan.rows.find(r => r.resource === '@gemini');
    expect(row.action).toBe('conflict');
    const { resolveAction } = await import('../sync/plan.mjs');
    const rules = plan.rules;
    rules.selected = ['ai-studio', 'gemini-web'];
    rules.directions = { 'ai-studio': 'push', 'gemini-web': 'pull' };
    expect(resolveAction(row, rules)).toBe('conflict');
    expect(resolveAction(row, { ...rules, files: { [row.key]: 'pull' } })).toBe('pull');
    await expect(b.run('apply', {plan: plan.id, rules})).rejects.toThrow('冲突');
    for (const id of rules.selected) rules.directions[id] = direction;
    expect(resolveAction(row, rules)).toBe(direction);
    expect(resolveAction(row, { ...rules, directions: { ...rules.directions, '@gemini': direction } })).toBe(direction);
    const result = await b.run('apply', {plan: plan.id, rules});
    expect(result[direction === 'push' ? 'pushed' : 'pulled']).toBeGreaterThan(0);
    expect((await read(b.profile, 'plugins.json')).plugins[0].options.allowInsecureBaseURL).toBe(direction === 'pull');
    const snapshot = (await transport(dav, fetcher).read()).snapshot;
    expect(snapshot.rules.directions).toEqual(rules.directions);
    expect((await b.run('preview')).rows.some(r => r.resource === '@gemini')).toBe(false);
  }));


test('read errors preserve the plan and a lost committed write is reconciled without replaying it', async () => {
  const failures = {};
  await fixture(async ({ peer, dav, fetcher }) => {
    const a = await peer('writer');
    await a.connect();
    const plan = await a.run('preview');
    failures.readFailure = true;
    await expect(a.run('apply', {plan: plan.id})).rejects.toMatchObject({
      message: expect.stringMatching(/读取远端快照失败.*503/),
      syncState: 'preview-read-failed',
    });
    expect((await a.run('status')).pending).toBe(false);
    expect((await a.run('status')).recent).toBeNull();
    failures.readFailure = false;
    failures.loseReceipt = true;
    await expect(a.run('apply', {plan: plan.id})).rejects.toMatchObject({uncertain: true});
    expect((await a.run('status')).pending).toBe(true);
    expect((await a.run('status')).recent).toBeNull();
    const client = transport(dav, fetcher);
    const before = (await client.read()).remote.version;
    failures.readFailure = true;
    await expect(a.run('preview', { previousPlan: plan.id })).rejects.toMatchObject({ uncertain: true });
    expect((await a.run('status')).pending).toBe(true);
    failures.readFailure = false;
    expect(a.retire()).toBe(true);
    const replacement = await createService(a.profile, { fetcher });
    const rechecked = await replacement.execute('preview', { previousPlan: plan.id });
    expect(rechecked.rows).toHaveLength(0);
    expect(rechecked.previousApplied).toBe(true);
    expect((await replacement.execute('status')).pending).toBe(false);
    expect((await replacement.execute('status')).recent).toMatchObject({ pushed: 1, pulled: 0, skipped: 0, mode: 'manual' });
    await expect(replacement.execute('apply', { plan: plan.id })).rejects.toMatchObject({ syncState: 'preview-stale' });
    expect((await client.read()).remote.version).toBe(before);
    replacement.close();
  }, failures);
});

test('opening a folder preserves the preview and still detects subsequent file edits', async () =>
  fixture(async ({ root, peer }) => {
    const { EventEmitter } = await import('node:events');
    const opened = [];
    const target = await peer('folder', { launch(_, [folder]) {
      opened.push(folder);
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('spawn'));
      return child;
    } });
    const item = 'custom-' + randomUUID(), source = 'p-' + randomUUID();
    const file = join(root, 'sample.txt');
    await writeFile(file, 'first');
    await target.run('custom_save', {
      package: item, name: 'Sample', sources: [{ id: source, label: 'sample', kind: 'file' }], bindings: { [source]: file },
    });
    await target.connect();
    const plan = await target.run('preview', { item });
    await target.run('open_folder', { item, source });
    expect(opened).toHaveLength(1);
    await target.run('apply', { plan: plan.id, rules: plan.rules });
    const next = await target.run('preview', { item });
    await target.run('open_folder', { item, source });
    await writeFile(file, 'changed');
    await expect(target.run('apply', { plan: next.id, rules: next.rules })).rejects.toThrow('变化');
  }));
