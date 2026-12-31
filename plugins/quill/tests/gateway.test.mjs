import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'bun:test';
import { zstdCompressSync } from 'node:zlib';
import { createGateway } from '../gateway.mjs';
import { profilesOf } from '../rules.mjs';

const origin = 'http://127.0.0.1:3425';
const base = 'https://api-slb.kbsfdxc.net/backend-api/codex';
const tokenA = 'fixture-pat-a';
const tokenB = 'fixture-pat-b';
const file = 'synthetic.md';
const notesPath = '/alpha/notes/v2';
const pin = (id, key) => `${id}/${createHash('sha256').update(key).digest('hex').slice(0, 10)}`;
const responseContext = (session) => ({ 'session-id': session });
const toolBody = (session) => ({ context: { session_id: session }, file });

function fixture() {
  const providers = new Map([
    ['krill-a', { key: tokenA, responses: base }],
    ['krill-b', { key: tokenB, responses: base }],
    ['krill-many', { key: tokenA, keys: [{ key: tokenB }], responses: base }],
  ]);
  const profiles = profilesOf({
    profiles: [{ providers: [...providers.keys()], enabled: true, endpoint: 'inherit' }],
  });
  const state = new Map();
  const bindings = {
    get: (thread) => state.get(thread),
    reserve(thread, value) {
      if (!state.has(thread)) state.set(thread, value);
      return state.get(thread);
    },
    release: (thread) => state.delete(thread),
    confirm: (thread) => {
      state.get(thread).ready = 1;
    },
  };
  const calls = [];
  const notes = new Map();
  const handle = createGateway({
    upstream: origin,
    profiles,
    readProviders: () => providers,
    bindings,
    async send(url, request) {
      const { pathname, origin: host } = new URL(url);
      const { headers } = request;
      calls.push({ pathname, host, headers });
      if (host === origin) {
        assert.equal(headers.get('authorization'), null);
        const provider = headers.get('x-magpie-account')?.split('/')[0] || 'ordinary';
        return Response.json({ status: 'completed', output: [] }, { headers: { 'x-magpie-provider': provider } });
      }
      assert.equal(host, new URL(base).origin);
      const body = JSON.parse(Buffer.from(request.body));
      const note = `${headers.get('authorization')} ${body.file}`;
      if (pathname.endsWith('/write_file')) {
        assert.equal(headers.get('x-openai-encrypted-tool-arguments'), 'true');
        notes.set(note, body.text);
        return Response.json({ ok: true });
      }
      if (pathname.endsWith('/read_file')) return Response.json({ text: notes.get(note) });
      return Response.json({ windows: [] });
    },
  });
  return {
    providers,
    calls,
    request(path, body, headers = {}) {
      const payload = JSON.stringify(body);
      return handle(
        new Request(`http://127.0.0.1:43692/backend-api/codex${path}`, {
          method: 'POST',
          headers: { authorization: `Bearer ${tokenA}`, ...headers },
          body: headers['content-encoding'] === 'zstd' ? zstdCompressSync(payload) : payload,
        }),
      ).then(async (response) => {
        await response.clone().text();
        return response;
      });
    },
  };
}

test('Codex session metadata pins inference and keeps native tools on their own account', async () => {
  const { request, calls } = fixture();
  for (const [session, id, key, text] of [
    ['left', 'krill-a', tokenA, 'one'],
    ['right', 'krill-b', tokenB, 'two'],
  ]) {
    const inference = await request(
      '/responses',
      { model: `${id}/gpt-6-astra` },
      {
        authorization: `Bearer ${key}`,
        ...responseContext('cache-affinity'),
        'x-codex-turn-metadata': JSON.stringify({ session_id: session }),
        'content-encoding': 'zstd',
      },
    );
    assert.equal(inference.status, 200);
    assert.equal(calls.at(-1).headers.get('x-magpie-account'), pin(id, key));
    await request(
      `${notesPath}/write_file`,
      { ...toolBody(session), text },
      { authorization: `Bearer ${key}`, 'x-openai-encrypted-tool-arguments': 'true' },
    );
    assert.equal(calls.at(-1).headers.get('authorization'), `Bearer ${key}`);
    const history = await request('/alpha/history/v2/list_windows', toolBody(session), {
      authorization: `Bearer ${key}`,
    });
    assert.equal(history.status, 200);
  }
  for (const [session, text] of [
    ['left', 'one'],
    ['right', 'two'],
  ]) {
    const note = await request(`${notesPath}/read_file`, toolBody(session), {
      authorization: `Bearer ${session === 'left' ? tokenA : tokenB}`,
    });
    assert.deepEqual(await note.json(), { text });
  }
});

test('ambiguous keys, cross-provider switches, stale keys and unbound tools fail locally', async () => {
  const { request, providers, calls } = fixture();
  const note = (session) => request(`${notesPath}/read_file`, toolBody(session));
  const turn = (session, id, headers = {}) =>
    request('/responses', { model: `${id}/m` }, { ...responseContext(session), ...headers });
  assert.equal((await note('unbound')).status, 409);
  assert.equal((await turn('many', 'krill-many')).status, 409);
  assert.equal(calls.length, 0);
  assert.equal((await turn('many', 'krill-many', { 'x-magpie-account': pin('krill-many', tokenB) })).status, 409);
  assert.equal(
    (
      await turn('many', 'krill-many', {
        authorization: `Bearer ${tokenB}`,
        'x-magpie-account': pin('krill-many', tokenB),
      })
    ).status,
    200,
  );
  assert.equal((await turn('many', 'krill-a', { authorization: `Bearer ${tokenB}` })).status, 409);
  providers.get('krill-many').keys[0].off = true;
  assert.equal((await note('many')).status, 409);
  assert.equal((await turn('ordinary', 'ordinary')).status, 200);
  assert.equal((await note('ordinary')).status, 409);
  assert.equal((await turn('other', 'ordinary', { authorization: 'Bearer wrong' })).status, 401);
  assert.equal(calls.length, 2);
});

test('configuration restricts native destinations and duplicate suppliers', () => {
  const make = (providers, address) => ({ profiles: [{ providers, enabled: true, endpoint: 'custom', address }] });
  assert.throws(() => profilesOf(make(['krill-a'], 'https://example.test/backend-api/codex')));
  assert.throws(() => profilesOf(make(['krill-a', 'krill-a'], base)));
  assert.equal(profilesOf(make(['krill-a'], base))[0].address, base);
});
