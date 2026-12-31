import { knownErrors } from './models/tools.mjs';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const page = fileURLToPath(new URL('./page/', import.meta.url));
const assets = new Set(
  readdirSync(page, { recursive: true })
    .map((path) => path.split(sep).join('/'))
    .filter((path) => /\.(?:css|js|svg)$/.test(path)),
);
const errors = new Set([
  'configuration_changed',
  'invalid_port',
  'port_in_use',
  'listen_failed',
  'invalid_autostart',
  'invalid_command',
  'invalid_provider',
  'invalid_backend',
  'invalid_check',
  'invalid_settings',
]);

export function servePage(port, getService) {
  const origin = `http://127.0.0.1:${port}`;
  const nonce = randomUUID();
  // Self is Magpie's origin when its authenticated web proxy serves this page.
  const policy = `default-src 'none'; frame-ancestors 'self' wails://localhost http://wails.localhost; script-src 'self' ${origin}; style-src 'self' ${origin} 'unsafe-inline'; img-src 'self' ${origin} data: blob:; connect-src 'self' ${origin}; object-src 'none'; base-uri 'none'; form-action 'none'`;
  const headers = {
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  };
  const html = Bun.file(`${page}settings.html`);
  const listener = Bun.serve({
    hostname: '127.0.0.1',
    port,
    idleTimeout: 200,
    maxRequestBodySize: 8 * 1024 * 1024,
    async fetch(req) {
      const url = new URL(req.url);
      const source = req.headers.get('origin');
      if (req.headers.get('host') !== `127.0.0.1:${port}` || (source && source !== origin && source !== 'null'))
        return new Response(null, { status: 403, headers });
      const service = getService();
      if (!service) return new Response(null, { status: 503, headers });
      const { runtime, readProviders, services } = service;
      const path = url.pathname.slice(1);
      if (!path && req.method === 'GET')
        return new Response(
          (await html.text()).replace('<!--KCS_CONTROL-->', `<meta name="kcs-control" content="${nonce}">`),
          {
            headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy },
          },
        );
      if (assets.has(path) && req.method === 'GET') return new Response(Bun.file(`${page}${path}`), { headers });
      if (!path.startsWith('api/')) return new Response(null, { status: 404, headers });
      const cors = { ...headers, 'Access-Control-Allow-Origin': source || origin, Vary: 'Origin' };
      if (req.method === 'OPTIONS')
        return new Response(null, {
          status: 204,
          headers: {
            ...cors,
            'Access-Control-Allow-Methods': 'GET, POST',
            'Access-Control-Allow-Headers': 'X-KCS-Control, Content-Type',
          },
        });
      const token = Buffer.from(req.headers.get('x-kcs-control') || '');
      if (token.length !== nonce.length || !timingSafeEqual(token, Buffer.from(nonce)))
        return new Response(null, { status: 403, headers: cors });
      const json = (data, status = 200) => Response.json(data, { status, headers: cors });
      if (path === 'api/models' && req.method === 'POST' && source) {
        try {
          const payload = await req.json();
          if (payload.action === 'speeds') return json(await service.speeds(payload.vendor, payload.id));
          return json(service.models(payload));
        } catch (error) {
          return json({ error: knownErrors.has(error.message) ? error.message : 'invalid_model' }, 400);
        }
      }
      if (path === 'api/overview' && req.method === 'GET') {
        try {
          return json(await services.snapshot());
        } catch {
          return json({ error: 'providers_unavailable' }, 503);
        }
      }
      if (path === 'api/update' && req.method === 'POST' && source) {
        try {
          return json(await services.apply(await req.json()));
        } catch (error) {
          return json({ error: errors.has(error.message) ? error.message : 'invalid_configuration' }, 400);
        }
      }
      if (path === 'api/status' && req.method === 'GET') return json(runtime.status());
      if (path === 'api/health' && req.method === 'GET') return json(await runtime.check());
      if (path === 'api/logs' && req.method === 'GET') return json(runtime.logs());
      if (path === 'api/providers' && req.method === 'GET') {
        try {
          return json(
            [...(await readProviders())].map(([id, provider]) => ({
              id,
              name: typeof provider.name === 'string' ? provider.name : id,
            })),
          );
        } catch {
          return json({ error: 'providers_unavailable' }, 503);
        }
      }
      if (path === 'api/command' && req.method === 'POST') {
        if (!source) return json({ error: 'invalid_origin' }, 403);
        try {
          const command = await req.json();
          if (command?.options && Object.keys(command.options).some((key) => !['autoStart', 'port'].includes(key)))
            throw Error('invalid_command');
          return json(await runtime.command(command));
        } catch (error) {
          const code = errors.has(error.message) ? error.message : 'invalid_configuration';
          return json(
            { error: code, status: runtime.status() },
            code === 'configuration_changed' || code === 'port_in_use' ? 409 : 400,
          );
        }
      }
      return json({ error: 'not_found' }, 404);
    },
  });
  return listener;
}
