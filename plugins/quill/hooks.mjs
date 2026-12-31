import { requestTier } from './models/request-tier.mjs';
import { digest } from './history.mjs';

const sessions = new Map();
let active;
export function installObserver(observer) {
  active = observer;
  return () => {
    if (active === observer) {
      active = undefined;
      sessions.clear();
    }
  };
}
const items = (value) =>
  Array.isArray(value)
    ? value.filter(
        (i) => i?.type === 'compaction' && typeof i.encrypted_content === 'string' && i.encrypted_content,
      )
    : [];
const native = (item) =>
  item && !item.encrypted_content.startsWith('magpie1:') ? digest(item.encrypted_content) : undefined;

// Preserve observation state even when the request gets an explicit KCS tier.
export function onRequest(body, ctx) {
  if (
    !active ||
    !['local', 'magpie-key'].includes(ctx.origin) ||
    ctx.kind ||
    !ctx.session ||
    ctx.protocol !== 'responses' ||
    ctx.session.startsWith('kcs-test-')
  )
    return;
  const list = items(body?.input);
  if (list.length > 1) return;
  const incoming = native(list[0]);
  const trigger = body?.input?.at?.(-1)?.type === 'compaction_trigger' || ctx.path === '/v1/responses/compact';
  const patched = active.directory && active.enabled() ? requestTier(active.directory, body, ctx) : undefined;
  if (!incoming && !trigger) return patched;
  const session = digest(ctx.session);
  const last = sessions.get(session);
  const time = Date.now();
  if (last) last.ambiguous = true;
  const event = { session, time, incoming, trigger, ambiguous: Boolean(last && time - last.time < 900000) };
  sessions.set(session, event);
  if (sessions.size > 256) sessions.delete(sessions.keys().next().value);
  ctx.state.kcs = event;
  return patched;
}

export function uniqueRoute(rows, session, response) {
  const matches = rows.filter(
    (r) => r.session === session && r.response_id === response && !r.handed_on && r.status === 200 && !r.err,
  );
  if (matches.length !== 1) return;
  const [row] = matches;
  if (!row.provider || !row.providerKeyId || row.subagent || row.kind === 'subagent') return;
  return row;
}
export async function lookup(url, signal) {
  const res = await fetch(url, { signal, redirect: 'error' });
  if (!res.ok) throw Error('missing_receipt');
  return res.json();
}
export async function receipt(origin, session, response, signal) {
  const endpoint = new URL('/v1/magpie/usage/requests?period=last:1h&via=through&computer=this&limit=100', origin);
  for (const ms of [0, 80, 180, 350]) {
    if (ms) await Bun.sleep(ms);
    if (signal.aborted) break;
    const { rows } = await lookup(endpoint, signal);
    const row = uniqueRoute(rows, session, response);
    if (row) return row;
  }
}
export async function onResponse(reply, ctx) {
  const event = ctx.state?.kcs;
  if (!event || !active) return;
  const { session, incoming, trigger } = event;
  const owner = active;
  const current = () =>
    owner === active &&
    (owner.enabled?.() ?? true) &&
    sessions.get(session) === event &&
    !event.ambiguous &&
    !ctx.signal.aborted;
  try {
    if (!current()) return;
    const { origin, store } = owner;
    if (!ctx.success) {
      if (!incoming || store.find(session)?.seal !== incoming) return;
      const url = new URL('/v1/magpie/route', origin);
      url.searchParams.set('session', ctx.session);
      const { route } = await lookup(url, ctx.signal);
      if (
        current() &&
        route?.done &&
        route.status === 400 &&
        route.asked === ctx.model &&
        !route.kind &&
        Date.parse(route.time) >= event.time - 1000 &&
        route.error === 'native compaction sealed elsewhere' &&
        route.tries?.length === 0
      ) {
        store.record({ ...event, conflict: ctx.model.split('/')[0] });
      }
      return;
    }
    if (!reply?.id) return;
    const output = items(reply.output);
    const seal = trigger && output.length === 1 && native(output[0]);
    if (trigger && !seal) return;
    const row = await receipt(origin, ctx.session, reply.id, ctx.signal);
    if (!current()) return;
    if (!row) {
      if (seal) store.log('', 'unknown', '观察到原生压缩项，无法唯一确认生成账号。');
      return;
    }
    store.record({
      ...event,
      seal,
      provider: row.provider,
      writer: digest(row.provider + '\0' + row.providerKeyId),
      model: row.model,
      transport: row.ws ? 'WS' : 'HTTP',
    });
  } catch {
    /* Observation is optional and must not affect inference. */
  } finally {
    if (sessions.get(session) === event) sessions.delete(session);
  }
}
