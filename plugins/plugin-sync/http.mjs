import { randomBytes, timingSafeEqual, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createLocalService } from './runtime/local-service/lifecycle.mjs';
import { priorOwner, resident } from './runtime/local-service/listener.mjs';
import { publishSignal } from './runtime/local-service/signal.mjs';
import { createService } from './service.mjs';
import { join, isAbsolute } from 'node:path';
import { mkdirSync, writeFileSync, renameSync, unlinkSync, realpathSync } from 'node:fs';
import { pageOwner } from './sync/page-owner.mjs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('./page/', import.meta.url));
const assets = new Set(
  readdirSync(root, { recursive: true })
    .filter((name) => /\.(css|svg|js)$/.test(name))
    .map((name) => name.replaceAll('\\', '/')),
);
function listen(port, getService) {
  const nonce = randomBytes(32).toString('hex'),
    address = `127.0.0.1:${port}`,
    origin = `http://${address}`;
  const headers = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  const html = readFileSync(root + 'settings.html', 'utf8').replace('__SYNC_NONCE__', nonce);
  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    maxRequestBodySize: 1024 * 1024,
    idleTimeout: 120,
    async fetch(req) {
      const source = req.headers.get('Origin'),
        name = new URL(req.url).pathname.slice(1);
      if (req.headers.get('host') !== address || (source && source !== origin && source !== 'null'))
        return new Response(null, { status: 403 });
      const service = getService();
      if (!service && !name.startsWith('api/')) return new Response('Plugin Sync 正在初始化', { status: 503, headers });
      if (!name && req.method === 'GET')
        return new Response(html, {
          headers: {
            ...headers,
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy':
              `default-src 'none'; frame-ancestors 'self' wails://localhost http://wails.localhost; script-src 'self' ${origin}; connect-src 'self' ${origin}; style-src 'self' ${origin} 'unsafe-inline'; img-src 'self' ${origin} data:; object-src 'none'; base-uri 'none'; form-action 'none'`,
          },
        });
      // Sandboxed Magpie pages use an opaque origin. Only public assets and
      // nonce-authenticated API responses may be read across that boundary.
      const cors = { ...headers, 'Access-Control-Allow-Origin': source || origin, Vary: 'Origin' };
      if (assets.has(name) && req.method === 'GET') return new Response(Bun.file(root + name), { headers: cors });
      if (name.startsWith('api/') && req.method === 'OPTIONS')
        return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Control' } });
      if (!name.startsWith('api/') || req.method !== 'POST') return new Response(null, { status: 404 });
      if (!service) return Response.json({ code: 'starting', error: '服务正在启动' }, { status: 503, headers: cors });
      const supplied = Buffer.from(req.headers.get('X-Sync-Control') || '');
      if (!source || supplied.length !== nonce.length || !timingSafeEqual(supplied, Buffer.from(nonce)))
        return Response.json({ code: 'page-expired', error: '页面授权已失效，请重新打开 Plugin Sync。' }, { status: 403, headers: cors });
      try {
        return Response.json(await service.execute(name.slice(4), await req.json()), { headers: cors });
      } catch (e) {
        return Response.json(
          { error: e instanceof SyntaxError ? '配置内容无效' : e.message, uncertain: !!e.uncertain, syncState: e.syncState },
          { status: 400, headers: cors },
        );
      }
    },
  });
}

function registration(profile) {
  try {
    const { plugins } = JSON.parse(readFileSync(join(profile, 'plugins.json'), 'utf8'));
    return plugins.find(({ spec, off, disabled }) => {
      if (off || disabled || typeof spec !== 'string') return false;
      const local = spec.replace(/^file:(\/\/)?/, '');
      if (!isAbsolute(local)) return /^(npm:)?magpie-plugin-sync(@[^/]+)?$/.test(spec) ||
        /^github:gzers\/magpie-plugin-sync(#.*)?$/i.test(spec);
      let dir;
      try { dir = realpathSync(local); } catch { return false; }
      const match = path => process.platform === 'win32' ? path.toLowerCase() === dir.toLowerCase() : path === dir;
      return [import.meta.dir, import.meta.path, join(import.meta.dir, 'index.mjs')].map(resolvePath => realpathSync(resolvePath)).some(match);
    });
  } catch { return null; }
}

export function pageController(port, profile, initialize, options = {}) {
  const directory = profile && join(profile, 'plugin-sync');
  const owner = profile && pageOwner(profile, port, options.parent);
  let service, listener, request, releaseOwner, expires = 0;
  const blocked = () => directory && priorOwner(directory, port);
  const control = createLocalService({
    port, directory, enabled: options.enabled, blocked,
    bind(ctx) {
      listener = listen(port, () => control.status().writer ? service : null);
      ctx.defer(() => listener.stop(true));
      request?.(); request = null;
    },
    identify() {
      if (owner && expires <= Date.now() + 1000) {
        expires = Date.now() + 5300;
        request = owner.request(expires);
      }
      return blocked() || 'occupied';
    },
    async initialize(ctx) {
      service = await initialize(() => control.status().writer && ctx.current() && !blocked());
      ctx.defer(async () => {
        while (service.tryRetire && !service.tryRetire()) await Bun.sleep(50);
        service.close();
        releaseOwner?.(); releaseOwner = null;
        service = null;
      });
    },
    activate(ctx) {
      if (owner) releaseOwner = owner.claim(() => {
        if (service?.tryRetire()) void control.stop();
      }, () => {});
      options.ready?.(ctx);
    },
    dispose() { request?.(); options.dispose?.(); },
  });
  return Object.assign(control, {
    execute(action, input) {
      const status = control.status();
      if (status.writer && service) return service.execute(action, input);
      return { ...status, executed: false, code: status.phase === 'failed' ? 'service_failed' : 'service_waiting' };
    },
  });
}

export function registerPage(profile, port) {
  let controller, failure;
  const waiting = { phase: 'starting', code: 'service_waiting', executed: false, writer: false, port };
  async function begin() {
    const parent = await resident();
    if (!parent) { failure = 'hostRole'; return; }
    const entry = registration(profile);
    if (!entry || (process.platform !== 'win32' && parent !== process.ppid)) { failure = 'disabled'; return; }
    const directory = join(profile, 'plugin-sync');
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const generation = join(directory, 'host-' + parent + '.generation');
    const id = randomUUID(), temp = generation + '.' + id;
    writeFileSync(temp, id, { mode: 0o600 });
    renameSync(temp, generation);
    const ours = () => { try { return readFileSync(generation, 'utf8') === id; } catch { return false; } };
    const enabled = () => {
      const now = registration(profile);
      return (process.platform === 'win32' || parent === process.ppid) && ours() && now?.spec === entry.spec &&
        now.options?.controlPort === entry.options?.controlPort;
    };
    let close, previous;
    controller = pageController(port, profile, eligible => createService(profile, { eligible }), {
      parent, enabled, dispose() { if (ours()) try { unlinkSync(generation); } catch {} },
      ready(ctx) {
        const release = publishSignal(port, new URL('./page/.runtime/', import.meta.url), 1);
        ctx.defer(release);
      },
    });
    controller.subscribe(({ reason }) => {
      const height = ({ previous: 2, occupied: 3, ownerBusy: 4, permission: 5, initFailed: 6 })[reason];
      if (previous === height) return;
      close?.(); close = null; previous = height;
      if (height) close = publishSignal(port, new URL('./page/.runtime/', import.meta.url), height);
    });
    await controller.start();
  }
  const started = begin().catch(e => { failure = e.message === 'hostRole' ? 'unavailable' : 'initFailed'; }).finally(() => {
    if (!controller && failure !== 'disabled' && failure !== 'hostRole') {
      try { publishSignal(port, new URL('./page/.runtime/', import.meta.url), failure === 'unavailable' ? 7 : 6); } catch {}
    }
  });
  return { async execute(name, args) {
    if (controller) return controller.execute(name, args);
    // Registration and tool responses must stay responsive during role checks.
    await Promise.race([started, Bun.sleep(250)]);
    return controller ? controller.execute(name, args) : { ...waiting, phase: 'waiting', reason: failure };
  } };
}
