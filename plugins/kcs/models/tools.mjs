import { workspace } from './workspace.mjs';
import { identity } from './adapter.mjs';
import { lookup } from '../hooks.mjs';

export async function speeds(origin, vendor, id) {
  const clean = (t) => (typeof t === 'string' && /^[a-z_0-9-]{1,32}$/i.test(t) ? t : null);
  const rows =
    (
      await lookup(
        new URL('/v1/magpie/usage/requests?period=last:1h&via=through&computer=this&limit=100', origin),
        AbortSignal.timeout(4000),
      )
    ).rows || [];
  return rows
    .filter((r) => r.provider === vendor && (r.model === id || r.model === vendor + '/' + id))
    .slice(0, 10)
    .map((r) => ({
      time: Number(r.t) || null,
      asked: clean(r.tier_asked),
      sent: clean(r.tier_sent),
      served: clean(r.tier_served),
      failed: !!r.err || r.status >= 400,
      handed: !!r.handed_on,
    }));
}
export const knownErrors = new Set([
  'retired',
  'configuration_changed',
  'invalid_model',
  'invalid_template',
  'inactive_model',
  'host_unavailable',
  'host_rejected',
  'readback_failed',
  'unsupported_api',
  'price_group',
  'complex_price',
  'partial_write',
  'invalid_combination',
  'profile_unavailable',
]);
export function tools(directory, origin) {
  const query = workspace(directory),
    definitions = {};
  const revision = { type: 'string' },
    match = { type: 'boolean' },
    changes = {
      type: 'array',
      items: {
        type: 'object',
        properties: { vendor: { type: 'string' }, id: { type: 'string' }, fields: { type: 'object' } },
        required: ['vendor', 'id', 'fields'],
      },
    },
    ids = { type: 'array', items: { type: 'string' } };
  const summary = (v) => ({ revision: v.revision, models: v.models.length, writable: v.writable });
  function tool(name, description, properties, required, fn) {
    definitions[name] = {
      description,
      args: { type: 'object', properties, required, additionalProperties: false },
      execute: async (input = {}) => {
        try {
          return JSON.stringify(await fn(input));
        } catch (e) {
          return JSON.stringify({ error: knownErrors.has(e.message) ? e.message : 'unavailable' });
        }
      },
    };
  }
  tool(
    'models_list',
    '查看渠道、模型、覆盖字段、模板和当前修订。',
    { vendor: revision, id: revision },
    [],
    ({ vendor, id }) => {
      const v = query();
      return {
        ...summary(v),
        channels: v.channels.map((c) => ({ id: c.id, name: c.name, off: c.off })),
        models: v.models
          .filter((m) => (!vendor || m.vendor === vendor) && (!id || m.id === id))
          .map((m) => ({ ...m, key: identity(m) })),
      };
    },
  );
  tool('templates_list', '查看已保存模板与匹配优先级。', {}, [], () => {
    const v = query();
    return { ...summary(v), templates: v.templates, groups: v.groups };
  });
  tool('models_preview', '预览字段变更、自动匹配或指定范围的模型顺序。', { changes, match, ids }, [], (args) =>
    query({ ...args, action: args.ids ? 'previewOrder' : 'preview' }),
  );
  tool(
    'models_apply',
    '按预览的 revision 写入指定字段，null 清除覆盖。match 重新匹配，ids 调整 KCS 顺序。',
    { revision, changes, match, ids },
    ['revision'],
    (args) => summary(query({ ...args, action: args.ids ? 'sort' : 'apply' })),
  );
  tool('models_undo', '仅在当前修订未变化时撤销最近一批模型调整。', { revision }, ['revision'], (args) =>
    summary(query({ revision: args.revision, action: 'undo' })),
  );
  tool(
    'speed_records',
    '查询近一小时内该模型的速度回执，不触发测试。',
    { vendor: revision, id: revision },
    ['vendor', 'id'],
    (args) => speeds(origin, args.vendor, args.id),
  );
  return definitions;
}
