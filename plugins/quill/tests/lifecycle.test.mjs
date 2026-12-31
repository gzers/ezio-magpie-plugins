import manifest from '../package.json' with { type: 'json' };
import { test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { launch } from '../host.mjs';
import { history, digest } from '../history.mjs';
import { openState, openBindings } from '../state.mjs';
import { acquire } from '../runtime/local-service/ownership.mjs';
const hold = () => Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('other') });
async function until(cb) {
  for (let i = 0; i < 100; i++) {
    if (await cb()) return;
    await Bun.sleep(60);
  }
  throw Error('handoff timed out');
}
function fixture() {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'kcs-control-'))),
    folder = join(directory, 'kcs');
  mkdirSync(folder);
  const listener = hold(),
    port = listener.port;
  const register = (entries) =>
    writeFileSync(join(directory, 'plugins.json'), JSON.stringify({ plugins: entries }));
  const entry = { spec: 'npm:magpie-quill', options: { controlPort: port } };
  register([entry]);
  const signals = pathToFileURL(join(directory, 'signals') + '/');
  const control = () =>
    launch({
      directory,
      port,
      signals,
      upstream: new URL('http://127.0.0.1:3425'),
      role: async () => process.ppid || 12345,
      readProviders: async () => new Map(),
    });
  return {
    directory,
    folder,
    register,
    entry,
    listener,
    port,
    control,
    clear() {
      listener.stop(true);
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
test('0.2.0 profile reopens after page handoff; secondary port independently retries without touching pending work', async () => {
  const fx = fixture(),
    gateway = hold();
  const path = join(fx.folder, 'threads.sqlite');
  const old = process.env.KCS_PREVIOUS_STATE
    ? await import(process.env.KCS_PREVIOUS_STATE)
    : { openState, openBindings };
  const db = old.openState(path, {}, 3425),
    bindings = old.openBindings(path);
  const options = { autoStart: true, port: gateway.port, profiles: [] };
  db.write(0, options);
  for (const id of ['pending', 'confirmed']) bindings.reserve(id, { provider: 'a', key: 'fixture', base: 'test' });
  bindings.confirm('confirmed');
  const control = fx.control();
  const url = 'http://127.0.0.1:' + gateway.port + '/healthz';
  try {
    await control.started;
    expect(control.status().writer).toBe(false);
    expect(bindings.get('pending').ready).toBe(0);
    await fx.listener.stop(true);
    await until(() => control.status().writer);
    expect((await fetch('http://127.0.0.1:' + fx.port + '/')).ok).toBe(true);
    await Bun.sleep(1200);
    expect(await (await fetch(url)).text()).toBe('other');
    expect(bindings.get('pending').ready).toBe(0);
    await gateway.stop(true);
    await until(async () => {
      try {
        return (await (await fetch(url)).json()).version === manifest.version;
      } catch {
        return false;
      }
    });
    expect(bindings.get('pending')).toBeNull();
    expect(bindings.get('confirmed').ready).toBe(1);
    expect(db.read()).toEqual({ options, revision: 1 });
    await control.stop();
    expect(control.status().phase).toBe('stopped');
  } finally {
    await control.stop();
    gateway.stop(true);
    db.close();
    bindings.close();
    fx.clear();
  }
}, 15000);
for (const kind of ['disabled', 'uninstalled'])
  test('waiting instance stays retired after ' + kind, async () => {
    const fx = fixture(),
      control = fx.control();
    try {
      await control.started;
      fx.register(kind === 'disabled' ? [{ ...fx.entry, off: true }] : []);
      await until(() => control.status().phase === 'stopped');
      await fx.listener.stop(true);
      await Bun.sleep(350);
      expect(control.status().writer).toBe(false);
      fx.register([fx.entry]);
      const next = fx.control();
      try {
        await next.started;
        expect(next.status().writer).toBe(true);
      } finally {
        await next.stop();
      }
    } finally {
      await control.stop();
      fx.clear();
    }
  });
test('alias lock and initialization failure both release the port; retry publishes a fresh status', async () => {
  const fx = fixture();
  const alias = join(fx.directory, 'alias');
  symlinkSync(fx.folder, alias, process.platform === 'win32' ? 'junction' : 'dir');
  const release = acquire(alias);
  await fx.listener.stop(true);
  const control = fx.control();
  try {
    await control.started;
    expect(control.status().reason).toBe('ownerBusy');
    fx.register([fx.entry, { spec: 'npm:magpie-superba' }]);
    release();
    await until(() => control.status().reason === 'initFailed');
    expect(control.status().writer).toBe(false);
    fx.register([fx.entry]);
    await until(() => control.status().writer);
  } finally {
    release();
    await control.stop();
    fx.clear();
  }
}, 12000);
test('overlapping receipt writers preserve preferences, ordering, first alert and correct account', () => {
  const fx = fixture(),
    path = join(fx.folder, 'observations.sqlite'),
    a = history(path),
    b = history(path);
  try {
    const row = {
      session: digest('s'),
      time: Date.now(),
      writer: digest('a'),
      provider: 'a',
      model: 'test',
      seal: digest('one'),
    };
    a.saveGeneral({ theme: 'dark', refresh: 15, paths: false });
    a.record(row);
    b.record(row);
    b.record({ ...row, writer: 'wrong', seal: 'wrong', time: row.time + 1 });
    expect(b.find(row.session).seal).toBe(row.seal);
    b.record({ ...row, time: row.time + 2, incoming: row.seal, conflict: 'b' });
    a.record({ ...row, time: row.time + 1, incoming: row.seal });
    a.record({ ...row, time: row.time + 3, incoming: row.seal });
    expect(b.events().map((e) => e.kind)).toEqual(['first', 'conflict', 'recovered']);
    expect(b.settings().theme).toBe('dark');
  } finally {
    a.close();
    b.close();
    fx.clear();
  }
});

test('Quill yields its writer to an enabled legacy KCS even on a different control port', async () => {
  const fx = fixture();
  fx.register([fx.entry, { spec: 'npm:magpie-kcs@0.3.3', options: { controlPort: 43694 } }]);
  await fx.listener.stop(true);
  const control = fx.control();
  try {
    await control.started;
    expect(control.status().writer).toBe(false);
    fx.register([fx.entry, { spec: 'magpie-kcs', off: true }]);
    const next = fx.control();
    try {
      await next.started;
      expect(next.status().writer).toBe(true);
    } finally {
      await next.stop();
    }
  } finally {
    await control.stop();
    fx.clear();
  }
});
