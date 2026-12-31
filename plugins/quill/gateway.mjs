import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { createGunzip, createZstdDecompress } from 'node:zlib';
import { Readable } from 'node:stream';
import { krillURL, nativeBase } from './rules.mjs';

const entry = '/backend-api/codex';
const brandedEntry = `/superba${entry}`;
const tools = /^\/alpha\/(?:notes|history)\/v2\/[a-z_]{1,48}$/;
const turnPaths = new Set(['/responses', '/responses/compact']);
const terminalEvents = new Set(['response.completed', 'response.failed', 'response.incomplete']);
const maxBody = 16 * 1024 * 1024;
const hopHeaders =
  'connection keep-alive proxy-authenticate proxy-authorization te trailer transfer-encoding upgrade host content-length'.split(
    ' ',
  );
const digest = (text) => createHash('sha256').update(text).digest('hex');
const problem = (status, code, message) => Response.json({ error: { code, message } }, { status });
const validSession = (id) => typeof id === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(id);

function responseSession(headers) {
  // Current Codex sends the actual session in turn metadata and hyphenated headers.
  // The transport session header can also be an explicit cache-affinity override.
  try {
    const metadata = JSON.parse(headers.get('x-codex-turn-metadata') || 'null');
    if (validSession(metadata?.session_id)) return metadata.session_id;
  } catch {
    /* Older clients can supply an ordinary session header. */
  }
  return headers.get('session-id') || headers.get('session_id');
}

async function decodeBody(bytes, encoding) {
  if (!encoding || encoding === 'identity') return Buffer.from(bytes);
  const transforms = { gzip: createGunzip, zstd: createZstdDecompress };
  const decompress = transforms[encoding];
  if (typeof decompress !== 'function') throw Error('Unsupported encoding');
  const stream = Readable.from([Buffer.from(bytes)]).pipe(decompress());
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBody) throw Error('Decoded body exceeds the limit');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function cleanHeaders(headers) {
  const result = new Headers(headers);
  for (const name of [
    ...hopHeaders,
    ...(result.get('connection') || '')
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean),
  ])
    result.delete(name);
  return result;
}

function resultFor(response, local = {}) {
  const headers = cleanHeaders(response.headers);
  // Fetch has already decoded the upstream body.
  for (const name of ['content-encoding', 'set-cookie', 'location', 'access-control-allow-origin'])
    headers.delete(name);
  for (const [name, value] of Object.entries(local)) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}

function candidates(provider) {
  if (!provider || provider.off || provider.account || !krillURL(provider.responses)) return [];
  const keys = [{ key: provider.key, protocol: provider.keyProtocol }, ...(provider.keys || [])];
  return [
    ...new Set(
      keys.filter((k) => k.key && !k.off && (!k.protocol || k.protocol === 'responses')).map((k) => k.key),
    ),
  ];
}

export function createGateway({ upstream, profiles, readProviders, bindings, send = fetch, observe }) {
  const rules = new Map(profiles.flatMap((rule) => rule.providers.map((id) => [id, rule])));
  const selection = (provider, rule) => rule?.address || nativeBase(provider?.responses);
  async function relay(destination, req, headers, body) {
    return send(destination, { method: req.method, headers, body, redirect: 'manual', signal: req.signal });
  }
  async function dispatch(req, trace) {
    const url = new URL(req.url);
    if (url.hostname !== '127.0.0.1' || req.headers.has('origin') || req.headers.has('sec-fetch-site')) {
      return problem(403, 'local_client_required', 'Use a local Codex client.');
    }
    const prefix = [`/quill${entry}`, brandedEntry, `/kcs${entry}`, entry].find((p) =>
      url.pathname.startsWith(`${p}/`),
    );
    if (!prefix) return problem(404, 'path_not_found', 'Unknown Codex endpoint.');
    const route = url.pathname.slice(prefix.length);
    const tool = tools.test(route);
    const turn = turnPaths.has(route);
    trace.native = tool;
    trace.operation = tool
      ? route
          .split('/')
          .filter((_, index) => index === 2 || index === 4)
          .join('.')
      : route === '/responses'
        ? '普通推理'
        : route === '/responses/compact'
          ? '压缩'
          : route === '/models'
            ? '模型目录'
            : '客户端请求';
    if (
      !(
        ((turn || tool) && req.method === 'POST') ||
        (route === '/models' && req.method === 'GET') ||
        (turn && req.headers.has('upgrade'))
      )
    ) {
      return problem(404, 'path_not_found', 'Unknown Codex endpoint.');
    }
    try {
      const providers = await readProviders();
      const auth = req.headers.get('authorization') || '';
      const supplied = Buffer.from(digest(auth));
      const allowed = [...rules.keys()].some((id) =>
        candidates(providers.get(id)).some((key) =>
          timingSafeEqual(supplied, Buffer.from(digest(`Bearer ${key}`))),
        ),
      );
      if (!allowed) return problem(401, 'local_pat_required', 'Use the PAT of a configured Krill supplier.');
      trace.authorized = true;
      if (req.headers.has('upgrade')) return problem(426, 'http_required', 'Use Responses over HTTP.');

      const headers = cleanHeaders(req.headers);
      for (const name of ['authorization', 'cookie', 'chatgpt-account-id', 'x-api-key', 'x-magpie-account'])
        headers.delete(name);
      if (!turn && !tool) {
        trace.target = 'magpie';
        return resultFor(await relay(new URL(entry + route + url.search, upstream), req, headers));
      }
      if (Number(req.headers.get('content-length')) > maxBody)
        return problem(413, 'request_too_large', 'Request body exceeds the limit.');
      const bytes = await req.arrayBuffer();
      if (bytes.byteLength > maxBody) return problem(413, 'request_too_large', 'Request body exceeds the limit.');
      let body, decoded;
      try {
        decoded = await decodeBody(bytes, req.headers.get('content-encoding'));
        body = JSON.parse(decoded.toString('utf8'));
      } catch {
        return problem(400, 'invalid_json', 'Expected a JSON body.');
      }
      const session = tool ? body?.context?.session_id : responseSession(req.headers);
      const thread =
        validSession(session) && !req.headers.has('x-openai-subagent') ? digest(`${auth}\0${session}`) : null;
      const existing = thread ? bindings.get(thread) : null;

      if (tool) {
        // Codex requests the hint before its first inference. Initialize on an empty hint locally.
        if (!existing?.ready && route === '/alpha/notes/v2/thread_hint') return Response.json({ text: '' });
        if (!existing?.ready || !existing.provider)
          return problem(409, 'thread_unbound', 'Start a new thread and complete a pinned inference first.');
        const provider = providers.get(existing.provider);
        const credential = candidates(provider).find((key) => digest(key) === existing.key);
        if (!credential || auth !== `Bearer ${credential}` || !rules.get(existing.provider)?.enabled)
          return problem(409, 'account_unavailable', 'The thread’s configured account is unavailable.');
        if (selection(provider, rules.get(existing.provider)) !== existing.base)
          return problem(409, 'backend_changed', 'Start a new thread after changing the history/notes backend.');
        const nativeHeaders = new Headers({
          authorization: `Bearer ${credential}`,
          'content-type': 'application/json',
        });
        for (const name of [
          'accept',
          'user-agent',
          'x-openai-encrypted-tool-arguments',
          'x-openai-tool-output-truncation-policy',
        ]) {
          if (headers.has(name)) nativeHeaders.set(name, headers.get(name));
        }
        if (auth === `Bearer ${credential}` && req.headers.has('chatgpt-account-id')) {
          nativeHeaders.set('chatgpt-account-id', req.headers.get('chatgpt-account-id'));
        }
        trace.target = 'krill';
        trace.provider = existing.provider;
        return resultFor(await relay(`${existing.base}${route}`, req, nativeHeaders, decoded), {
          'x-superba-route': 'krill',
        });
      }

      const model = typeof body?.model === 'string' ? body.model : '';
      const id = model.includes('/') ? model.split('/', 1)[0] : '';
      const rule = rules.get(id);
      const gateway = new URL(entry + route + url.search, upstream);
      if (
        existing?.provider &&
        existing.provider !== id &&
        (rules.get(existing.provider)?.enabled || rule?.enabled)
      )
        return problem(409, 'provider_changed', 'Start a new thread to switch suppliers.');

      if (!rule?.enabled || existing?.provider === '' || req.headers.has('x-openai-subagent')) {
        if (thread && !existing) bindings.reserve(thread, { provider: '', key: '', base: '' });
        trace.target = 'magpie';
        const response = await relay(gateway, req, headers, bytes);
        const served = response.headers.get('x-magpie-provider');
        if (providers.has(served)) trace.provider = served;
        return resultFor(response);
      }
      if (!thread) return problem(400, 'session_required', 'The Responses request must carry session_id.');
      const provider = providers.get(id);
      const keys = candidates(provider);
      const pinned = req.headers.get('x-magpie-account');
      const pinFor = (key) => `${id}/${digest(key).slice(0, 10)}`;
      const credential = existing
        ? keys.find((key) => digest(key) === existing.key)
        : pinned
          ? keys.find((key) => pinFor(key) === pinned)
          : keys.length === 1
            ? keys[0]
            : null;
      if (!credential || (pinned && pinned !== pinFor(credential)))
        return problem(
          409,
          'account_ambiguous',
          'No unique active Responses Key could be selected for this thread.',
        );
      if (auth !== `Bearer ${credential}`)
        return problem(409, 'account_mismatch', 'Use the configured credential of this account.');
      const base = selection(provider, rule);
      if (!base || (existing && existing.base !== base))
        return problem(409, 'backend_unavailable', 'Set a supported Krill Codex backend and start a new thread.');
      const key = digest(credential);
      if (existing && !existing.ready)
        return problem(409, 'binding_pending', 'Wait for the first response to finish.');
      const reserved = bindings.reserve(thread, { provider: id, key, base });
      if (reserved.provider !== id || reserved.key !== key || reserved.base !== base)
        return problem(409, 'binding_conflict', 'This thread already belongs to a different route.');
      if (!existing) trace.pending = thread;
      headers.set('x-magpie-account', pinFor(credential));
      trace.target = 'magpie';
      const response = await relay(gateway, req, headers, bytes);
      if (response.ok && response.headers.get('x-magpie-provider') === id) {
        trace.matched = true;
        trace.provider = id;
      }
      return resultFor(response);
    } catch {
      return problem(502, 'gateway_unavailable', 'Quill could not complete the gateway request.');
    }
  }
  return async function gateway(req) {
    const trace = { operation: '客户端请求' };

    const id = randomUUID(),
      started = performance.now();
    const response = await dispatch(req, trace);
    if (response.status === 426 || new URL(req.url).pathname === '/healthz') return response;
    let finished = false;
    const report = (outcome) => {
      if (finished) return;
      if (outcome !== 'headers' || !response.ok || !response.body) {
        finished = true;
        if (trace.pending) {
          if (outcome === 'completed' && trace.matched && response.ok) bindings.confirm(trace.pending);
          else bindings.release(trace.pending);
        }
      }
      observe?.({ ...trace, id, status: response.status, outcome, duration: performance.now() - started });
    };
    report('headers');
    if (!response.body || !response.ok) return response;
    const reader = response.body.getReader();
    const decoder = response.headers.get('content-type')?.includes('text/event-stream') ? new TextDecoder() : null;
    let pending = '',
      terminal,
      json = '';
    function scan(text) {
      if (!text) return;
      const lines = text.split('\n');
      if (lines.length === 1) {
        if (pending !== null) pending = pending.length + text.length > 65536 ? null : pending + text;
        return;
      }
      lines[0] = pending === null ? '' : pending + lines[0];
      pending = lines.pop();
      if (pending.length > 65536) pending = null;
      for (const raw of lines) {
        const line = raw.trimEnd();
        if (line.startsWith('data:') && line.length <= 65536) {
          try {
            const type = JSON.parse(line.slice(5))?.type;
            if (terminalEvents.has(type)) terminal = type;
          } catch {
            /* A non-JSON event carries no terminal type. */
          }
        }
      }
    }
    return new Response(
      new ReadableStream({
        async pull(controller) {
          try {
            const { value, done } = await reader.read();
            if (done) {
              if (decoder) scan(decoder.decode() + '\n');
              let ok = !decoder || terminal === 'response.completed';
              if (trace.pending && !decoder) {
                try {
                  const reply = JSON.parse(json);
                  ok = reply.status === 'completed' && Array.isArray(reply.output);
                } catch {
                  ok = false;
                }
              }
              report(ok ? 'completed' : 'failed');
              controller.close();
              return;
            }
            if (decoder) scan(decoder.decode(value, { stream: true }));
            else if (trace.pending && json.length < maxBody) json += Buffer.from(value).toString('latin1');
            controller.enqueue(value);
          } catch (error) {
            report('failed');
            controller.error(error);
          }
        },
        cancel(reason) {
          report('failed');
          return reader.cancel(reason);
        },
      }),
      { status: response.status, headers: response.headers },
    );
  };
}
