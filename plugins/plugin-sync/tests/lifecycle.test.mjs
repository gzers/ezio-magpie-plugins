import { test, expect } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createLocalService } from '../runtime/local-service/lifecycle.mjs';
import { pageController } from '../http.mjs';
import { priorOwner } from '../runtime/local-service/listener.mjs';
import { randomUUID } from 'node:crypto';

const temp = () => mkdtempSync(join(tmpdir(), 'ps-lease-'));
const fake = { bind() {}, activate() {}, initialize() {} };

test('single flight, initialization failures, cancellation and inverse cleanup', async () => {
  const calls = [];
  let code = 'EADDRINUSE';
  const controller = createLocalService({
    bind(ctx) { calls.push('bind'); ctx.defer(() => calls.push('unbind')); },
    initialize(ctx) { ctx.defer(() => calls.push('release')); if(code) throw Object.assign(Error(), { code }); },
    activate() { calls.push('activate'); },
  });
  const first = controller.start();
  expect(controller.checkNow()).toBe(first);
  expect(await first).toMatchObject({phase:'failed', reason:'initFailed'});
  expect(calls).toEqual(['bind','release','unbind']);
  code = 'EACCES';
  expect((await controller.checkNow()).reason).toBe('permission');
  code = null;
  await controller.checkNow(); await controller.start();
  expect(calls.filter(v => v === 'activate')).toHaveLength(1);
  await Promise.all([controller.stop(),controller.stop()]);
  expect((await controller.checkNow()).phase).toBe('stopped');
});

test('stop during initialization drains late result before releasing a configuration lock', async () => {
  const directory = temp(), gate = Promise.withResolvers(), init = Promise.withResolvers();
  const events = [];
  const old = createLocalService({ ...fake, directory, async initialize(ctx) {
    init.resolve(); await gate.promise; ctx.defer(() => events.push('drained'));
  }, activate() { events.push('stale'); }});
  const other = createLocalService({ ...fake, directory, port: 23457, activate() { events.push('active'); } });
  try {
    void old.start(); await init.promise; const stopped = old.stop();
    expect((await other.start()).reason).toBe('ownerBusy');
    gate.resolve(); await stopped; await other.checkNow();
    expect(events).toEqual(['drained','active']);
  } finally { await other.stop(); rmSync(directory,{recursive:true}); }
});

test('disabled waiter cannot reclaim its port, and legacy evidence blocks even on a different port', async () => {
  const profile = temp(), holder = Bun.serve({hostname:'127.0.0.1', port:0, fetch:()=>new Response('other')});
  let enabled = true, count = 0;
  const port = holder.port;
  const page = pageController(port,profile,()=>{count++; return {close(){}};},{enabled:()=>enabled});
  try {
    await page.start(); enabled = false; await holder.stop(true); await Bun.sleep(500);
    expect(page.status().phase).toBe('stopped'); expect(count).toBe(0);
    const file = join(profile,'page-owner-16500.json');
    writeFileSync(file, '{'); expect(priorOwner(profile,port)).toBe('ownerBusy');
    writeFileSync(file, JSON.stringify({pid:process.ppid, parent:1,id:randomUUID()}));
    expect(priorOwner(profile,16500)).toBe('previous'); expect(priorOwner(profile,port)).toBe('ownerBusy');
    unlinkSync(file); expect(priorOwner(profile,port)).toBeUndefined();
  } finally { await page.stop(); rmSync(profile,{recursive:true}); }
});
