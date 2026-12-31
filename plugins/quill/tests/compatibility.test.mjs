import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { migrate } from '../migration.mjs';
import { openBindings, openState } from '../state.mjs';
import { createGateway } from '../gateway.mjs';
import { digest } from '../history.mjs';
const base = 'https://api-slb.kbsfdxc.net/backend-api/codex';
const options = {
  port: 44445,
  autoStart: true,
  profiles: [{ enabled: true, providers: ['p'], endpoint: 'inherit', address: '' }],
};
test('0.1.2 settings and only confirmed compatible bindings imported once, original retained', async () => {
  // Optionally exercise the published predecessor's own database writer.
  const legacy = process.env.KCS_LEGACY_STATE
    ? await import(process.env.KCS_LEGACY_STATE)
    : { openState, openBindings };
  const tmp = mkdtempSync(join(tmpdir(), 'kcs-old-'));
  try {
    mkdirSync(join(tmp, 'superba'));
    const old = join(tmp, 'superba/threads.sqlite'),
      next = join(tmp, 'kcs.sqlite');
    const state = legacy.openState(old, {}, 3425),
      bindings = legacy.openBindings(old);
    state.write(0, options);
    state.close();
    for (const s of ['first', 'pending']) bindings.reserve(digest(s), { provider: 'p', key: digest('test'), base });
    bindings.confirm(digest('first'));
    bindings.close();
    const bytes = readFileSync(old);
    const registry = join(tmp, 'plugins.json');
    writeFileSync(registry, JSON.stringify({ plugins: [{ spec: 'npm:magpie-superba' }] }));
    expect(() => migrate(tmp, next, {}, 3425)).toThrow('Disable');
    writeFileSync(registry, JSON.stringify({ plugins: [{ spec: 'npm:magpie-superba', off: true }] }));
    migrate(tmp, next, {}, 3425);
    const db = openBindings(next),
      settings = openState(next, {}, 3425);
    expect(db.get(digest('first')).ready).toBe(1);
    expect(db.get(digest('pending'))).toBeNull();
    db.close();
    expect(settings.read().options).toEqual(options);
    settings.write(1, { ...options, port: 44446 });
    migrate(tmp, next, {}, 3425);
    expect(settings.read().options.port).toBe(44446);
    settings.close();
    expect(readFileSync(old)).toEqual(bytes);
  } finally {
    rmSync(tmp, { recursive: true });
  }
});
test('failed or incomplete response releases provisional reservation; disabling native tools preserves ordinary inference', async () => {
  const bindings = openBindings(':memory:');
  const rule = structuredClone(options.profiles[0]);
  let key = 'fixture',
    mode = 'error';
  const gateway = createGateway({
    upstream: 'http://127.0.0.1:3425',
    profiles: [rule],
    bindings,
    readProviders: () => new Map([['p', { responses: base, key }]]),
    send: async (url) => {
      if (new URL(url).origin === new URL(base).origin) return Response.json({ text: 'fixture' });
      if (mode === 'error') return new Response(null, { status: 503 });
      return new Response(`data: {"type":"response.${mode}"}\n\n`, {
        headers: { 'x-magpie-provider': 'p', 'content-type': 'text/event-stream' },
      });
    },
  });
  const send = async (tool = false) => {
    const r = await gateway(
      new Request(
        'http://127.0.0.1:12345/kcs/backend-api/codex/' + (tool ? 'alpha/notes/v2/read_file' : 'responses'),
        {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'session-id': 'thread' },
          body: JSON.stringify({ model: 'p/model', context: { session_id: 'thread' } }),
        },
      ),
    );
    await r.text();
    return r.status;
  };
  try {
    expect(await send()).toBe(503);
    key = 'replacement';
    mode = 'created';
    expect(await send()).toBe(200);
    expect(await send(true)).toBe(409);
    mode = 'completed';
    expect(await send()).toBe(200);
    expect(await send(true)).toBe(200);
    rule.enabled = false;
    expect(await send()).toBe(200);
    expect(await send(true)).toBe(409);
  } finally {
    bindings.close();
  }
});
