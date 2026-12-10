import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('./page/', import.meta.url));
const assets = new Set(
  readdirSync(root, { recursive: true })
    .filter((name) => /\.(css|svg|js)$/.test(name))
    .map((name) => name.replaceAll('\\', '/')),
);
export function serve(port, service) {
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
      const supplied = Buffer.from(req.headers.get('X-Sync-Control') || '');
      if (!source || supplied.length !== nonce.length || !timingSafeEqual(supplied, Buffer.from(nonce)))
        return new Response(null, { status: 403 });
      try {
        return Response.json(await service.execute(name.slice(4), await req.json()), { headers: cors });
      } catch (e) {
        return Response.json(
          { error: e instanceof SyntaxError ? '配置内容无效' : e.message },
          { status: 400, headers: cors },
        );
      }
    },
  });
}
