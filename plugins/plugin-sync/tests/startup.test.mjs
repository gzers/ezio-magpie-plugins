import { test, expect } from 'bun:test';
import { pageController } from '../http.mjs';
import { withHostLock } from '../sync/host-lock.mjs';
import { mkdtemp, rm, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fake = () => ({ close() {}, execute() { throw Error('unexpected operation'); } });
async function startPage(port, initialize) {
  const page = pageController(port, null, initialize);
  await page.start();
  while (page.status().phase !== 'ready') await Bun.sleep(20);
  return { close: page.stop };
}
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
  });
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

test('persistent conflict leaves tools registered, never queues apply and recovers without a second start', async () => {
  const other = occupy(), port = other.port;
  let calls = 0;
  const page = pageController(port, null, () => ({ close() {}, execute() { calls++; } }));
  try {
    await page.start();
    expect(page.execute('apply', {})).toMatchObject({ executed: false, code: 'service_waiting', reason: 'occupied' });
    await Bun.sleep(2600);
    expect(page.status().phase).toBe('waiting');
    expect(await (await fetch(other.url)).text()).toBe('other');
    await other.stop(true);
    await Bun.sleep(1300);
    expect(page.status().phase).toBe('ready');
    expect(calls).toBe(0);
  } finally { await page.stop(); await other.stop(true); }
}, 8000);

test('replacement takes the same port once the old Plugin Sync stops applying, while its Bun host survives', async () => {
  const root = await mkdtemp(join(tmpdir(), 'plugin-sync-handoff-'));
  const portProbe = occupy(), port = portProbe.port;
  await portProbe.stop(true);
  const entry = new URL('../http.mjs', import.meta.url).href;
  const spawn = role => Bun.spawn([
    process.execPath, '-e', `
      import { existsSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      const { pageController } = await import(${JSON.stringify(entry)});
      const [profile, port, role] = Bun.argv.slice(-3);
      const page = pageController(Number(port), profile, () => {
        writeFileSync(join(profile, role), '');
        return {
          close() {},
          tryRetire() { return existsSync(join(profile, 'drained')); },
        };
      });
      await page.start();
      while (page.status().phase !== 'ready') await Bun.sleep(20);
      console.log('ready');
      setInterval(() => {}, 50);
    `, root, String(port), role,
  ], { stdout: 'pipe', stderr: 'inherit' });
  const old = spawn('old');
  const oldOutput = old.stdout.getReader();
  let next, nextOutput;
  try {
    expect(new TextDecoder().decode((await oldOutput.read()).value)).toContain('ready');
    next = spawn('next');
    nextOutput = next.stdout.getReader();
    await Bun.sleep(450);
    expect(await Bun.file(join(root, 'next')).exists()).toBe(false);
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
    await writeFile(join(root, 'drained'), '');
    expect(new TextDecoder().decode((await nextOutput.read()).value)).toContain('ready');
    expect(old.exitCode).toBeNull();
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(200);
  } finally {
    next?.kill();
    old.kill();
    await Promise.all([old.exited, next?.exited, oldOutput.cancel(), nextOutput?.cancel()]);
    await rm(root, { recursive: true, force: true });
  }
}, 10000);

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

test('journal re-reads the refreshed credential while locked, on apply and undo', async () => {
  const { jsonChange, journal } = await import('../sync/transaction.mjs');
  const { readFile, mkdir } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'plugin-sync-refresh-'));
  try {
    const folder = join(root, 'plugin-sync'), file = join(root, 'plugin-auth.json');
    await mkdir(folder);
    const before = { unrelated: { refresh: 'fixture-initial' } };
    const after = { ...before, selected: { key: 'fixture-selected' } };
    await writeFile(file, JSON.stringify(before));
    const log = journal(folder), store = {value:{}, save: async () => {}};
    const pending = await log.prepare([jsonChange(file, before, after, {})], null, {});
    for (const undo of [false, true]) {
      await writeFile(file + '.lock', '', {flag:'wx'});
      const action = undo ? log.revert(await log.undo(), store) : log.finish(pending, store);
      await Bun.sleep(80);
      const concurrent = JSON.parse(await readFile(file));
      expect(Boolean(concurrent.selected)).toBe(undo);
      concurrent.unrelated.refresh = undo ? 'fixture-after-undo' : 'fixture-rotated';
      await writeFile(file, JSON.stringify(concurrent));
      await unlink(file + '.lock');
      await action;
      const actual = JSON.parse(await readFile(file));
      expect(actual.unrelated).toEqual(concurrent.unrelated);
      expect(Boolean(actual.selected)).toBe(!undo);
    }
  } finally { await rm(root, {recursive:true, force:true}); }
});

test('a replaced service reports page expiry separately from a remote failure before executing actions', async () => {
  const other = occupy(), port = other.port;
  await other.stop(true);
  let requests = 0;
  const page = await startPage(port, () => ({ close() {}, execute() { requests++; } }));
  try {
    const origin = `http://127.0.0.1:${port}`;
    for (const action of ['preview', 'refresh', 'test', 'apply']) {
      const response = await fetch(`${origin}/api/${action}`, {
        method: 'POST', headers: { Origin: origin, 'X-Sync-Control': 'obsolete-test-page' }, body: '{}',
      });
      expect(response.status).toBe(403);
      expect((await response.json()).code).toBe('page-expired');
    }
    expect(requests).toBe(0);
  } finally { await page.close(); }
});
