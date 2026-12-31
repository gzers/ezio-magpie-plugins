import '../page/messages.js';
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
  'visibility_locked',
  'retired',
  'configuration_changed',
  'invalid_model',
  'invalid_template',
  'inactive_model',
  'host_unavailable',
  'tier_unavailable',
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
          const error = knownErrors.has(e.message) ? e.message : 'unavailable';
          return JSON.stringify({ error, message: KcsCatalog.errors[error] });
        }
      },
    };
  }
  tool(
    'models_list',
    KcsCatalog.text('cli.models_list'),
    { vendor: revision, id: revision },
    [],
    ({ vendor, id }) => {
      const v = query();
      return {
        ...summary(v),
        fields: KcsCatalog.fields,
        channels: v.channels.map((c) => ({ id: c.id, name: c.name, off: c.off })),
        models: v.models
          .filter((m) => (!vendor || m.vendor === vendor) && (!id || m.id === id))
          .map((m) => ({ ...m, key: identity(m) })),
      };
    },
  );
  tool(
    'visibility_list',
    '读取本机指定客户端的模型列表例外与渠道范围。',
    { agent: { type: 'string', enum: ['codex', 'claude', 'opencode'] } },
    ['agent'],
    ({ agent }) => query({ action: 'visibility', agent }),
  );
  tool('templates_list', KcsCatalog.text('cli.templates_list'), {}, [], () => {
    const v = query();
    return { ...summary(v), templates: v.templates, groups: v.groups };
  });
  tool('models_preview', KcsCatalog.text('cli.models_preview'), { changes, match, ids }, [], (args) =>
    query({ ...args, action: args.ids ? 'previewOrder' : 'preview' }),
  );
  tool(
    'models_apply',
    KcsCatalog.text('cli.models_apply'),
    { revision, changes, match, ids },
    ['revision'],
    (args) => summary(query({ ...args, action: args.ids ? 'sort' : 'apply' })),
  );
  tool('models_undo', KcsCatalog.text('cli.models_undo'), { revision }, ['revision'], (args) =>
    summary(query({ revision: args.revision, action: 'undo' })),
  );
  tool(
    'speed_records',
    KcsCatalog.text('cli.speed_records'),
    { vendor: revision, id: revision },
    ['vendor', 'id'],
    (args) => speeds(origin, args.vendor, args.id),
  );
  return definitions;
}
