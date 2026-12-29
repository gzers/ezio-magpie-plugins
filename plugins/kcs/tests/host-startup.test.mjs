import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'bun:test';
import { openBindings } from '../state.mjs';

async function handoff(hold) {
  const directory = await mkdtemp(join(tmpdir(), 'kcs-startup-'));
  const pkg = join(directory, 'package');
  await cp(fileURLToPath(new URL('..', import.meta.url)), pkg, {
    recursive: true,
    filter: (path) => !path.endsWith('.runtime'),
  });
  const previous = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('old listener') });
  const port = previous.port;
  const origin = `http://127.0.0.1:${port}`;
  const marker = join(pkg, 'page', '.runtime', `service-v1-${previous.port}.gif`);
  const script = `
    import {launch} from ${JSON.stringify(pathToFileURL(join(pkg, 'host.mjs')).href)};
    launch({directory:process.argv[1],port:Number(process.argv[2]),readProviders:async()=>new Map(),upstream:new URL('http://127.0.0.1:3425'),role:async()=>process.ppid||12345});
    console.log('registered');
    setInterval(()=>{},1000);
  `;
  await mkdir(join(directory, 'kcs'));
  await writeFile(
    join(directory, 'plugins.json'),
    JSON.stringify({ plugins: [{ spec: pkg, options: { controlPort: port } }] }),
  );
  const db = openBindings(join(directory, 'kcs', 'threads.sqlite'));
  db.reserve('inflight', { provider: 'p', key: 'fixture', base: 'fixture' });
  const children = [];
  async function launch() {
    const child = Bun.spawn([process.execPath, '-e', script, directory, String(port)], {
      stdout: 'pipe',
      stderr: 'inherit',
    });
    children.push(child);
    const reader = child.stdout.getReader();
    const { value } = await reader.read();
    assert.match(new TextDecoder().decode(value), /registered/);
    reader.releaseLock();
    return child;
  }
  async function ready() {
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(origin, { signal: AbortSignal.timeout(300) });
        if (res.ok && /<title>KCS for Magpie/.test(await res.text())) return;
      } catch {}
      await Bun.sleep(100);
    }
    throw Error('KCS never acquired the port');
  }
  try {
    const before = Date.now();
    const first = await launch();
    assert(Date.now() - before < 2500, 'registration must not wait for the old host');
    await Bun.sleep(hold);
    assert.equal(await (await fetch(origin)).text(), 'old listener');
    assert.equal(db.get('inflight').ready, 0);
    assert.equal((await readFile(marker)).readUInt16LE(8), 3);
    await previous.stop(true);
    await ready();
    assert.equal(db.get('inflight').ready, 0, 'inactive gateway never mutates pending bindings');
    const pulse = await readFile(marker);
    assert.equal(pulse.readUInt16LE(8), 1);
    if (hold > 4000) {
      await launch();
      await Bun.sleep(2000);
      assert.equal((await readFile(marker)).readUInt16LE(8), 1);
      first.kill();
      await first.exited;
      await ready();
    }
  } finally {
    previous.stop(true);
    db.close();
    for (const child of children) if (child.exitCode === null) child.kill();
    await Promise.all(children.map((c) => c.exited));
    await rm(directory, { recursive: true, force: true });
  }
}
test('short overlap hands off the settings port', () => handoff(500), 10000);
test(
  'registration survives the previous 4s deadline and a same-parent reload retires the prior generation',
  () => handoff(5200),
  18000,
);
