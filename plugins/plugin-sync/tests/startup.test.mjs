import { test, expect } from 'bun:test';
import { startPage } from '../http.mjs';
import { withHostLock } from '../sync/host-lock.mjs';
import { mkdtemp, rm, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fake = () => ({ close() {}, execute() { throw Error('unexpected operation'); } });
const silent = () => () => {};
const occupy = () => Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('other') });

test('waits for a real bind before initialization and gates requests until ready', async () => {
  const other = occupy(), port = other.port;
  let initialized = 0;
  const gate = Promise.withResolvers();
  const init = Promise.withResolvers();
  const started = startPage(port, async () => {
    initialized++;
    init.resolve();
    await gate.promise;
    return fake();
  }, silent);
  await Bun.sleep(80);
  expect(initialized).toBe(0);
  await other.stop(true);
  await init.promise;
  try {
    const waiting = await fetch(`http://127.0.0.1:${port}/`);
    expect(waiting.status).toBe(503);
  } finally { gate.resolve(); }
  const page = await started;
  try {
    expect(initialized).toBe(1);
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
  } finally { await page.close(); }
});

test('persistent conflict expires, leaves the owner alive and later recovers', async () => {
  const other = occupy(), port = other.port;
  try {
    await expect(startPage(port, () => { throw Error('early initialization'); }, silent)).rejects.toThrow(`127.0.0.1:${port}`);
    expect(await (await fetch(other.url)).text()).toBe('other');
  } finally { await other.stop(true); }
  await expect(startPage(port, () => { throw Error('bad device'); }, silent)).rejects.toThrow('bad device');
  const page = await startPage(port, fake, silent);
  await page.close();
});

test('a host credential lock prevents any write until released', async () => {
  const root = await mkdtemp(join(tmpdir(), 'plugin-sync-lock-'));
  try {
    const file = join(root, 'plugin-auth.json');
    await writeFile(file + '.lock', '', {flag:'wx'});
    let entered = false;
    const work = withHostLock(file, true, () => { entered = true; });
    await Bun.sleep(70);
    expect(entered).toBe(false);
    await unlink(file + '.lock');
    await work;
    expect(entered).toBe(true);
    const enteredLock = Promise.withResolvers(), release = Promise.withResolvers();
    const login = join(root, 'logins.json');
    const owner = withHostLock(login, false, async () => { enteredLock.resolve(); await release.promise; });
    await enteredLock.promise;
    let second = false;
    const waiter = withHostLock(login, false, () => { second = true; });
    await Bun.sleep(70);
    expect(second).toBe(false);
    release.resolve(); await owner; await waiter;
    expect(second).toBe(true);
  } finally { await rm(root, {recursive:true, force:true}); }
});
