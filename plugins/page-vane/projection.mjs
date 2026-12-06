const count = v => Number.isSafeInteger(v) && v > 0 ? v : 0;
const text = v => typeof v === 'string' ? v.slice(0, 240) : '';
const time = v => Number.isFinite(Date.parse(v)) ? Date.parse(v) : null;
export const supportedWindow = /^(?:all|today|yesterday|last:(?:1h|6h|24h)|7d|30d|\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2})$/;

const routeId = v => Number.isSafeInteger(v) && v > 0 ? v.toString(36) : '';
const canceled = r => r.canceled === true || r.status === 499;
const failed = r => !canceled(r) && (r.status >= 400 || Boolean(r.err || r.error));
export const usage = r => ({ input: count(r.in), output: count(r.out), read: count(r.cache_read), write: count(r.cache_write) });
const measured = u => u.input + u.output + u.read + u.write;

// Magpie persists its provider switch separately from account and key switches.
// Project only the catalogue fields. The local profile can also contain credentials.
export function providerCatalog(configuration, accounts) {
  const configured = Array.isArray(configuration?.providers);
  const seats = Array.isArray(accounts?.data) ? accounts.data : Array.isArray(accounts) ? accounts : null;
  const saved = new Map(), rows = new Map();
  const idOf = id => text(id).trim().toLowerCase();
  for (const row of configured ? configuration.providers : []) {
    const id = idOf(row?.id);
    if (!id) continue;
    const enabled = row.off == null || typeof row.off === 'boolean' ? row.off !== true : null;
    const entry = { id, name: text(row.name).trim(), enabled };
    saved.set(id, entry);
    // Rows without an endpoint are saved preferences for subscription providers.
    if (['chat', 'responses', 'anthropic', 'gemini', 'decide'].some(key => Boolean(text(row[key]).trim())) || row.preset === 'google-vertex') {
      rows.set(id, { ...entry, name: entry.name || id });
    }
  }
  for (const seat of seats || []) {
    const id = idOf(seat?.provider);
    if (!id || rows.has(id)) continue;
    // A discovered provider's switch defaults to on when Magpie has no saved override.
    const entry = saved.get(id);
    rows.set(id, { id, name: text(seat.providerName).trim() || entry?.name || id,
      enabled: entry ? entry.enabled : configured ? true : null });
  }
  return { complete: configured && seats !== null, providers: [...rows.values()] };
}

export function activity(r) {
  return {
    id: /^[a-z0-9]+$/.test(r.id) ? r.id : '', at: time(r.time), agent: text(r.agent), provider: text(r.provider),
    model: text(r.model), phase: ['started', 'attempt', 'responding', 'attempt_done', 'done', 'dropped'].includes(r.phase) ? r.phase : '',
    attempt: count(r.attempt), failed: r.failed === true, status: count(r.status), ms: count(r.ms), ttft: count(r.ttft_ms),
  };
}

export function summary(p) {
  return { calls: count(p.calls), errors: count(p.errors), canceled: count(p.canceled), input: count(p.input), output: count(p.output),
    earliest: time(p.series?.[0]?.time ?? p.rows?.[0]?.t), series: (p.series || []).slice(-120).map(point => ({
      count: count(point.calls), tokens: count(point.input) + count(point.output), fail: count(point.errors), canceled: count(point.canceled),
    })), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}

function median(samples) {
  if (!samples.length) return null;
  samples.sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  return samples.length % 2 ? samples[mid] : (samples[mid - 1] + samples[mid]) / 2;
}

export function archive(pages) {
  const pairs = new Map(), records = [], seen = new Set(), times = [], buckets = new Map();
  let earliest = null;
  function add(row) {
    const at = time(row.t);
    if (at === null) return;
    const id = routeId(row.route_id), u = usage(row), agent = text(row.agent), provider = text(row.provider);
    earliest = earliest === null ? at : Math.min(at, earliest);
    const terminal = !row.handed_on && (!id || !seen.has(id));
    if (terminal && id) seen.add(id);
    const key = JSON.stringify([agent, provider]);
    if (!pairs.has(key)) pairs.set(key, { agent, provider, providerName: text(row.providerName), at, count: 0, fail: 0, canceled: 0, tokens: 0, known: 0, missing: 0 });
    const pair = pairs.get(key);
    pair.tokens += u.input + u.output;
    if (!terminal) return;
    pair.count++;
    pair.fail += Number(failed(row));
    pair.canceled += Number(canceled(row));
    pair.known += Number(measured(u) > 0);
    pair.missing += Number(!measured(u));
    if (!failed(row) && !canceled(row) && count(row.ttft_ms)) {
      times.push(row.ttft_ms);
      const hour = Math.floor(at / 3600000) * 3600000;
      if (!buckets.has(hour)) buckets.set(hour, []);
      buckets.get(hour).push(row.ttft_ms);
    }
    if (records.length < 60) records.push({ id: id || `archive-${records.length}`, at, agent, provider, providerName: text(row.providerName),
      model: text(row.model), served: text(row.served), ms: count(row.ms), ttft: count(row.ttft_ms),
      status: canceled(row) ? 'cancel' : failed(row) ? 'failure' : 'ok', usage: measured(u) ? [u] : [], tries: [] });
  }
  return { add, finish() {
    const history = new Array(12).fill(null).map(() => []);
    if (buckets.size) {
      const latest = Math.max(...buckets.keys());
      const span = Math.max(3600000, latest + 3600000 - earliest);
      for (const [at, values] of buckets) {
        const index = Math.max(0, Math.min(11, Math.floor(12 * (at - earliest) / span)));
        for (const ms of values) history[index].push(ms);
      }
    }
    return { pairs: [...pairs.values()], records, earliest, timed: times.length, p50: median(times), p50Series: history.map(median), pages };
  } };
}

const kinds = { system: ['系统提示词', 'purple'], tools: ['工具', 'teal'], skills: ['技能', 'blue'], memory: ['记忆', 'gold'], files: ['文件', 'teal'], results: ['工具结果', 'coral'], chat: ['会话内容', 'blue'] };
function context(prompt) {
  if (!prompt || !count(prompt.tokens)) return null;
  const parts = (prompt.parts || []).map(p => {
    const [label, color] = kinds[p.kind] || ['其他内容', 'neutral'];
    return [label, count(p.tokens), color];
  });
  const largest = [...parts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return { tokens: count(prompt.tokens), window: count(prompt.window), counted: prompt.counted === true, parts, largest: largest || '未记录' };
}

export function trace(r) {
  const id = routeId(r.id), seats = r.order || [], rawTries = r.tries || [];
  const aliases = new Map();
  function label(seat) {
    if (!seat?.id || !['key', 'account'].includes(seat.kind)) return '';
    const key = JSON.stringify([seat.provider, seat.kind, seat.id]);
    if (!aliases.has(key)) {
      const n = seats.filter(s => s.provider === seat.provider && s.kind === seat.kind);
      const index = [...new Set(n.map(s => s.id))].indexOf(seat.id);
      aliases.set(key, `${seat.kind === 'key' ? 'Key' : '账号'} ${index + 1}`);
    }
    return aliases.get(key);
  }
  const tries = rawTries.map(t => {
    const seat = seats.find(s => s.id === t.id && s.model === t.model) || seats.find(s => s.id === t.id);
    return { provider: text(seat?.provider || (rawTries.length === 1 ? r.provider : '')), seat: label(seat),
      providerName: text(seat?.name), model: text(t.wire || t.model), served: text(t.served), ms: count(t.ms), first: count(t.ttft),
      httpStatus: count(t.status), state: !t.done ? 'active' : failed(t) ? 'failure' : canceled(t) ? 'cancel' : 'ok',
      net: t.net ? [Math.round(t.net.own || 0), Math.round((t.net.pool || 0) + (t.net.dns || 0) + (t.net.connect || 0) + (t.net.tls || 0) + (t.net.send || 0)), Math.round(t.net.wait || 0)] : null };
  });
  const changed = tries.some((t, i) => i && t.provider && tries[i-1].provider && t.provider !== tries[i-1].provider);
  const reseated = tries.some((t, i) => i && t.provider === tries[i-1].provider && t.seat && tries[i-1].seat && t.seat !== tries[i-1].seat);
  return { id, at: time(r.time), agent: text(r.agent), provider: tries.at(-1)?.provider || text(r.provider), providerName: tries.at(-1)?.providerName || '',
    model: text(r.model), served: text(r.served || tries.at(-1)?.served), swapped: r.swapped === true,
    status: !r.done ? 'active' : canceled(r) ? 'cancel' : failed(r) ? 'failure' : changed ? 'fallback' : reseated ? 'retry' : 'ok',
    ms: count(r.ms), ttft: count(r.ttft), tries, order: seats.map(s => ({ provider: text(s.provider), providerName: text(s.name), seat: label(s), model: text(s.model) })),
    usage: (r.usage || []).map(usage), prompt: context(r.prompt), contentAt: count(r.contentAt), estTok: count(r.estTok) };
}
