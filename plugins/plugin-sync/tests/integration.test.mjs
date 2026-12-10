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

async function fixture(fn) {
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
        if (req.method === 'DELETE') {
          objects.delete(name);
          return reply(204);
        }
        if (req.method === 'GET') return data ? reply(200, data, { ETag: etag(data) }) : reply(404);
        if (req.method === 'PUT') {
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
    const fetcher = (url, opts) => fetch(url, { ...opts, tls: { ca }, proxy: null });
    const dav = {
      url: `https://localhost:${server.port}/sync/`,
      account: 'test',
      password: 'fixture',
      phrase: 'isolated fixture phrase',
    };
    async function peer(name) {
      const profile = join(root, name);
      await mkdir(profile);
      await writeFile(
        join(profile, 'plugins.json'),
        JSON.stringify({
          plugins: [{ spec: 'magpie-gemini-web@latest', options: { allowInsecureBaseURL: true } }],
        }),
      );
      const service = await createService(profile, { fetcher });
      clients.push(service);
      return {
        profile,
        run: service.execute,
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
    await b.run('apply', { plan: preview.id, rules: preview.rules });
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
    await b.run('path_set', { item, source, path: dirB });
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
