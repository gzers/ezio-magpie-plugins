import { tools } from './models/tools.mjs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { launch } from './host.mjs';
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
    throw Error('Quill requires a loopback Magpie gateway');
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
    throw Error('Invalid Quill control port');
  const readProviders = async () => {
    try {
      const { providers } = JSON.parse(await readFile(join(input.directory, 'providers.json'), 'utf8'));
      return new Map(providers.map((provider) => [provider.id, provider]));
    } catch (error) {
      if (error.code === 'ENOENT') return new Map();
      throw error;
    }
  };
  const host = launch({ directory: input.directory, port: controlPort, options, upstream, readProviders });
  void host.started.catch(() => console.error('Quill service initialization failed'));
  return { tool: tools(input.directory, upstream) };
}

let startup;
export default {
  id: 'ezio-magpie-quill',
  server(input, options) {
    return (startup ??= start(input, options).catch((error) => {
      startup = undefined;
      throw error;
    }));
  },
};
