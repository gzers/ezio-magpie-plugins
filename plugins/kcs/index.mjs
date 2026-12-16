import { mkdir, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRuntime } from './runtime.mjs';
import { openBindings, openState } from './state.mjs';
import { servePage } from './page-service.mjs';
import { history } from './history.mjs';
import { installObserver } from './hooks.mjs';
import { services } from './services.mjs';
import { migrate } from './migration.mjs';
import manifest from './package.json' with { type: 'json' };

function gatewayOrigin() {
  const address = process.env.MAGPIE_ADDR || '127.0.0.1:3425';
  const normalized = address
    .replace(/^0\.0\.0\.0:/, '127.0.0.1:')
    .replace(/^\[::\]:/, '[::1]:')
    .replace(/^:/, '127.0.0.1:');
  const url = new URL(`http://${normalized}`);
  if (
    !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw Error('KCS requires a loopback Magpie gateway');
  }
  return url;
}

async function start(input, options) {
  if (!isAbsolute(input?.directory || '')) throw Error('The Magpie profile directory is unavailable');
  const upstream = gatewayOrigin();
  const control = manifest.magpie.page.service;
  const controlPort = options?.[control.option] ?? control.port;
  if (
    !Number.isInteger(controlPort) ||
    controlPort < 1024 ||
    controlPort > 65535 ||
    controlPort === Number(upstream.port)
  )
    throw Error('Invalid KCS control port');
  const folder = join(input.directory, 'kcs');
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, 'threads.sqlite');
  const readProviders = async () => {
    try {
      const { providers } = JSON.parse(await readFile(join(input.directory, 'providers.json'), 'utf8'));
      return new Map(providers.map((provider) => [provider.id, provider]));
    } catch (error) {
      if (error.code === 'ENOENT') return new Map();
      throw error;
    }
  };
  migrate(input.directory, path, options, Number(upstream.port));
  const deadline = performance.now() + 4000;
  for (;;) {
    const state = openState(path, options, Number(upstream.port));
    let bindings, runtime, store;
    try {
      bindings = openBindings(path);
      runtime = createRuntime({ upstream, controlPort, state, bindings, readProviders, version: manifest.version });
      store = history(join(folder, 'observations.sqlite'));
      servePage(
        controlPort,
        runtime,
        readProviders,
        services(upstream, runtime, store, readProviders, manifest.version),
      );
      // While waiting for the port, the previous host still owns its in-flight reservations.
      bindings.clearPending();
      installObserver({ origin: upstream, store });
    } catch (error) {
      store?.close();
      bindings?.close();
      state.close();
      if (error.code !== 'EADDRINUSE') throw error;
      if (performance.now() >= deadline) {
        throw Error(`KCS settings port ${controlPort} is still occupied after waiting for the previous listener`, {
          cause: error,
        });
      }
      // Magpie may start a new plugin host while the previous one is exiting.
      await delay(200);
      continue;
    }
    await runtime.startIfConfigured();
    return {};
  }
}

let startup;
export default {
  id: 'ezio-magpie-kcs',
  server(input, options) {
    return (startup ??= start(input, options).catch((error) => {
      startup = undefined;
      throw error;
    }));
  },
};
