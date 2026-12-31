import '../page/messages.js';
import { endpoint, stopped } from './request-tier.mjs';
import { iconIndex, vaneIcon } from './vane.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, isAbsolute, basename } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const identity = (m) => m.vendor + '/' + m.id;
export const prices = ['priceIn', 'priceOut', 'priceRead', 'priceWrite'];
const rates = ['input', 'output', 'cache_read', 'cache_write'];
const protocols = { responses: 'Responses', chat: 'Chat Completions', anthropic: 'Messages', gemini: 'Gemini' };
const tiers = { priority: 'Fast', ultrafast: 'Ultrafast', usual: '标准' };
export const baseFields = {
  context: 0,
  output: 0,
  effort: '',
  tier: '标准',
  requestTier: '关闭',
  vision: '未知',
  state: '可见',
  api: '未知',
  priceIn: '',
  priceOut: '',
  priceRead: '',
  priceWrite: '',
};
export const check = (ok, why = 'invalid_model') => {
  if (!ok) throw Error(why);
};
export const validId = (id) =>
  typeof id === 'string' &&
  id.length > 0 &&
  id.length <= 500 &&
  !/^[-@+]/.test(id) &&
  !/[\s\x00-\x1f*?,\[\]]/.test(id);
export const addableId = (id) => validId(id) && !/^(?:all|none|best)$/i.test(id) && !/^re:/.test(id);
export function checkFields(fields, template = false) {
  for (const [k, v] of Object.entries(fields)) {
    const scope = KcsCatalog.fields[k]?.scope;
    if (template && scope === 'catalog') {
      check(typeof v === 'boolean');
      continue;
    }
    check(scope === 'magpie' || scope === 'hook');
    if (prices.includes(k))
      check(
        String(v).trim() !== '' &&
          (typeof v === 'number' || typeof v === 'string') &&
          Number.isFinite(+v) &&
          +v >= 0,
      );
    else if (['output', 'context'].includes(k)) check(Number.isSafeInteger(v) && v > 0 && v < 2147483648);
    else if (k === 'name')
      check(
        typeof v === 'string' && v.trim() && v.length < 256 && !/^[-]/.test(v.trim()) && !/[\x00-\x1f]/.test(v),
      );
    else if (k === 'effort')
      check(
        typeof v === 'string' &&
          v.length <= 120 &&
          v
            .split(',')
            .every((x) =>
              ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'].includes(x),
            ),
      );
    else
      check(
        {
          state: ['禁用', '可见'],
          tier: Object.values(tiers),
          requestTier: ['关闭', 'Fast', 'Ultrafast'],
          vision: ['支持', '不支持'],
          api: Object.values(protocols),
        }[k]?.includes?.(v),
      );
  }
}
function file(path, fallback) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw Error('profile_unavailable');
  }
}
function catalog(dir) {
  try {
    const normal = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'magpie');
    const fallback =
      existsSync(normal) && realpathSync(normal) === realpathSync(dir)
        ? join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'magpie-desktop-models.json')
        : null;
    const raw = file(join(dir, 'magpie-desktop-models.json'), null) || (fallback ? file(fallback, {}) : {});
    return new Map((raw.models || []).map((m) => [m.slug, m]));
  } catch {
    return new Map();
  }
}
export function load(directory) {
  const providers = file(join(directory, 'providers.json'), { providers: [] }).providers;
  const s = file(join(directory, 'settings.json'), {});
  const known = catalog(directory),
    models = [],
    channels = [];
  let vane;
  try {
    vane = iconIndex(directory);
  } catch {}
  for (const p of providers) {
    if (!validId(p.id) || p.id.includes('/')) continue;
    let icon;
    try {
      icon = vaneIcon(directory, vane, p.id);
    } catch {}
    const channel = {
      id: p.id,
      name: p.name || p.id,
      off: !!p.off,
      icon: typeof p.icon === 'string' && /^[\w.-]{1,90}$/.test(p.icon) ? p.icon : '',
      vane: icon || null,
      add:
        !p.off &&
        !p.noModels &&
        Array.isArray(p.models) &&
        p.models.length > 0 &&
        p.models.every(addableId) &&
        !p.hiddenApiModels?.length &&
        !p.rules?.length &&
        !p.modelRules?.length,
    };
    channel.position = channels.length;
    channels.push(channel);
    for (const id of new Set(Array.isArray(p.models) ? p.models : [])) {
      if (!validId(id)) continue;
      const key = p.id + '/' + id,
        get = (k) => s[k]?.[key],
        cat = known.get(key),
        price = get('modelPrices'),
        flags = [...(cat?.service_tiers || []), ...(cat?.additional_speed_tiers || [])].map((x) => x.id || x);
      const overrides = {},
        put = (k, v) => {
          if (v != null) overrides[k] = v;
        };
      put('name', get('modelNames'));
      put('context', p.contexts?.[id]);
      put('output', get('modelOutputs'));
      if (typeof get('modelImages') === 'boolean') put('vision', get('modelImages') ? '支持' : '不支持');
      if (Array.isArray(get('modelEfforts'))) put('effort', get('modelEfforts').join(','));
      put('api', protocols[get('modelAPIs')]);
      put('tier', tiers[get('modelTiers')]);
      const tierEndpoint = endpoint(p);
      const tierBlock = stopped(p, id, s);
      if (s.disabledModels?.includes(key)) put('state', '禁用');
      if (price) prices.forEach((k, i) => put(k, price[rates[i]]));
      const base = {
        ...baseFields,
        name: (!overrides.name && cat?.display_name) || id,
        api: protocols[p.baseAPI] || '未知',
        fast: flags.includes('priority') || flags.includes('fast') || flags.includes('ultrafast'),
        ultra: !!cat?.service_tiers?.some((t) => (t.id || t) === 'ultrafast'),
      };
      if (!overrides.context && Number.isSafeInteger(cat?.context_window)) base.context = cat.context_window;
      if (!overrides.effort && Array.isArray(cat?.supported_reasoning_levels))
        base.effort = cat.supported_reasoning_levels
          .map((x) => x.effort)
          .filter(Boolean)
          .join(',');
      const hidden = !!(p.noModels || p.hiddenApiModels?.includes(id));
      if (hidden) base.state = '隐藏';
      models.push({
        tierEndpoint,
        tierBlock,
        requestEligible: !!tierEndpoint && !tierBlock,
        tiers: {
          catalog: (cat?.service_tiers || [])
            .map((t) => t.id || t)
            .filter((x) => ['priority', 'fast', 'ultrafast'].includes(x)),
          legacy: (cat?.additional_speed_tiers || []).filter((x) => ['fast', 'ultrafast'].includes(x)),
        },
        position: models.length,
        vendor: p.id,
        id,
        base,
        overrides,
        disabled: p.off || hidden || false,
        complexPrice: !!price && Object.keys(price).some((k) => !rates.includes(k)),
        apis: Object.keys(protocols)
          .filter((k) => p[k])
          .map((k) => protocols[k]),
      });
    }
  }
  return { channels, models };
}
export function runner(directory) {
  const bin =
    process.env.MAGPIE_EXE ||
    (process.platform === 'darwin' ? '/Applications/Magpie.app/Contents/MacOS/magpie' : Bun.which('magpie'));
  const normal = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'magpie');
  if (
    !bin ||
    !isAbsolute(bin) ||
    !/^magpie(?:\.exe)?$/i.test(basename(bin)) ||
    !existsSync(bin) ||
    !existsSync(normal) ||
    realpathSync(normal) !== realpathSync(directory)
  )
    return null;
  return (argv) => {
    try {
      return execFileSync(bin, argv, {
        encoding: 'utf8',
        timeout: 8000,
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 4 * 1024 * 1024,
      });
    } catch {
      throw Error('host_rejected');
    }
  };
}
export function normalize(fields) {
  const f = { ...fields };
  if (f.tier === '标准') delete f.tier;
  if (f.state === '可见') delete f.state;
  for (const key of prices) if (f[key] != null && f[key] !== '') f[key] = Number(f[key]);
  return f;
}
export function commands(m, from, to) {
  from = normalize(from);
  to = normalize(to);
  const k = identity(m),
    args = [],
    spec = [],
    delta = (key) => from[key] !== to[key],
    add = (op, ...values) => args.push(['model', op, k, ...values]);
  const keys = Object.keys({ ...from, ...to }).filter((key) => key !== 'requestTier' && delta(key));
  if (!keys.length) return args;
  check(!m.disabled, 'inactive_model');
  checkFields(Object.fromEntries(keys.filter((key) => to[key] != null).map((key) => [key, to[key]])));
  for (const [key, opt] of Object.entries({
    context: 'context',
    output: 'output',
    vision: 'vision',
    effort: 'reasoning',
  }))
    if (delta(key))
      spec.push(
        '--' + opt,
        to[key] == null ? 'auto' : key === 'vision' ? (to[key] === '支持' ? 'on' : 'off') : String(to[key]),
      );
  if (spec.length) add('spec', ...spec);
  if (delta('name')) add('name', to.name || '--reset');
  if (delta('api')) {
    check(!to.api || (m.apis.length > 1 && m.apis.includes(to.api)), 'unsupported_api');
    add('api', Object.keys(protocols).find((n) => protocols[n] === to.api) || 'auto');
  }
  if (delta('tier')) add('tier', to.tier === 'Fast' ? 'fast' : to.tier === 'Ultrafast' ? 'ultrafast' : 'usual');
  if (prices.some(delta)) {
    check(!m.complexPrice, 'complex_price');
    const values = prices.map((x) => to[x]);
    check(values.every((v) => v == null) || values.every((v) => v != null), 'price_group');
    add('price', values[0] == null ? '--reset' : values.map(Number).join(','));
  }
  if (delta('state')) add(to.state === '禁用' ? 'disable' : 'enable');
  return args;
}
