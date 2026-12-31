import { workspace } from './models/workspace.mjs';
import { speeds } from './models/tools.mjs';
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createLocalService } from './runtime/local-service/lifecycle.mjs';
import { acquire } from './runtime/local-service/ownership.mjs';
import { publishSignal } from './runtime/local-service/signal.mjs';
import { resident } from './runtime/local-service/listener.mjs';
import { migrate } from './migration.mjs';
import { history } from './history.mjs';
import { installObserver } from './hooks.mjs';
import { createRuntime } from './runtime.mjs';
import { openBindings, openState } from './state.mjs';
import { services } from './services.mjs';
import { servePage } from './page-service.mjs';
import manifest from './package.json' with { type: 'json' };

// A missing/unreadable registry pauses ownership. An explicit removal is terminal.
function registration(directory, port) {
  try {
    const { plugins } = JSON.parse(readFileSync(join(directory, 'plugins.json'), 'utf8'));
    if (
      plugins.some(({ spec, off, disabled }) => {
        if (off || disabled || typeof spec !== 'string') return false;
        if (/^(?:(?:npm:)?magpie-kcs(?:@[^/]+)?|github:gzers\/magpie-kcs(?:#.*)?)$/i.test(spec)) return true;
        try {
          const p = spec.startsWith('file://') ? fileURLToPath(spec) : spec.replace(/^file:/, '');
          return (
            isAbsolute(p) &&
            JSON.parse(readFileSync(join(p.replace(/[/\\]index\.mjs$/, ''), 'package.json'), 'utf8')).name ===
              'magpie-kcs'
          );
        } catch {
          return false;
        }
      })
    )
      return false;
    const entry = plugins.find(({ spec }) => {
      if (typeof spec !== 'string') return false;
      if (/^(npm:)?magpie-quill(@[^/]+)?$/.test(spec) || /^github:gzers\/magpie-quill(#.*)?$/i.test(spec))
        return true;
      try {
        const path = spec.startsWith('file://') ? fileURLToPath(spec) : spec.replace(/^file:/, '');
        if (!isAbsolute(path)) return false;
        const canonical = (p) => (process.platform === 'win32' ? realpathSync(p).toLowerCase() : realpathSync(p));
        return [import.meta.dir, join(import.meta.dir, 'index.mjs')].some((p) => canonical(p) === canonical(path));
      } catch {
        return false;
      }
    });
    return !entry ||
      entry.off ||
      entry.disabled ||
      (entry.options?.controlPort ?? manifest.magpie.page.service.port) !== port
      ? false
      : entry.spec;
  } catch {
    return null;
  }
}

export function launch({
  directory,
  port,
  options,
  upstream,
  readProviders,
  role = resident,
  signals = new URL('./page/.runtime/', import.meta.url),
}) {
  const folder = join(directory, 'kcs'),
    path = join(folder, 'threads.sqlite');
  let id,
    parent,
    generation,
    spec,
    store,
    page,
    closeSignal,
    lastHeight,
    disposed = false;
  const hasParent = () => process.platform === 'win32' || parent === process.ppid;
  const enabled = () => {
    if (disposed || !hasParent()) return false;
    const registered = registration(directory, port);
    if (registered === false || (registered && spec && registered !== spec)) return false;
    if (!id) return true;
    try {
      return readFileSync(generation, 'utf8') === id;
    } catch {
      return false;
    }
  };
  const eligible = () => enabled() && !!spec && registration(directory, port) === spec;
  function getHistory() {
    if (!store) {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      store = history(join(folder, 'observations.sqlite'));
    }
    return store;
  }
  // The asynchronous hook may record only receipts belonging to this host.
  // It needs neither a control socket nor the thread database.
  const detach = installObserver({
    directory,
    origin: upstream,
    get store() {
      return getHistory();
    },
    enabled: () => (parent ? enabled() : !disposed && !!registration(directory, port)),
  });
  function signal(height) {
    if (lastHeight === height) return;
    closeSignal?.();
    closeSignal = null;
    lastHeight = undefined;
    if (!height) return;
    // Serialize the status image as well as the database. A second parent
    // sharing the installed directory must not overwrite a live ready pulse.
    const release = acquire(join(fileURLToPath(signals), String(port)));
    if (!release) {
      if (height === 1) throw Error('signalBusy');
      return;
    }
    try {
      const close = publishSignal(port, signals, height);
      closeSignal = () => {
        close();
        if (height === 1) release();
      };
      lastHeight = height;
    } catch (error) {
      if (height === 1) release();
      throw error;
    } finally {
      if (height !== 1) release();
    }
  }
  const control = createLocalService({
    port,
    directory: folder,
    enabled,
    bind(ctx) {
      const entry = registration(directory, port);
      if (!entry) throw Error('registryUnavailable');
      if (!id) {
        spec = entry;
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        generation = join(folder, 'host-' + parent + '.generation');
        const next = randomUUID(),
          temp = generation + '.' + next;
        writeFileSync(temp, next, { mode: 0o600 });
        renameSync(temp, generation);
        id = next;
      }
      const listener = servePage(port, () => (control.status().writer && eligible() ? page : null));
      ctx.defer(() => listener.stop(true));
    },
    initialize(ctx) {
      if (!eligible()) throw Error('inactive');
      const db = getHistory();
      migrate(directory, path, options, Number(upstream.port));
      const state = openState(path, options, Number(upstream.port));
      ctx.defer(() => state.close());
      const bindings = openBindings(path);
      ctx.defer(() => bindings.close());
      const live = () => ctx.current() && eligible() && control.status().writer;
      const runtime = createRuntime({
        upstream,
        controlPort: port,
        state,
        bindings,
        readProviders,
        version: manifest.version,
        eligible: live,
      });
      const api = services(upstream, runtime, db, readProviders, manifest.version, live);
      page = {
        runtime,
        services: api,
        readProviders,
        models: workspace(directory, live),
        speeds: (v, id) => speeds(upstream, v, id),
      };
      ctx.defer(async () => {
        page = null;
        await Promise.all([runtime.retire(), api.close()]);
      });
      // An explicit check here catches file errors before any binding mutation.
      readFileSync(new URL('./page/settings.html', import.meta.url));
    },
    activate(ctx) {
      if (!eligible()) throw Error('inactive');
      signal(1);
      ctx.defer(() => signal());
    },
    dispose() {
      disposed = true;
      detach();
      signal();
      store?.close();
    },
  });
  control.subscribe(({ phase, reason }) => {
    if (phase === 'ready') {
      void page.runtime.startIfConfigured();
      return;
    }
    const height = { occupied: 3, ownerBusy: 4, permission: 5, initFailed: 6 }[reason];
    if (height) signal(height);
    if (phase === 'stopping') signal();
  });
  const started = (async () => {
    try {
      parent = await role();
    } catch {
      if (!disposed) {
        try {
          signal(7);
        } catch {}
      }
      return;
    }
    if (!parent || disposed) return control.stop();
    await control.start();
  })();
  return { started, stop: control.stop, status: control.status };
}
