import { randomBytes, randomUUID } from 'node:crypto';
import { digest } from './history.mjs';
import { krillURL, nativeBase } from './rules.mjs';
import { receipt } from './hooks.mjs';

export function channel(p) {
  const url = p.responses || p.chat || p.anthropic || p.gemini;
  let host;
  try {
    host = new URL(url).host;
  } catch {
    host = '宿主管理';
  }
  const models =
    Array.isArray(p.models) && !p.noModels
      ? p.models.filter((id) => typeof id === 'string' && id && !p.hiddenApiModels?.includes(id))
      : [];
  const keys = [p, ...(p.keys || [])].filter((k) => !k.off && k.key);
  return {
    id: p.id,
    name: p.name || p.id,
    host,
    models,
    off: !!p.off,
    krill: !!krillURL(p.responses),
    native: !!p.nativeCompaction,
    backend: nativeBase(p.responses),
    auth: p.account ? '订阅账号' : keys.length ? 'API Key' : '由宿主管理',
    stamp: digest(JSON.stringify(p)),
  };
}
const input = (text) => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const instructions =
  'Retain the exact verification code in any summary. Reply with just that code when asked. No tools.';
async function request(origin, session, body, unary, signal) {
  const url = new URL(unary ? '/v1/responses/compact' : '/backend-api/codex/responses', origin);
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: {
      'session-id': session,
      'thread-id': session,
      'content-type': 'application/json',
      originator: 'codex_cli_rs',
      accept: unary ? 'application/json' : 'text/event-stream',
    },
    body: JSON.stringify(unary ? body : { ...body, stream: true, store: false, tools: [] }),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw Error(`HTTP ${res.status}`);
  }
  let raw = '';
  const decoder = new TextDecoder();
  for await (const piece of res.body) {
    raw += decoder.decode(piece, { stream: true });
    if (raw.length > 4 * 1024 * 1024) throw Error('response_limit');
  }
  raw += decoder.decode();
  if (unary || res.headers.get('content-type')?.includes('application/json')) {
    const reply = JSON.parse(raw);
    if (reply.error || (reply.status && reply.status !== 'completed')) throw Error('incomplete');
    return reply;
  }
  let reply;
  const output = [];
  for (const line of raw.split('\n')) {
    if (!/^data:\s*\{/.test(line)) continue;
    const event = JSON.parse(line.slice(5));
    if (event.type === 'response.output_item.done') output.push(event.item);
    if (['error', 'response.failed', 'response.incomplete'].includes(event.type)) throw Error('incomplete');
    if (event.type === 'response.completed') reply = event.response;
  }
  if (!reply || reply.status !== 'completed') throw Error('incomplete');
  return { ...reply, output: reply.output?.length ? reply.output : output };
}
const errors = {
  response_limit: '响应过大',
  incomplete: '响应未完整结束',
  changed: '供应商设置已变更',
  mismatch: '回读不一致',
  missing: '未取得唯一压缩项',
  route: '实际应答渠道不符',
  unknown: '无法核实应答渠道',
  identity: '推理未返回验证标记',
};
export function diagnostics(origin, store, readProviders, eligible = () => true) {
  let closed = false;
  const pending = new Map();
  async function run(id, model, mode, stamp) {
    const config = (await readProviders()).get(id);
    if (closed || !eligible() || !config || config.off || pending.has(id) || !['trigger', 'single'].includes(mode))
      throw Error('invalid_check');
    const p = channel(config);
    if (stamp !== p.stamp || !p.models.includes(model)) throw Error('configuration_changed');
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
    const session = 'kcs-test-' + randomUUID();
    const marker = 'KCS-' + randomBytes(8).toString('hex');
    const result = { model, mode, time: Date.now(), phase: '推理', complete: false };
    pending.set(id, { controller, result, stamp });
    async function checkConfig() {
      signal.throwIfAborted();
      if (closed || !eligible()) throw Error('changed');
      const now = (await readProviders()).get(id);
      if (!now || channel(now).stamp !== stamp) throw Error('changed');
    }
    const send = async (input, unary = false) => {
      await checkConfig();
      const reply = await request(origin, session, { model: `${id}/${model}`, instructions, input }, unary, signal);
      await checkConfig();
      return reply;
    };
    const verifyRoute = async (reply) => {
      const row = reply.id && (await receipt(origin, session, reply.id, signal));
      if (!row) throw Error('unknown');
      if (row.provider !== id) throw Error('route');
      result.transport = row.ws ? 'WS' : 'HTTP';
      return row.providerKeyId;
    };
    const exact = (reply) =>
      reply.output
        ?.flatMap((x) => x.content || [])
        .map((x) => x.text || '')
        .join('')
        .trim() === marker;
    try {
      const question = input('Repeat this verification code exactly: ' + marker);
      const response = await send([question]);
      await verifyRoute(response);
      if (!exact(response)) throw Error('identity');
      result.inference = true;
      result.phase = '压缩';
      const single = mode === 'single';
      const compact = await send(single ? [question] : [question, { type: 'compaction_trigger' }], single);
      const list = compact.output?.filter(
        (x) => x.type === 'compaction' && typeof x.encrypted_content === 'string' && x.encrypted_content,
      );
      if (list?.length !== 1 || list[0].encrypted_content.includes(marker)) throw Error('missing');
      const item = { type: 'compaction', encrypted_content: list[0].encrypted_content };
      const summary = item.encrypted_content.startsWith('magpie1:');
      const writer = summary ? undefined : await verifyRoute(compact);
      result.product = summary ? 'summary' : 'native';
      result.phase = '续聊';
      const answer = await send([item, input('Recall the verification code. Return only the code.')]);
      const reader = await verifyRoute(answer);
      if (writer && writer !== reader) throw Error('route');
      if (!exact(answer)) throw Error('mismatch');
      result.read = true;
      result.phase = '已完成';
    } catch (err) {
      result.error = controller.signal.aborted
        ? '已取消'
        : signal.aborted
          ? '超时'
          : /^HTTP \d{3}$/.test(err.message)
            ? err.message
            : errors[err.message] || '请求失败';
    } finally {
      pending.delete(id);
    }
    result.complete = true;
    result.time = Date.now();
    if (closed || !eligible()) return result;
    store.saveTest(id, stamp, result);
    store.log(
      id,
      'check',
      `${model} · ${mode === 'single' ? '单次接口' : '当前配置'} · ${result.phase} · ${result.error || '原样读回'}`,
      { failed: !!result.error, transport: result.transport },
    );
    return result;
  }
  return {
    run,
    close() {
      closed = true;
      for (const job of pending.values()) job.controller.abort();
    },
    cancel(id) {
      pending.get(id)?.controller.abort();
    },
    get(id, stamp) {
      const job = pending.get(id);
      if (job && job.stamp !== stamp) job.controller.abort();
      return job?.stamp === stamp ? job.result : store.test(id, stamp);
    },
  };
}
