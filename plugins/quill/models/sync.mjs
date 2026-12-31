// Configuration boundary for Plugin Sync. No file paths or commands come from the snapshot.
import { Database } from 'bun:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, project, actions, validateTemplate } from './workspace.mjs';
import { identity, check, checkFields, commands, hash, normalize, prices, runner, validId } from './adapter.mjs';
import { defaults } from '../history.mjs';
import { channel } from '../diagnostics.mjs';
import { readOptions } from '../state.mjs';
export const version = 1;
const clone = (x) => structuredClone(x);
const sorted = (list, key) => list.slice().sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
const pick = (obj, names) =>
  Object.fromEntries(
    names
      .split(' ')
      .filter((k) => Object.hasOwn(obj, k))
      .map((k) => [k, obj[k]]),
  );
function fields(obj, template = false) {
  check(
    obj &&
      typeof obj === 'object' &&
      !Array.isArray(obj) &&
      Object.keys(obj).every((k) =>
        [
          ...(template ? ['fast', 'ultra'] : []),
          'context',
          'output',
          'name',
          'api',
          'effort',
          'vision',
          'tier',
          'requestTier',
          'state',
          ...prices,
        ].includes(k),
      ),
  );
  checkFields(obj, template);
  return Object.fromEntries(
    Object.keys(obj)
      .sort()
      .map((k) => [k, obj[k]]),
  );
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const effective = (m) => fields(normalize({ ...m.binding?.patch, ...m.overrides }));
const id = (m) => pick(m, 'vendor id');
const part = (t) => ({
  rule: pick(t.rule, 'vendors family version include exclude exact'),
  patch: fields(t.patch, true),
});
function template(t) {
  const out = { ...pick(t, 'uid rev name group priority enabled'), ...part(t), conditions: t.conditions.map(part) };
  validateTemplate(out);
  return out;
}
function binding(b) {
  if (!b) return null;
  check(
    typeof b.manual === 'boolean' &&
      Number.isSafeInteger(b.uid) &&
      Number.isSafeInteger(b.rev) &&
      typeof b.name === 'string' &&
      b.name.length <= 180,
  );
  return {
    ...pick(b, 'uid rev name manual'),
    patch: fields(b.patch),
    origins: Object.fromEntries(
      Object.entries(b.origins).filter(
        ([k, v]) => Object.hasOwn(b.patch, k) && typeof v === 'string' && /^条件 \d+$/.test(v),
      ),
    ),
  };
}
function general(x) {
  check(
    ['light', 'dark', 'system'].includes(x.theme) &&
      [0, 15, 30, 60].includes(x.refresh) &&
      typeof x.paths === 'boolean',
  );
  return pick(x, 'theme refresh paths');
}
function alert(x) {
  const out = pick(x, 'enabled first conflict recovered');
  check(Object.keys(defaults).every((k) => typeof out[k] === 'boolean'));
  return out;
}
function choice(x) {
  if (x === null) return null;
  check(validId(x.model) && ['trigger', 'single'].includes(x.mode));
  return pick(x, 'model mode');
}
const settingsPath = (dir, name) => join(dir, 'kcs', name + '.sqlite');
function readSettings(dir, name, query) {
  const file = settingsPath(dir, name);
  if (!existsSync(file)) return [];
  const db = new Database(file, { readonly: true });
  try {
    return db.query("SELECT 1 FROM sqlite_master WHERE name='settings'").get() ? db.query(query).all() : [];
  } finally {
    db.close();
  }
}
function preferences(dir, ids) {
  const table = new Map(
    readSettings(
      dir,
      'observations',
      "SELECT id,value FROM settings WHERE id='general' OR id LIKE 'alerts:%' OR id LIKE 'check:%'",
    ).map((x) => [x.id, JSON.parse(x.value)]),
  );
  const gateway = readSettings(dir, 'threads', 'SELECT value,revision FROM settings WHERE singleton=1')[0];
  const options = gateway ? readOptions(JSON.parse(gateway.value)) : null;
  const prefs = {
    general: general(table.get('general') || { theme: 'system', refresh: 30, paths: true }),
    alerts: [],
    policies: [],
  };
  for (const vendor of ids) {
    const profile = options?.profiles.find((x) => x.providers.includes(vendor));
    prefs.alerts.push({ vendor, value: alert(table.get('alerts:' + vendor) || defaults) });
    prefs.policies.push({
      vendor,
      choice: choice(table.get('check:' + vendor) ?? null),
      enabled: profile?.enabled ?? null,
    });
  }
  return { prefs, options, revision: gateway?.revision ?? 0 };
}
function portableIcon(value) {
  if (value !== null)
    check(
      typeof value === 'string' &&
        value.length <= 2900000 &&
        (/^[\w-]+(?:\/[\w-]+)*\.svg$/.test(value) ||
          /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value)),
    );
  return value;
}
function documents(state, prefs) {
  const { items, channels, templates, groups, pins, icons, history } = state;
  const ordered = sorted(items, identity),
    lib = new Map(icons);
  const groupsData = {
    general: pick(prefs, 'general alerts'),
    templates: {
      templates: sorted(templates, (t) => t.uid).map(template),
      history: sorted(history, (h) => h[0]).map(([uid, rows]) => [uid, rows.map(template)]),
      items: ordered.map((m) => ({ ...id(m), binding: binding(m.binding), skipAuto: !!m.skipAuto })),
    },
    order: {
      channels,
      items: items.map(id),
      pins: [...pins].sort(),
      groups,
      families: templates.map((t) => t.uid),
    },
    icons: {
      channels: [...channels].sort().map((vendor) => ({ vendor, icon: portableIcon(lib.get(vendor) ?? null) })),
    },
    models: { items: ordered.map((m) => ({ ...id(m), values: effective(m) })) },
    policies: { channels: prefs.policies },
  };
  return Object.fromEntries(Object.entries(groupsData).map(([group, data]) => [group, { version, group, data }]));
}
function read(dir, run) {
  const view = workspace(dir, () => true, run)();
  const state = project(view);
  const { prefs, options, revision } = preferences(dir, [...state.channels].sort());
  return { view, state, prefs, revision, options };
}
export function snapshot(dir, run = runner(dir)) {
  const { view, state, prefs, revision } = read(dir, run);
  return { documents: documents(state, prefs), revision: hash(JSON.stringify([view.revision, prefs, revision])) };
}
function unique(rows, key) {
  check(Array.isArray(rows) && new Set(rows.map(key)).size === rows.length, 'invalid_snapshot');
  return rows;
}
const reorder = (rows, keys, key) => {
  const index = new Map(rows.map((r) => [key(r), r])),
    ordered = unique(keys, (x) => x).filter((k) => index.has(k)),
    chosen = new Set(ordered);
  let i = 0;
  return rows.map((r) => (chosen.has(key(r)) ? index.get(ordered[i++]) : r));
};
function providerInfo(dir) {
  const file = join(dir, 'providers.json');
  return new Map((existsSync(file) ? JSON.parse(readFileSync(file)).providers : []).map((p) => [p.id, channel(p)]));
}
export function plan(dir, input, run = runner(dir)) {
  const { view, state, prefs, options, revision } = read(dir, run);
  const before = { state, prefs },
    after = clone(before),
    next = after.state,
    details = {},
    pending = {};
  const channels = new Set(state.channels),
    models = new Map(view.models.map((m) => [identity(m), m])),
    items = new Map(next.items.map((m) => [identity(m), m]));
  const groups = {};
  let lines, missing;
  for (const doc of input) {
    check(
      doc?.version === version &&
        ['general', 'templates', 'order', 'icons', 'models', 'policies'].includes(doc.group) &&
        !groups[doc.group],
      'unsupported_version',
    );
    check(doc.data && typeof doc.data === 'object' && !Array.isArray(doc.data));
    groups[doc.group] = doc.data;
    details[doc.group] = [];
    pending[doc.group] = [];
  }
  const report = (kind, what) => lines.push(kind + ' · ' + what);
  const begin = (key) => {
    lines = details[key];
    missing = pending[key];
    return groups[key];
  };
  function known(vendor, model) {
    check(validId(vendor) && !vendor.includes('/') && (model === undefined || validId(model)));
    const key = model === undefined ? vendor : vendor + '/' + model;
    if (model === undefined ? channels.has(vendor) : items.has(key)) return true;
    report('待匹配', key);
    missing.push(key);
    return false;
  }
  function applyRow(obj, key, value, label) {
    if (!same(obj[key], value)) {
      report(obj[key] == null ? '新增' : '变更', label);
      obj[key] = value;
    }
  }
  let data = begin('general');
  if (data) {
    applyRow(after.prefs, 'general', general(data.general), '常规设置');
    for (const r of unique(data.alerts, (r) => r.vendor))
      if (known(r.vendor))
        applyRow(
          after.prefs.alerts.find((x) => x.vendor === r.vendor),
          'value',
          alert(r.value),
          r.vendor + ' 提醒',
        );
  }
  data = begin('icons');
  if (data) {
    const icons = new Map(state.icons);
    for (const r of unique(data.channels, (r) => r.vendor))
      if (known(r.vendor)) {
        portableIcon(r.icon);
        if ((icons.get(r.vendor) ?? null) === r.icon) continue;
        report(icons.has(r.vendor) ? '变更' : '新增', r.vendor + (r.icon === null ? ' 恢复自动' : ' 图标'));
        if (r.icon === null) icons.delete(r.vendor);
        else icons.set(r.vendor, r.icon);
      }
    next.icons = [...icons];
  }
  data = begin('policies');
  if (data) {
    const providers = providerInfo(dir);
    for (const r of unique(data.channels, (r) => r.vendor))
      if (known(r.vendor)) {
        const p = providers.get(r.vendor),
          local = after.prefs.policies.find((x) => x.vendor === r.vendor),
          c = choice(r.choice);
        if (!c || (known(r.vendor, c.model) && p.models.includes(c.model)))
          applyRow(local, 'choice', c, r.vendor + ' 压缩验证');
        else if (models.has(r.vendor + '/' + c.model)) report('不支持', r.vendor + ' 隐藏模型');
        if (r.enabled === null || r.enabled === local.enabled) continue;
        check(typeof r.enabled === 'boolean');
        const rule = options?.profiles.find((x) => x.providers.includes(r.vendor));
        if (!options || !p.krill || p.off || (r.enabled && !(p.backend || rule?.endpoint === 'custom'))) {
          report('不支持', r.vendor + ' 本机实验入口未就绪');
          continue;
        }
        applyRow(local, 'enabled', r.enabled, r.vendor + ' 实验规则');
      }
  }
  data = begin('templates');
  const collisions = new Set();
  if (data) {
    const history = new Map(next.history),
      remoteHistory = new Map(data.history);
    for (const t of unique(data.templates, (t) => t.uid).map(template)) {
      const i = next.templates.findIndex((x) => x.uid === t.uid),
        old = next.templates[i];
      const versions = (remoteHistory.get(t.uid) || [t]).map(template);
      check(versions.every((x) => x.uid === t.uid));
      if (old && same(template(old), t) && same(history.get(t.uid)?.map(template), versions)) continue;
      if (
        old &&
        (t.rev < old.rev ||
          (t.rev === old.rev && !same(template(old), t)) ||
          !versions.some((v) => same(v, template(old))))
      ) {
        collisions.add(t.uid);
        report('冲突', t.name + ' 保留本机版本');
        continue;
      }
      if ([t, ...t.conditions].some((v) => v.patch.requestTier && v.patch.requestTier !== '关闭')) {
        // Imported templates must not enrol new local models in paid tiers on a later refresh.
        t.holdRequestTier = true;
        report('变更', t.name + ' 请求速度待本机启用');
      }
      if ([t, ...t.conditions].some((v) => 'fast' in v.patch || 'ultra' in v.patch))
        report('不支持', t.name + ' 速度声明仅存于模板，未改写宿主目录');
      if (old) next.templates[i] = t;
      else next.templates.push(t);
      history.set(t.uid, versions);
      report(old ? '变更' : '新增', t.name + ' v' + t.rev);
    }
    next.history = [...history];
    for (const r of unique(data.items, identity)) {
      if (!known(r.vendor, r.id)) continue;
      const key = identity(r),
        m = items.get(key),
        b = binding(r.binding);
      if (
        (b && (collisions.has(b.uid) || !next.templates.some((t) => t.uid === b.uid))) ||
        (m.binding?.manual && !same(binding(m.binding), b))
      ) {
        report('冲突', key + ' 保留本机关联');
        continue;
      }
      check(typeof r.skipAuto === 'boolean');
      const prior = effective(m);
      if (!same(binding(m.binding), b) || m.skipAuto !== r.skipAuto) report('变更', key + ' 模板关联');
      m.binding = b;
      m.skipAuto = r.skipAuto;
      if (!groups.models) {
        const differs = b && Object.keys(b.patch).filter((k) => k !== 'requestTier' && prior[k] !== b.patch[k]);
        if (differs?.length) {
          report('变更', key + ' 保留参数 ' + differs.join('、'));
          m.skipAuto = true;
        }
        if (b) b.patch = Object.fromEntries(Object.entries(b.patch).filter(([k, v]) => prior[k] === v));
        m.overrides = { ...prior };
        for (const k of Object.keys(b?.patch || {}))
          if (!Object.hasOwn(models.get(key).overrides, k)) delete m.overrides[k];
      }
    }
  }
  data = begin('models');
  if (data) {
    for (const r of unique(data.items, identity)) {
      if (!known(r.vendor, r.id)) continue;
      const key = identity(r),
        m = items.get(key),
        old = models.get(key),
        values = fields(normalize(r.values)),
        prior = effective(old);
      if (old.disabled || !run) {
        if (!same(values, prior)) report('不支持', key + (old.disabled ? ' 已隐藏或停用' : ' 宿主不可写'));
        if (!same(prior, effective(m))) {
          m.binding = clone(old.binding);
          m.overrides = clone(old.overrides);
          m.skipAuto = true;
        }
        continue;
      }
      const desired = { ...values };
      // A remote preference must never start, change or stop a billable local rule.
      for (const k of new Set([...Object.keys(prior), ...Object.keys(values)])) {
        if (prior[k] === values[k]) continue;
        const unsupported =
          k === 'requestTier' ||
          (k === 'api' && values[k] && (!old.apis.includes(values[k]) || old.apis.length < 2)) ||
          (prices.includes(k) && old.complexPrice) ||
          (k === 'tier' &&
            ((values[k] === 'Fast' && !old.base.fast) || (values[k] === 'Ultrafast' && !old.base.ultra)));
        const locked = !!groups.templates && Object.hasOwn(old.overrides, k);
        if (unsupported || locked) {
          report(unsupported ? '不支持' : '冲突', key + ' ' + k + ' 保留本机值');
          if (prior[k] === undefined) delete desired[k];
          else desired[k] = prior[k];
        }
      }
      const proposed = clone(m);
      proposed.overrides = { ...desired };
      if (proposed.binding) {
        for (const [k, v] of Object.entries(proposed.binding.patch)) {
          if (desired[k] === undefined) delete proposed.binding.patch[k];
          else if (desired[k] === v && !Object.hasOwn(old.overrides, k)) delete proposed.overrides[k];
        }
      }
      try {
        commands(old, prior, desired);
        check(!globalThis.KcsRules.issue({ ...old.base, ...desired }));
      } catch {
        report('不支持', key + ' 参数组合');
        if (!same(prior, effective(m))) {
          m.binding = clone(old.binding);
          m.overrides = clone(old.overrides);
          m.skipAuto = true;
        }
        continue;
      }
      for (const k of new Set([...Object.keys(prior), ...Object.keys(desired)]))
        if (prior[k] !== desired[k])
          report(
            prior[k] === undefined ? '新增' : '变更',
            key + ' ' + k + ' ' + (prior[k] ?? '默认') + ' → ' + (desired[k] ?? '默认'),
          );
      Object.assign(m, proposed);
    }
  }
  // Retain even an explicit local off, including when the incoming model is unbound.
  if (groups.templates || groups.models) {
    for (const item of next.items) {
      const prior = models.get(identity(item));
      if (effective(item).requestTier !== effective(prior).requestTier) {
        if (item.binding) delete item.binding.patch.requestTier;
        delete item.overrides.requestTier;
        if (effective(prior).requestTier) item.overrides.requestTier = effective(prior).requestTier;
        item.skipAuto = true;
        report('冲突', identity(item) + ' 保留本机 KCS 请求速度');
      }
    }
  }
  // Receiving rules alone must not trigger host writes on the next automatic refresh.
  if (groups.templates || groups.models) {
    begin(groups.templates ? 'templates' : 'models');
    for (const m of next.items) {
      const current = models.get(identity(m));
      const r = globalThis.KcsRules.resolve({ ...current, ...m }, next.templates, {
        provider: view.channels.find((c) => c.id === m.vendor).name,
      });
      if (r.changed && !same(effective({ ...m, binding: r.binding }), effective(m))) {
        m.skipAuto = true;
        report('变更', identity(m) + ' 暂停自动匹配，保留模型参数');
      }
    }
  }
  data = begin('order');
  if (data) {
    const old = JSON.stringify([
      next.groups,
      next.channels,
      next.items.map(identity),
      next.pins,
      next.templates.map((t) => t.uid),
    ]);
    next.groups = reorder(next.groups, data.groups, (x) => x);
    next.channels = reorder(
      next.channels,
      data.channels.filter((v) => known(v)),
      (x) => x,
    );
    const keys = unique(data.items, identity)
      .filter((r) => known(r.vendor, r.id))
      .map(identity);
    next.items = reorder(next.items, keys, identity);
    const scope = new Set(keys);
    next.pins = [...new Set([...next.pins.filter((x) => !scope.has(x)), ...data.pins.filter((x) => scope.has(x))])];
    next.templates = reorder(next.templates, data.families, (t) => t.uid);
    if (
      old !==
      JSON.stringify([
        next.groups,
        next.channels,
        next.items.map(identity),
        next.pins,
        next.templates.map((t) => t.uid),
      ])
    )
      report('变更', '渠道、模型或模板顺序');
  }
  const edits = actions(view, next);
  check(!edits.length || !!groups.models, 'unselected_model_changes');
  return {
    before,
    after,
    details,
    pending,
    revision: hash(JSON.stringify([view.revision, prefs, revision])),
    documents: documents(next, after.prefs),
  };
}

function equivalent(a, b) {
  // The host can return properties in a different order after a CLI write.
  const canonical = (x) =>
    JSON.stringify(x, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, v[k]]),
          )
        : v,
    );
  return canonical(a) === canonical(b);
}
export function commit(dir, from, to, dry = false, run = runner(dir)) {
  const { view, state, prefs, revision, options } = read(dir, run);
  if (equivalent({ state, prefs }, to)) return;
  check(equivalent({ state, prefs }, from), 'configuration_changed');
  const edits = actions(view, to.state);
  check(!edits.length || run, 'host_unavailable');
  const writes = [];
  if (!same(prefs.general, to.prefs.general)) writes.push(['general', general(to.prefs.general)]);
  const changes = new Map();
  for (const row of to.prefs.alerts)
    if (!same(row.value, prefs.alerts.find((x) => x.vendor === row.vendor).value))
      writes.push(['alerts:' + row.vendor, alert(row.value)]);
  for (const row of to.prefs.policies) {
    const prev = prefs.policies.find((x) => x.vendor === row.vendor);
    if (!same(prev.choice, row.choice)) writes.push(['check:' + row.vendor, choice(row.choice)]);
    if (prev.enabled !== row.enabled) changes.set(row.vendor, row.enabled);
  }
  let nextOptions;
  if (changes.size) {
    check(options, 'configuration_changed');
    const list = [];
    const providers = providerInfo(dir);
    for (const p of options.profiles) {
      const rest = p.providers.filter((v) => !changes.has(v));
      if (rest.length) list.push({ ...p, providers: rest });
    }
    for (const [vendor, enabled] of changes) {
      if (enabled === null) continue;
      const local = options.profiles.find((p) => p.providers.includes(vendor)) || { endpoint: 'inherit' },
        p = providers.get(vendor);
      check(p?.krill && (!enabled || p.backend || local.endpoint === 'custom'), 'configuration_changed');
      list.push({ ...local, enabled, providers: [vendor] });
    }
    nextOptions = readOptions({ ...options, profiles: list });
  }
  if (dry) return;
  // Reserve all participating SQLite writers before rechecking the local values. The host
  // commands are executed last, with the same readback and compensating writes as the editor.
  const participant = {
    attach(db) {
      if (writes.length) db.query('ATTACH DATABASE ? AS observations').run(settingsPath(dir, 'observations'));
      if (nextOptions) db.query('ATTACH DATABASE ? AS gateway').run(settingsPath(dir, 'threads'));
    },
    commit(db) {
      const fresh = preferences(dir, state.channels.slice().sort());
      check(equivalent(fresh.prefs, prefs) && fresh.revision === revision, 'configuration_changed');
      if (writes.length) {
        db.exec('CREATE TABLE IF NOT EXISTS observations.settings (id TEXT PRIMARY KEY, value TEXT NOT NULL)');
        const set = db.query('INSERT OR REPLACE INTO observations.settings VALUES(?,?)');
        for (const [key, value] of writes) set.run(key, JSON.stringify(value));
      }
      if (nextOptions)
        check(
          db
            .query('UPDATE gateway.settings SET revision=revision+1,value=? WHERE singleton=1 AND revision=?')
            .run(JSON.stringify(nextOptions), revision).changes === 1,
          'configuration_changed',
        );
    },
  };
  workspace(dir, () => true, run, participant)({ action: 'save', revision: view.revision, workspace: to.state });
  const result = read(dir, run);
  check(equivalent({ state: result.state, prefs: result.prefs }, to), 'readback_failed');
}
