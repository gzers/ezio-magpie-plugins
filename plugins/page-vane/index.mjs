import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rename, mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { normalizeOptions, validateOptions } from './options/index.mjs';
import { activity, archive, summary, supportedWindow, trace } from './projection.mjs';
import manifest from './package.json' with { type: 'json' };

const port = manifest.magpie.page.service.port;
const page = fileURLToPath(new URL('./page/', import.meta.url));
const assets = new Set(readdirSync(page, { recursive: true }).filter(path => /\.(?:js|css|svg)$/.test(path)));
const origin = `http://127.0.0.1:${port}`;
const snapshotPath = '/v1/magpie/route-events/snapshot';
const recoveryScript = readFileSync(`${page}recover.js`, 'utf8');
const recoveryHash = createHash('sha256').update(recoveryScript).digest('base64');
const contentPolicy = `default-src 'none'; script-src 'self' http://127.0.0.1:${port} 'sha256-${recoveryHash}'; style-src 'self' http://127.0.0.1:${port} 'unsafe-inline'; img-src 'self' http://127.0.0.1:${port} data: https:; connect-src 'self' http://127.0.0.1:${port}; object-src 'none'; base-uri 'none'; form-action 'none'`;
const standalone = import.meta.main;
const configuration = process.env.VANE_CONFIG_FILE || join(homedir(), '.config', 'magpie', 'vane-standalone.json');
function standaloneOptions() {
  try { return JSON.parse(readFileSync(configuration, 'utf8')); }
  catch { return {}; }
}

function localGatewayPort() {
  const xdg = process.env.XDG_CONFIG_HOME || '';
  const config = join(isAbsolute(xdg) ? xdg : join(homedir(), '.config'), 'magpie', 'settings.json');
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
function instanceFor(base) {
  return createHash('sha256').update(`${manifest.name}:${manifest.version}:${base.origin}`).digest('hex');
}

function start(base = gatewayURL(), options) {
  const nonce = crypto.randomUUID(), closedWindows = new Map();
  const instance = instanceFor(base);
  let currentOptions = normalizeOptions(standalone ? standaloneOptions() : options);
  const board = Bun.file(`${page}board.html`).text();
  const html = async () => (await board).replace('<!--VANE_API-->',
    `<meta name="vane-api" content="${nonce}"><meta name="vane-options" content="${encodeURIComponent(JSON.stringify(currentOptions)).replaceAll("'", '%27')}"><meta name="vane-service" content="${origin}"><meta name="vane-standalone" content="${standalone}"><script>${recoveryScript}</script>`);
  let saving = false, lastOpen = 0;
  async function saveStandalone(req) {
    if (!standalone || req.headers.get('Origin') !== origin) return new Response(null, { status: 403 });
    if (saving) return new Response(null, { status: 409 });
    saving = true;
    const temporary = `${configuration}.${crypto.randomUUID()}.tmp`;
    try {
      const settings = validateOptions(await req.json());
      await mkdir(dirname(configuration), { recursive: true });
      await writeFile(temporary, JSON.stringify(settings), { mode: 0o600 });
      await rename(temporary, configuration);
      currentOptions = settings;
      return Response.json(settings);
    } catch { return new Response(null, { status: 400 }); }
    finally { saving = false; await rm(temporary, { force: true }).catch(() => {}); }
  }
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
  const localFetch = (path, signal) => fetch(new URL(path, base), { redirect: 'error', signal });
  async function json(path, signal) {
    const result = await localFetch(path, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
    if (!result.ok) throw Error('gateway read failed');
    return result.json();
  }
  const ledger = (window, limit, offset, signal) => json(`/v1/magpie/usage/requests?${new URLSearchParams({ period: window, via: 'through', computer: 'this', limit, offset })}`, signal);

  async function archiveWindow(window, signal) {
    const cacheKey = `${window}:${new Date().toDateString()}`;
    const historical = window === 'yesterday' || (window.includes('..') && window.slice(-10) < new Intl.DateTimeFormat('sv-SE').format(new Date()));
    if (historical && closedWindows.has(cacheKey)) return closedWindows.get(cacheKey);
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
      const value = { ...result.finish(), summary: summary(last) };
      if (historical) {
        closedWindows.set(cacheKey, value);
        if (closedWindows.size > 12) closedWindows.delete(closedWindows.keys().next().value);
      }
      return value;
    }
    throw Error('ledger changed during pagination');
  }

  return Bun.serve({ hostname: '127.0.0.1', port, maxRequestBodySize: 65536, async fetch(req, server) {
    const url = new URL(req.url), key = url.pathname.slice(1), reqOrigin = req.headers.get('Origin');
    if (req.headers.get('Host') !== `127.0.0.1:${port}` || (reqOrigin && reqOrigin !== 'null' && reqOrigin !== origin)) {
      return new Response(null, { status: 403 });
    }
    if (!key) return new Response(await html(), { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': contentPolicy, 'X-Vane-Instance': instance } });
    if (req.method === 'GET' && assets.has(key)) return new Response(Bun.file(`${page}${key}`), { headers });
    if (!key.startsWith('api/')) return new Response(null, { status: 404 });
    const cors = { ...headers, 'Access-Control-Allow-Origin': reqOrigin || origin, Vary: 'Origin' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...cors,
      'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'X-Vane-Key, Content-Type' } });
    const pageKey = req.headers.get('X-Vane-Key');
    if (!pageKey) return new Response(null, { status: 403, headers: cors });
    if (pageKey !== nonce) return new Response(null, { status: 401, headers: cors });
    if (key === 'api/open-browser' && req.method === 'POST' && reqOrigin === 'null') {
      if (standalone || !currentOptions.showStandaloneShortcut || process.platform !== 'darwin') return new Response(null, { status: 403, headers: cors });
      if (Date.now() - lastOpen < 1000) return new Response(null, { status: 429, headers: cors });
      lastOpen = Date.now();
      const opener = Bun.spawn(['/usr/bin/open', origin + '/'], { stdout: 'ignore', stderr: 'ignore' });
      return new Response(null, { status: (await opener.exited) === 0 ? 204 : 503, headers: cors });
    }
    if (key === 'api/options' && req.method === 'POST') return saveStandalone(req);
    if (req.method !== 'GET') return new Response(null, { status: 405, headers: cors });
    if (key === 'api/options') return Response.json(currentOptions, { headers: cors });
    const reply = value => Response.json(value, { headers: cors });
    const { signal } = req;
    try {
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
        const data = await json(`/v1/magpie/trace?after=${after || '0'}`, signal);
        return reply({ routes: data.routes.map(trace), ids: (data.ids || data.routes.map(r => r.id)).map(n => n.toString(36)), seq: data.seq || 0, pid: data.pid });
      }
      const window = url.searchParams.get('window');
      if (!supportedWindow.test(window || '')) return new Response(null, { status: 400, headers: cors });
      if (key === 'api/summary') return reply(summary(await ledger(window, 1, 0, signal)));
      if (key === 'api/archive') return reply(await archiveWindow(window, signal));
      return new Response(null, { status: 404, headers: cors });
    } catch {
      return new Response(null, { status: 503, headers: cors });
    }
  } });
}

export default {
  id: 'ezio-magpie-page-vane',
  async server(_input, options) {
    if (service || takeover) return {};
    const base = gatewayURL();
    try {
      service = start(base, options);
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      const response = await fetch(origin, { redirect: 'error', signal: AbortSignal.timeout(1500) });
      await response.body?.cancel();
      if (response.headers.get('X-Vane-Instance') !== instanceFor(base)) throw error;
      // The app and its CLI can load the same plugin at once. If the CLI
      // was first, the longer-lived desktop host takes over when it exits.
      takeover = setInterval(() => {
        try {
          service = start(base, options);
          clearInterval(takeover);
          takeover = null;
        } catch (again) {
          if (again.code !== 'EADDRINUSE') {
            clearInterval(takeover);
            takeover = null;
            console.error('Vane: could not resume the page service');
          }
        }
      }, 1000);
      takeover.unref();
    }
    return {};
  },
};

if (import.meta.main) {
  service = start();
  console.log(`Vane · http://127.0.0.1:${service.port}/`);
}
