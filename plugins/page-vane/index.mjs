import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOptionsStore, magpieDirectory, profileDirectory } from './options/store.mjs';
import { activity, archive, summary, supportedWindow, trace, providerCatalog } from './projection.mjs';
import { createConfiguration, flatOptions } from './configuration/data.mjs';
import { hostCalendar } from './configuration/host-calendar.mjs';
import { createToolController } from './configuration/tools.mjs';
import { settingsEndpoint } from './configuration/browser.mjs';
import { createWebDAV } from './configuration/webdav.mjs';
import { backupLimit, validateState } from './configuration/backup.mjs';
import manifest from './package.json' with { type: 'json' };

const port = manifest.magpie.page.service.port;
const page = fileURLToPath(new URL('./page/', import.meta.url));
const assets = new Set(readdirSync(page, { recursive: true })
  .filter(path => /\.(?:js|css|svg|json|md)$/.test(path))
  .map(path => path.split(sep).join('/')));
const origin = `http://127.0.0.1:${port}`;
const snapshotPath = '/v1/magpie/route-events/snapshot';
const recoveryScript = readFileSync(`${page}recover.js`, 'utf8');
const recoveryHash = createHash('sha256').update(recoveryScript).digest('base64');
const contentPolicy = `default-src 'none'; script-src 'self' http://127.0.0.1:${port} 'sha256-${recoveryHash}'; style-src 'self' http://127.0.0.1:${port} 'unsafe-inline'; img-src 'self' http://127.0.0.1:${port} data: https:; connect-src 'self' http://127.0.0.1:${port}; object-src 'none'; base-uri 'none'; form-action 'none'`;
const standalone = import.meta.main;
const configuration = process.env.VANE_CONFIG_FILE || join(magpieDirectory(), 'vane-standalone.json');
function localGatewayPort() {
  const config = join(magpieDirectory(), 'settings.json');
  try {
    const { port: configured } = JSON.parse(readFileSync(config, 'utf8'));
    if (Number.isInteger(configured) && configured >= 1024 && configured <= 65535) return configured;
  } catch {
    // A fresh installation can start with the host's default settings.
  }
  return 3425;
}

function gatewayURL() {
  const address = (process.env.MAGPIE_ADDR || `127.0.0.1:${localGatewayPort()}`).replace(/^0\.0\.0\.0:/, '127.0.0.1:').replace(/^\[::\]:/, '[::1]:');
  const url = new URL(address.startsWith(':') ? `http://127.0.0.1${address}` : `http://${address}`);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw Error('Vane requires a local Magpie gateway');
  }
  return url;
}

function parseEvent(block) {
  const lines = block.split('\n');
  return { kind: lines.find(l => l.startsWith('event: '))?.slice(7), data: lines.find(l => l.startsWith('data: '))?.slice(6) };
}

function projectEvents(response) {
  const decoder = new TextDecoder(), encoder = new TextEncoder();
  let buffer = '';
  return response.body.pipeThrough(new TransformStream({ transform(chunk, output) {
    buffer += decoder.decode(chunk, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const { kind, data } = parseEvent(buffer.slice(0, end));
      buffer = buffer.slice(end + 2);
      if (kind === 'route') {
        const event = JSON.parse(data);
        output.enqueue(encoder.encode(`event: route\ndata: ${JSON.stringify(activity(event.route))}\n\n`));
      } else if (kind === 'reset' || kind === 'heartbeat') {
        output.enqueue(encoder.encode(`event: ${kind}\ndata: {}\n\n`));
      }
    }
    if (buffer.length > 65536) throw Error('route event exceeds limit');
  } }));
}

let service, takeover;
const serviceKeyId = (base, version) => createHash('sha256').update(`${manifest.name}:${version}:${base.origin}`).digest('hex');
function instanceFor(base, input) {
  return { key: createHash('sha256').update(JSON.stringify([manifest.name, manifest.version, base.origin, profileDirectory(input)])).digest('hex'),
    legacy: serviceKeyId(base, manifest.version) };
}

function runtime(base, options, input) {
  const directory = standalone && process.env.VANE_CONFIG_FILE ? join(configuration, '..') : profileDirectory(input);
  const legacy = createOptionsStore({ standalone, configuration, input, initial: options,
    packageDirectory: fileURLToPath(new URL('.', import.meta.url)), packageName: manifest.name });
  const storage = createConfiguration(directory, { fallback: legacy.read, source: legacy.migrationSource, clear: legacy.clearLegacy });
  return { storage, legacy, tools: createToolController({ storage, directory: profileDirectory(input), gateway: base }) };
}

function start(base, { storage, legacy, tools }, input) {
  const pendingArchives = new Map();
  const readCalendar = hostCalendar(profileDirectory(input));
  const instance = instanceFor(base, input);
  const nonce = legacy.serviceKey(instance.legacy);
  // These releases share the config API. Permit their existing settings page
  // to finish saving as the live board reloads with this release's key.
  const previousSettingsKeys = ['0.4.1', '0.4.2', '0.4.3', '0.4.4', '0.4.5', '0.4.6', '0.4.7', '0.4.8']
    .map(version => legacy.serviceKey(serviceKeyId(base, version), { existing: true })).filter(Boolean);
  storage.read();
  const board = Bun.file(`${page}board.html`).text();
  const html = async scope => (await board).replace('<!--VANE_API-->',
    `<meta name="vane-api" content="${nonce}"><meta name="vane-options" content="${encodeURIComponent(JSON.stringify(flatOptions(storage.read(), scope)))}"><meta name="vane-service" content="${origin}"><meta name="vane-version" content="${manifest.version}"><meta name="vane-options-writable" content="true"><script>${recoveryScript}</script>`);
  let lastOpen = 0;
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
  const localFetch = (path, signal) => fetch(new URL(path, base), { redirect: 'error', signal });
  async function json(path, signal) {
    const result = await localFetch(path, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
    if (!result.ok) throw Error('gateway read failed');
    return result.json();
  }
  const ledger = (window, limit, offset, signal) => json(`/v1/magpie/usage/requests?${new URLSearchParams({ period: window, via: 'through', computer: 'this', limit, offset })}`, signal);

  async function readArchive(window, signal) {
    const pageSize = 500;
    // Offset pagination is newest-first. Recheck the window before returning
    // an aggregate so newly arrived rows cannot silently shift its pages.
    for (let attempt = 0; attempt < 3; attempt++) {
      const first = await ledger(window, pageSize, 0, signal);
      const result = archive(Math.ceil(first.total / pageSize));
      const add = p => p.rows?.forEach(result.add);
      add(first);
      let complete = true;
      for (let offset = pageSize; offset < first.total; offset += pageSize) {
        const next = await ledger(window, pageSize, offset, signal);
        if (next.total !== first.total) { complete = false; break; }
        add(next);
      }
      if (!complete) continue;
      const last = first.total > pageSize ? await ledger(window, 1, 0, signal) : first;
      if (first.total !== last.total || first.rows?.[0]?.t !== last.rows?.[0]?.t) continue;
      return result.finish(last);
    }
    throw Error('ledger changed during pagination');
  }

  async function archiveWindow(window, signal) {
    signal.throwIfAborted();
    // A restored ledger can change a past day. Share only a read still in progress.
    const key = `${window}:${new Date().toDateString()}`;
    let read = pendingArchives.get(key);
    if (!read) {
      const controller = new AbortController();
      read = { controller, readers: 0, result: readArchive(window, controller.signal) };
      pendingArchives.set(key, read);
    }
    read.readers++;
    function release() {
      signal.removeEventListener('abort', release);
      if (--read.readers === 0) {
        pendingArchives.delete(key);
        read.controller.abort();
      }
    }
    signal.addEventListener('abort', release, { once: true });
    try { return await read.result; }
    finally { if (!signal.aborted) release(); }
  }

  let webdav;
  const listener = Bun.serve({ hostname: '127.0.0.1', port, maxRequestBodySize: backupLimit, async fetch(req, server) {
    const url = new URL(req.url), key = url.pathname.slice(1), reqOrigin = req.headers.get('Origin');
    if (req.headers.get('Host') !== `127.0.0.1:${port}` || (reqOrigin && reqOrigin !== 'null' && reqOrigin !== origin)) {
      return new Response(null, { status: 403 });
    }
    if (!key) return new Response(await html(url.searchParams.get('presentation') === 'embedded' ? 'embedded' : 'standalone'), { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': contentPolicy, 'X-Vane-Instance': instance.key } });
    if (req.method === 'GET' && assets.has(key)) return new Response(Bun.file(`${page}${key}`), { headers });
    if (key === 'ready' && req.method === 'GET') return Response.json({ version: manifest.version }, { headers: { ...headers, 'Access-Control-Allow-Origin': reqOrigin || origin, 'X-Vane-Instance': instance.key, Vary: 'Origin' } });
    if (!key.startsWith('api/')) return new Response(null, { status: 404 });
    const cors = { ...headers, 'Access-Control-Allow-Origin': reqOrigin || origin, Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors,
      'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'X-Vane-Key, Content-Type' } });
    if (key === 'api/icon-image') return settingsEndpoint({ key, req, url, headers: cors, storage, tools, nonce });
    const pageKey = req.headers.get('X-Vane-Key');
    if (!pageKey) return new Response(null, { status: 403, headers: cors });
    if (pageKey !== nonce && !(key === 'api/config' && previousSettingsKeys.includes(pageKey))) return new Response(null, { status: 401, headers: cors });
    if (key === 'api/open-browser' && req.method === 'POST' && reqOrigin === 'null') {
      if (standalone || !flatOptions(storage.read(), 'embedded').showStandaloneShortcut || process.platform !== 'darwin') return new Response(null, { status: 403, headers: cors });
      if (Date.now() - lastOpen < 1000) return new Response(null, { status: 429, headers: cors });
      lastOpen = Date.now();
      const opener = Bun.spawn(['/usr/bin/open', origin + '/'], { stdout: 'ignore', stderr: 'ignore' });
      return new Response(null, { status: (await opener.exited) === 0 ? 204 : 503, headers: cors });
    }
    if (key === 'api/webdav') {
      try {
        server.timeout(req, 0);
        const sync = await webdav;
        if (req.method === 'GET') return Response.json(sync.status(), { headers: cors });
        if (req.method !== 'POST') return new Response(null, { status: 405, headers: cors });
        const text = await req.text();
        if (text.length > 16384) return new Response(null, { status: 413, headers: cors });
        const { action, ...input } = JSON.parse(text);
        const result = await sync.action(action, input);
        return Response.json({ ...result, status: sync.status() }, { headers: cors });
      } catch (error) {
        return Response.json({ error: error.status ? error.message : '无法读取同步配置。' }, { status: error.status || 500, headers: cors });
      }
    }
    if (['api/config','api/backup','api/restore','api/icon-change','api/icon-colors','api/appearance-export'].includes(key)) {
      try { return await settingsEndpoint({ key, req, url, headers: cors, storage, tools, nonce }); }
      catch (error) { return Response.json({ error: error.message }, { status: error.status || 400, headers: cors }); }
    }
    if (req.method !== 'GET') return new Response(null, { status: 405, headers: cors });
    if (key === 'api/options') return Response.json(flatOptions(storage.read(), url.searchParams.get('scope') === 'embedded' ? 'embedded' : 'standalone'), { headers: cors });
    const reply = value => Response.json(value, { headers: cors });
    const { signal } = req;
    try {
      if (key === 'api/providers') {
        const [configuration, accounts] = await Promise.allSettled([
          readFile(join(profileDirectory(input), 'providers.json'), 'utf8').then(value => JSON.parse(value.replace(/^\uFEFF/, '')))
            .catch(error => { if (error.code === 'ENOENT') return { providers: [] }; throw error; }),
          json('/v1/magpie/accounts', AbortSignal.any([signal, AbortSignal.timeout(3500)])),
        ]);
        return reply(providerCatalog(configuration.value, accounts.value));
      }
      if (key === 'api/snapshot') {
        const s = await json(snapshotPath, signal);
        return reply({ cursor: s.cursor, routes: s.routes.map(activity) });
      }
      if (key === 'api/events') {
        const cursor = url.searchParams.get('after');
        if (!/^[a-z0-9]+:[0-9]+$/i.test(cursor || '')) return new Response(null, { status: 400, headers: cors });
        server.timeout(req, 0);
        const upstream = await localFetch(`/v1/magpie/route-events?after=${encodeURIComponent(cursor)}`, signal);
        if (!upstream.ok) return new Response(null, { status: upstream.status === 409 ? 409 : 502, headers: cors });
        return new Response(projectEvents(upstream), { headers: { ...cors, 'Content-Type': 'text/event-stream' } });
      }
      if (key === 'api/trace') {
        const after = url.searchParams.get('after');
        if (after !== null && !/^[0-9]{1,16}$/.test(after)) return new Response(null, { status: 400, headers: cors });
        const response = await localFetch(`/v1/magpie/trace?after=${after || '0'}`, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
        if (!response.ok) return new Response(null, { status: [401, 403].includes(response.status) ? 403 : 503, headers: cors });
        const data = await response.json();
        return reply({ routes: data.routes.map(trace), ids: (data.ids || data.routes.map(r => r.id)).map(n => n.toString(36)), seq: data.seq || 0, pid: data.pid });
      }
      const window = url.searchParams.get('window');
      if (!supportedWindow.test(window || '')) return new Response(null, { status: 400, headers: cors });
      if (key === 'api/summary') {
        const [first, calendar] = await Promise.all([ledger(window, 1, 0, signal), readCalendar()]);
        // Magpie counts an executor's vendor advisor as another billed call.
        // Its whole-period purpose list tells us when the full scan must group them.
        const requestCountPending = first.total > 1 && (!Array.isArray(first.purposes) || first.purposes.includes('kind:advisor'));
        const hasMetering = [first.input, first.output, first.cache_read, first.cache_write].some(value => value > 0);
        return reply({ ...summary(first), ...calendar, hasMetering, requestCountPending });
      }
      if (key === 'api/archive') {
        const [full, calendar] = await Promise.all([archiveWindow(window, signal), readCalendar()]);
        return reply({ ...full, summary: { ...full.summary, ...calendar } });
      }
      return new Response(null, { status: 404, headers: cors });
    } catch {
      return new Response(null, { status: 503, headers: cors });
    }
  } });
  const maintenance = setTimeout(() => {
    storage.cleanupMigration(validateState).catch(error => console.warn(`Vane: ${error.message}`));
  }, 1500);
  maintenance.unref();
  webdav = createWebDAV(storage);
  void webdav.catch(() => {});
  return listener;
}

async function acquireService(base, profile, input) {
  const instance = instanceFor(base, input);
  const deadline = Date.now() + 8000;
  for (;;) {
    try { return start(base, profile, input); }
    catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      const response = await fetch(new URL('ready', origin), { redirect: 'error', signal: AbortSignal.timeout(400) }).catch(() => null);
      // Confirm that another host loaded this exact release and profile. Old
      // releases and unrelated listeners only get time to release the port.
      const identity = response?.headers.get('X-Vane-Instance');
      await response?.body?.cancel().catch(() => {});
      if (identity === instance.key) return null;
      if (Date.now() >= deadline) throw Object.assign(Error(`Vane 服务端口 ${port} 仍被占用。请关闭占用该端口的旧实例后重试。`), { code: error.code });
      await Bun.sleep(180);
    }
  }
}

let starting;
export default {
  id: 'ezio-magpie-page-vane',
  async server(input, options) {
    const base = gatewayURL();
    const profile = runtime(base, options, input);
    if (!service && !takeover) {
      starting ??= acquireService(base, profile, input);
      try {
        const listener = await starting;
        if (listener) service = listener;
        else if (!takeover) {
          takeover = setInterval(() => {
            try {
              service = start(base, profile, input);
              clearInterval(takeover);
              takeover = null;
            } catch (error) {
              if (error.code !== 'EADDRINUSE') {
                clearInterval(takeover);
                takeover = null;
                console.error('Vane: could not resume the page service');
              }
            }
          }, 1000);
          takeover.unref();
        }
      } finally { starting = null; }
    }
    return { tool: profile.tools };
  },
};

if (import.meta.main) {
  const base = gatewayURL();
  service = start(base, runtime(base));
  console.log(`Vane · http://127.0.0.1:${service.port}/`);
}
