import { mkdir, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createRuntime } from './runtime.mjs';
import { openBindings, openState } from './state.mjs';
import { servePage } from './page-service.mjs';
import manifest from './package.json' with { type: 'json' };

function gatewayOrigin() {
  const address = process.env.MAGPIE_ADDR || '127.0.0.1:3425';
  const normalized = address.replace(/^0\.0\.0\.0:/, '127.0.0.1:').replace(/^\[::\]:/, '[::1]:').replace(/^:/, '127.0.0.1:');
  const url = new URL(`http://${normalized}`);
  if (!['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) || url.pathname !== '/' || url.username || url.password || url.search || url.hash) {
    throw Error('Superba requires a loopback Magpie gateway');
  }
  return url;
}


let service;
export default {
  id: 'ezio-magpie-superba',
  async server(input, options) {
    if (service) return {};
    if (!isAbsolute(input?.directory || '')) throw Error('The Magpie profile directory is unavailable');
    const upstream = gatewayOrigin();
    const control = manifest.magpie.page.service;
    const controlPort = options?.[control.option] ?? control.port;
    if (!Number.isInteger(controlPort) || controlPort < 1024 || controlPort > 65535 || controlPort === Number(upstream.port)) throw Error('Invalid Superba control port');
    const folder = join(input.directory, 'superba');
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const path = join(folder, 'threads.sqlite');
    const readProviders = async () => {
      try {
        const { providers } = JSON.parse(await readFile(join(input.directory, 'providers.json'), 'utf8'));
        return new Map(providers.map(provider => [provider.id, provider]));
      } catch (error) {
        if (error.code === 'ENOENT') return new Map();
        throw error;
      }
    };
    const legacy = options?.profiles?.some(profile => profile.enabled) ? { autoStart: true, ...options } : options;
    const state = openState(path, legacy, Number(upstream.port));
    const bindings = openBindings(path);
    const runtime = createRuntime({ upstream, controlPort, state, bindings, readProviders, version: manifest.version });
    try { service = servePage(controlPort, runtime, readProviders); }
    catch (error) { bindings.close(); state.close(); throw error; }
    await runtime.startIfConfigured();
    return {};
  },
};
