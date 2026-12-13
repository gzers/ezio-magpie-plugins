import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'bun:test';

const source = fileURLToPath(new URL('..', import.meta.url));
async function waitFor(check) {
  for (let i = 0; i < 100; i++) {
    const value = await check().catch(() => null);
    if (value) return value;
    await Bun.sleep(100);
  }
  throw Error('Vane service state did not change');
}

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'vane-handoff-'));
  const allocation = createServer();
  await new Promise(resolve => allocation.listen(0, '127.0.0.1', resolve));
  const port = allocation.address().port;
  await new Promise(resolve => allocation.close(resolve));
  const origin = `http://127.0.0.1:${port}/`;
  const profile = join(dir, 'profile'), children = [];
  const gate = Promise.withResolvers();
  const gateway = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch() {
    await gate.promise;
    return Response.json({ cursor: 'test:1', routes: [] });
  } });
  const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
  async function launch(name, version = manifest.version, directory = profile) {
    const pkg = join(dir, name);
    await mkdir(pkg);
    for (const file of ['index.mjs', 'projection.mjs', 'configuration', 'options', 'page']) {
      await cp(join(source, file), join(pkg, file), { recursive: true, filter: path => !path.endsWith('/.runtime') && !path.endsWith('\\.runtime') });
    }
    const meta = structuredClone(manifest);
    meta.version = version;
    meta.magpie.page.service.port = port;
    await writeFile(join(pkg, 'package.json'), JSON.stringify(meta));
    const init = `const {default: plugin} = await import(${JSON.stringify(pathToFileURL(join(pkg, 'index.mjs')).href)});
      const result = await plugin.server(${JSON.stringify({ directory })});
      console.log(Object.hasOwn(result.tool, 'activity_get') ? 'registered' : 'invalid');
      setInterval(() => {}, 1000);`;
    const child = Bun.spawn([process.execPath, '--eval', init], { cwd: pkg, env: { ...process.env, MAGPIE_ADDR: `127.0.0.1:${gateway.port}` }, stdout: 'pipe', stderr: 'inherit' });
    children.push(child);
    const reader = child.stdout.getReader();
    try {
      const { value } = await reader.read();
      assert.match(new TextDecoder().decode(value), /registered/);
    } finally { reader.releaseLock(); }
    const marker = async () => (await readFile(join(pkg, 'page', '.runtime', `vane-${version}.gif`))).readUInt16LE(6);
    return { child, marker };
  }
  const ready = async () => (await fetch(new URL('ready', origin), { signal: AbortSignal.timeout(500) })).json();
  async function dispose() {
    gate.resolve();
    for (const child of children) child.kill();
    await Promise.all(children.map(child => child.exited));
    await gateway.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
  return { origin, port, profile, launch, ready, gate, dispose, version: manifest.version };
}

test('a different release waits past eight seconds and preserves the old request until release', async () => {
  const f = await fixture();
  try {
    const old = await f.launch('old', '0.4.9');
    const html = await (await fetch(f.origin)).text();
    const key = html.match(/name="vane-api" content="([^"]+)"/)[1];
    const result = fetch(new URL('api/snapshot', f.origin), { headers: { 'X-Vane-Key': key } });
    const next = await f.launch('next');
    const initial = await next.marker();
    assert(initial >= 33 && initial <= 64);
    await Bun.sleep(8200);
    assert.equal((await f.ready()).version, '0.4.9');
    assert.notEqual(await next.marker(), initial);
    f.gate.resolve();
    assert.equal((await result).status, 200);
    old.child.kill();
    await old.child.exited;
    await waitFor(async () => (await f.ready()).version === f.version);
    await waitFor(async () => (await next.marker()) < 33);
    const settings = await fetch(new URL('api/config?scope=embedded', f.origin), { headers: { 'X-Vane-Key': key } });
    assert.equal(settings.status, 200, 'a previously open settings page retains access');
  } finally { await f.dispose(); }
}, 26000);

test('same profile reuses the listener and a different profile does not advertise it', async () => {
  const f = await fixture();
  try {
    const owner = await f.launch('owner');
    const same = await f.launch('same');
    const other = await f.launch('other', f.version, join(f.profile, 'different'));
    assert((await same.marker()) < 33);
    assert((await other.marker()) >= 65 && (await other.marker()) <= 96);
    other.child.kill();
    await other.child.exited;
    owner.child.kill();
    await owner.child.exited;
    await waitFor(async () => (await f.ready()).version === f.version);
  } finally { await f.dispose(); }
}, 20000);

test('a foreign listener remains untouched and the real service starts after release', async () => {
  const f = await fixture();
  let occupied;
  const observed = [];
  try {
    occupied = Bun.serve({ hostname: '127.0.0.1', port: f.port, fetch(request) {
      observed.push([request.method, new URL(request.url).pathname, request.headers.get('X-Vane-Key')]);
      return Response.json({ version: f.version });
    } });
    const next = await f.launch('next');
    assert((await next.marker()) >= 65 && (await next.marker()) <= 96);
    assert.deepEqual(observed, [['GET', '/ready', null]]);
    await assert.rejects(readFile(join(f.profile, 'vane', 'config.json')), { code: 'ENOENT' });
    if (process.env.VANE_LONG_HANDOFF) await Bun.sleep(61000);
    const released = Date.now();
    await occupied.stop(true);
    occupied = null;
    await waitFor(async () => (await next.marker()) < 33);
    assert.equal((await f.ready()).version, f.version);
    assert(Date.now() - released < 5000);
    console.log('Listener recovered in', Date.now() - released, 'ms');
  } finally { await occupied?.stop(true); await f.dispose(); }
}, process.env.VANE_LONG_HANDOFF ? 85000 : 20000);
