import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'bun:test';
import { createRuntime } from '../runtime.mjs';
import { openState, openBindings } from '../state.mjs';

const socket = () => Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('fixture') });
const upstream = new URL('http://127.0.0.1:3425');
const provider = {
  name: 'Krill',
  key: 'synthetic-test-pat',
  responses: 'https://api-slb.kbsfdxc.net/backend-api/codex',
};

test('readback, port rollback, session reuse, streaming logs and host restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'kcs-runtime-'));
  const old = socket(),
    occupied = socket();
  const port = old.port,
    nextPort = occupied.port;
  old.stop(true);
  const path = join(directory, 'state.sqlite');
  const options = { port, profiles: [{ providers: ['krill'], enabled: true, endpoint: 'inherit' }] };
  const state = openState(path, options, 3425),
    bindings = openBindings(path);
  let mode = 'complete';
  const runtime = createRuntime({
    upstream,
    state,
    bindings,
    readProviders: () => new Map([['krill', provider]]),
    version: '0.1.1',
    async send(url) {
      assert.equal(new URL(url).pathname, '/backend-api/codex/responses');
      const event =
        mode === 'complete'
          ? 'event: response.completed\ndata: {"type":"response.completed"}\n\n'
          : 'event: response.output_text.delta\ndata: {"metadata":{"type":"response.completed"},"delta":"synthetic only"}\n\n';
      return new Response(event, {
        headers: { 'content-type': 'text/event-stream', 'x-magpie-provider': 'krill' },
      });
    },
  });
  function request(n, prefix, session) {
    return fetch(`http://127.0.0.1:${n}${prefix}/responses`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${provider.key}`,
        'content-type': 'application/json',
        'session-id': session,
      },
      body: JSON.stringify({ model: 'krill/astra', input: 'synthetic only' }),
    });
  }
  try {
    await runtime.startIfConfigured();
    assert.equal(runtime.status().running, false);
    assert.equal((await runtime.check()).health, 'stopped');
    await runtime.command({ action: 'start' });
    assert.equal((await runtime.check()).health, 'healthy');
    await (await request(port, '/superba/backend-api/codex', 'fixture')).text();
    assert.equal(runtime.logs().at(-1).result, '响应完成');
    assert.ok(runtime.status().receivedAt);
    await assert.rejects(
      runtime.command({ action: 'save', revision: 0, options: { port: nextPort } }),
      /port_in_use/,
    );
    assert.equal(runtime.status().options.port, port);
    assert.ok((await fetch(`http://127.0.0.1:${port}/healthz`)).ok);
    occupied.stop(true);
    await runtime.command({ action: 'save', revision: 0, options: { port: nextPort, autoStart: true } });
    await assert.rejects(
      runtime.command({ action: 'save', revision: 0, options: { autoStart: false } }),
      /configuration_changed/,
    );
    mode = 'incomplete';
    await (await request(nextPort, '/backend-api/codex', 'fixture')).text();
    assert.equal(runtime.logs().at(-1).result, '响应中断');
    await runtime.command({ action: 'stop' });
    assert.equal(runtime.status().running, false);
    assert.ok(runtime.logs().some((row) => row.operation === '普通推理'));
    assert.ok(!JSON.stringify(runtime.logs()).includes('synthetic'));
    const reloaded = openState(path, {}, 3425);
    const second = createRuntime({
      upstream,
      state: reloaded,
      bindings,
      readProviders: () => new Map(),
      version: '0.1.1',
    });
    try {
      await second.startIfConfigured();
      assert.equal(second.status().running, true);
      assert.equal(second.status().options.port, nextPort);
    } finally {
      await second.command({ action: 'stop' });
      reloaded.close();
    }
  } finally {
    await runtime.command({ action: 'stop' });
    occupied.stop(true);
    bindings.close();
    state.close();
    await rm(directory, { recursive: true, force: true });
  }
});
