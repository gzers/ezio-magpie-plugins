'use strict';
// Shared editor and service rules. A binding is a snapshot of a saved version, never a live draft.
globalThis.KcsRules = (() => {
  const copy = (x) => structuredClone(x);
  const words = (s) =>
    s
      .toLowerCase()
      .split(/[^\p{L}\d]+/u)
      .filter(Boolean);
  const parts = (s) => s.split(/[,，\s]+/).filter(Boolean);
  const contains = (tokens, part) => {
    const sequence = words(part);
    return sequence.length > 0 && tokens.some((_, i) => sequence.every((v, j) => tokens[i + j] === v));
  };
  // Group and family order are independent of matching priority and saved revisions.
  const versionOf = (m) =>
    m.id
      .split('/')
      .at(-1)
      .match(/(?:^|[-_])v?(\d+(?:[.-]\d+)*)(?=$|[-_])/i)?.[1]
      ?.replaceAll('-', '.') || '';
  const numeric = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  function sortModels(items, ordered, pins, nameOf) {
    const ranks = new Map(ordered.map((t, i) => [t.uid, i]));
    const rank = (m) => ranks.get(m.binding?.uid) ?? ordered.length;
    return [...items].sort((a, b) => {
      if (pins.has(a) || pins.has(b)) return Number(pins.has(b)) - Number(pins.has(a));
      if (nameOf) return numeric.compare(nameOf(a), nameOf(b));
      const diff = rank(a) - rank(b);
      if (diff || rank(a) === ordered.length) return diff;
      const av = versionOf(a),
        bv = versionOf(b);
      return av && bv ? numeric.compare(bv, av) : Number(!!bv) - Number(!!av);
    });
  }
  function matches(m, r) {
    if (r.vendors.length && !r.vendors.includes(m.vendor)) return false;
    if (r.exact && r.exact !== m.id) return false;
    const leaf = m.id.split('/').at(-1),
      tokens = words(leaf);
    if (r.family && !contains(tokens, r.family)) return false;
    if (r.version) {
      const version = r.version.toLowerCase().split(/[.-]/),
        family = words(r.family || '');
      const start = tokens.findIndex(
        (word, i) => /^\d+$/.test(word) && family.every((x, k) => tokens[i - family.length + k] === x),
      );
      // A family wildcard accepts both the base version and its minor releases.
      const wildcard = version.at(-1) === 'x';
      const prefix = wildcard ? version.slice(0, -1) : version;
      if (start < 0 || !prefix.length || !prefix.every((v, i) => tokens[start + i] === v)) return false;
      if (!wildcard && /^\d+$/.test(tokens[start + prefix.length])) return false;
    }
    return parts(r.include).every((w) => contains(tokens, w)) && !parts(r.exclude).some((w) => contains(tokens, w));
  }
  const rule = () => ({ vendors: [], family: '', version: '', include: '', exclude: '', exact: '' });
  const template = (name, patch = {}, filter = {}, conditions = []) => ({
    name,
    group: filter.family || 'custom',
    patch,
    rule: { ...rule(), ...filter },
    conditions,
    priority: 100,
    enabled: !!Object.keys(filter).length,
  });
  const condition = (filter, patch) => ({ rule: { ...rule(), ...filter }, patch });
  const defaults = () => [
    ...['Astra', 'Sol', 'Terra'].map((name) =>
      template(
        'GPT ' + name,
        {},
        {
          family: 'gpt',
          version: '6.x',
          include: name.toLowerCase(),
          exclude: ['astra', 'sol', 'terra'].filter((x) => x !== name.toLowerCase()).join(','),
        },
      ),
    ),
    ...['Opus', 'Sonnet'].map((name) =>
      template('Claude ' + name, {}, { family: 'claude', include: name.toLowerCase() }),
    ),
    ...['Flash', 'Pro'].map((name) =>
      template(
        'DeepSeek ' + name,
        {},
        { family: 'deepseek', include: name.toLowerCase(), exclude: name === 'Flash' ? 'pro' : 'flash' },
      ),
    ),
    ...['GLM', 'Kimi', 'Qwen'].map((name) => ({
      ...template(name, {}, { family: name.toLowerCase() }),
      group: 'local',
    })),
  ];
  function validRule(r) {
    if (r.version && !/^\d+(?:[.-]\d+)*(?:[.-]x)?$/i.test(r.version)) return KcsCatalog.errors.version;
    if (parts(r.include).some((x) => parts(r.exclude).some((y) => y.toLowerCase() === x.toLowerCase())))
      return KcsCatalog.errors.include;
    if (!r.vendors.length && !r.family && !r.include && !r.exact && !r.version) return KcsCatalog.errors.rule;
  }
  function validate(t) {
    if (!t.name.trim()) return KcsCatalog.errors.name;
    if (!Number.isSafeInteger(t.priority) || t.priority < 0 || t.priority > 999) return KcsCatalog.errors.priority;
    if (t.enabled && validRule(t.rule)) return validRule(t.rule);
    for (const [index, entry] of [{ patch: t.patch }, ...t.conditions].entries()) {
      const p = entry.patch,
        prefix = index ? '条件 ' + index + ' · ' : '';
      if (index && validRule(entry.rule)) return prefix + validRule(entry.rule);
      if (!Object.keys(p).length && index) return prefix + KcsCatalog.errors.field;
      for (const [k, v] of Object.entries(p)) {
        if (v === '' || v == null || (typeof v === 'number' && (!Number.isFinite(v) || v < 0)))
          return prefix + KcsCatalog.errors.check;
        if (['context', 'output'].includes(k) && (!Number.isSafeInteger(v) || v < 1))
          return prefix + KcsCatalog.errors.positive;
      }
      if (p.name && /\{|\}/.test(p.name.replace(/\{(name|id|channel)\}/g, '')))
        return prefix + '名称变量仅支持 {name}、{id}、{channel}';
      const rates = ['priceIn', 'priceOut', 'priceRead', 'priceWrite'].filter((k) => Object.hasOwn(p, k));
      if (rates.length && rates.length !== 4) return prefix + KcsCatalog.errors.prices;
      if (p.output > p.context) return prefix + KcsCatalog.errors.maxTokens;
      if (
        p.defaultEffort &&
        p.defaultEffort !== '跟随模型' &&
        p.effort &&
        !p.effort.split(',').includes(p.defaultEffort)
      )
        return prefix + KcsCatalog.errors.defaultEffort;
      if (p.requestTier && p.requestTier !== '关闭' && p.tier && p.tier !== '标准')
        return prefix + KcsCatalog.errors.acceleration;
      if (p.ultra && p.fast === false) return prefix + KcsCatalog.errors.depends;
    }
  }
  function issue(a) {
    if (a.requestTier && a.requestTier !== '关闭' && a.tier && a.tier !== '标准')
      return KcsCatalog.errors.exclusive;
    return a.context && a.output > a.context
      ? KcsCatalog.errors.maxTokens
      : a.ultra && !a.fast
        ? KcsCatalog.errors.depends
        : (a.tier === 'Fast' && !a.fast) || (a.tier === 'Ultrafast' && !a.ultra)
          ? KcsCatalog.errors.unavailableTier
          : a.defaultEffort && a.defaultEffort !== '跟随模型' && !a.effort.split(',').includes(a.defaultEffort)
            ? KcsCatalog.errors.defaultEffort
            : '';
  }
  function inherited(m, b = m.binding) {
    return { ...m.base, ...b?.patch };
  }
  function source(m, key, b = m.binding) {
    return !Object.hasOwn(b?.patch || {}, key)
      ? key === 'requestTier'
        ? 'Quill 默认'
        : 'Magpie'
      : (b.origins[key] || '模板') + ' · ' + b.name + ' v' + b.rev;
  }
  function resolve(
    m,
    all,
    { manual, powerBlock = '', force = false, detach = false, declare = false, provider, reset = false } = {},
  ) {
    const before = m.binding,
      old = { ...inherited(m), ...m.overrides };
    const keep = (reason, conflict = false) => ({
      m,
      reason,
      conflict,
      binding: before,
      changed: false,
      delta: [],
      before: old,
      after: old,
      overrides: m.overrides,
    });
    if (m.disabled) return keep('渠道已停用或模型已隐藏');
    const ranked = all.filter((t) => t.enabled && matches(m, t.rule)).sort((a, b) => b.priority - a.priority);
    if (!manual && !detach && !reset && (before?.manual || m.skipAuto))
      return keep(m.skipAuto ? '已暂停自动关联' : '已手动指定 ' + before.name);
    if (!manual && !detach && ranked[0] && ranked[1]?.priority === ranked[0].priority)
      return keep(
        '同级冲突 · ' +
          ranked
            .filter((t) => t.priority === ranked[0].priority)
            .map((t) => t.name)
            .join('、'),
        true,
      );
    const t = detach ? null : manual || ranked[0];
    if (!t && !detach && !reset) return keep(before ? '未命中，保留原版本' : '未命中');
    const patch = { ...t?.patch },
      origins = {},
      skipped = [];
    for (const [i, entry] of (t?.conditions || []).entries())
      if (matches(m, entry.rule)) {
        for (const [key, v] of Object.entries(entry.patch)) {
          if (origins[key] && patch[key] !== v)
            return keep('条件冲突 · ' + origins[key] + ' 与条件 ' + (i + 1), true);
          patch[key] = v;
          origins[key] = '条件 ' + (i + 1);
        }
      }
    if (patch.ultra && patch.fast === false) return keep(KcsCatalog.errors.depends, true);
    if (t?.holdRequestTier && !manual) {
      delete patch.requestTier;
      if (before?.patch?.requestTier) patch.requestTier = before.patch.requestTier;
      skipped.push('requestTier');
    }
    if (patch.name)
      patch.name = patch.name.replace(
        /\{(name|id|channel)\}/g,
        (_, k) => ({ id: m.id, name: m.base.name, channel: provider })[k],
      );
    for (const k of Object.keys(patch))
      if ((k === 'state' && !manual) || (['fast', 'ultra'].includes(k) && !declare)) {
        delete patch[k];
        skipped.push(k);
      }
    if (patch.api && m.apis && (m.apis.length < 2 || !m.apis.includes(patch.api)))
      return keep('渠道不支持该协议覆盖', true);
    if (m.complexPrice && Object.keys(patch).some((k) => k.startsWith('price')))
      return keep('保留 Magpie 阶梯价格', true);
    const overrides = { ...m.overrides },
      locked = Object.keys(patch).filter((k) => Object.hasOwn(overrides, k));
    if (force && manual) for (const k of locked) delete overrides[k];
    const binding = t ? { uid: t.uid, rev: t.rev, name: t.name, manual: !!manual, patch, origins } : null;
    const after = { ...m.base, ...patch, ...overrides };
    if (
      after.requestTier &&
      after.requestTier !== '关闭' &&
      (!m.requestEligible || m.tierStale || !['Responses', '未知'].includes(after.api) || after.state === '禁用')
    )
      return keep('该模型无法使用 Quill 请求速度', true);
    const problem = issue(after);
    if (problem) return keep(problem, true);
    const delta = Object.keys(old).filter(
      (k) =>
        old[k] !== after[k] ||
        before?.patch[k] !== patch[k] ||
        Object.hasOwn(m.overrides, k) !== Object.hasOwn(overrides, k),
    );
    if (powerBlock && delta.includes('state')) return keep(powerBlock + '，保留原配置', true);
    const reason = t
      ? (manual ? '手动指定' : '优先级 ' + t.priority) + ' · ' + t.name + ' v' + t.rev
      : detach
        ? '解除关联'
        : '恢复自动匹配';
    return {
      m,
      binding,
      before: old,
      after,
      overrides,
      skipped,
      locked: force ? [] : locked,
      delta,
      reason,
      skipAuto: detach,
      changed: !!(
        delta.length ||
        JSON.stringify(before || null) !== JSON.stringify(binding) ||
        !!m.skipAuto !== detach
      ),
    };
  }
  return {
    copy,
    template,
    condition,
    defaults,
    matches,
    validate,
    resolve,
    source,
    inherited,
    issue,
    versionOf,
    sortModels,
  };
})();
