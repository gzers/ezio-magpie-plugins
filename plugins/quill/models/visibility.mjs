import { existsSync, readFileSync, writeFileSync, linkSync, unlinkSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { check, hash, identity, same } from './adapter.mjs';

// A profile with Models alone invokes Magpie's SetModelLists. Never replace a
// user's profiles.json, even briefly. Existing profiles make this path read-only.
function applyList(dir, agent, list, run, live, unchanged) {
  const name = 'quill-' + randomUUID(),
    path = join(dir, 'profiles.json'),
    tmp = join(dir, '.' + name);
  const content = JSON.stringify({ [name]: { models: { [agent]: list } } });
  writeFileSync(tmp, content, { flag: 'wx', mode: 0o600 });
  const file = lstatSync(tmp);
  function ours() {
    try {
      const f = lstatSync(path);
      return f.isFile() && f.dev === file.dev && f.ino === file.ino && readFileSync(path, 'utf8') === content;
    } catch {
      return false;
    }
  }
  try {
    try {
      linkSync(tmp, path);
    } catch {
      throw Error('visibility_locked');
    }
    check(live() && unchanged() && ours(), 'configuration_changed');
    run(['use', name]);
  } finally {
    if (ours()) unlinkSync(path);
    unlinkSync(tmp);
  }
}
const agents = ['codex', 'claude', 'opencode'];
const read = (dir, file) => {
  try {
    return JSON.parse(readFileSync(join(dir, file + '.json'), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw Error('profile_unavailable');
  }
};
const sorted = (v) => [...new Set(v)].sort();
function selection(s, agent) {
  const only = Object.hasOwn(s.pickedModels || {}, agent);
  const list = {
    only,
    hidden: sorted(s.hiddenModels?.[agent] || []),
    picked: sorted(s.pickedModels?.[agent] || []),
    order: s.orderedModels?.[agent] || [],
  };
  if (Object.hasOwn(s.visible || {}, agent)) list.visible = s.visible[agent] || [];
  return list;
}
export function visibility({ directory, view, request, run, live, get, set }) {
  const agent = request.agent;
  check(agents.includes(agent));
  const s = read(directory, 'settings'),
    data = read(directory, 'providers'),
    providers = data.providers || [];
  const list = selection(s, agent),
    field = list.only ? 'picked' : 'hidden';
  const excluded = new Set(s.hiddenModels?.['*'] || []);
  const snapshot = () => hash(JSON.stringify([read(directory, 'settings'), read(directory, 'providers')]));
  const fingerprint = hash(JSON.stringify([s, data]));
  const saved = get(40) || {},
    groups = new Map(saved[agent] || []);
  const hasProfiles = existsSync(join(directory, 'profiles.json'));
  const blocked = !run || hasProfiles || (list.only && list.hidden.length > 0);
  const revision = hash(
    JSON.stringify([
      agent,
      list,
      saved,
      blocked,
      [...excluded],
      s.disabledModels,
      providers.map((p) => [
        p.id,
        p.models,
        p.family,
        p.onlyAgents,
        p.noModels,
        p.hiddenApiModels,
        p.off,
        p.unlisted,
        p.hideGrouped,
        p.rules,
        p.modelRules,
      ]),
    ]),
  );
  const ids = new Set(list[field]),
    hidden = (id) => (list.only ? !ids.has(id) : ids.has(id));
  const hide = (id, on) => (on !== list.only ? ids.add(id) : ids.delete(id));
  const rows = new Map(view.models.map((m) => [identity(m), m]));
  const reasons = new Map(),
    restricted = new Set(),
    pending = [];
  for (const c of view.channels) {
    const p = providers.find((p) => p.id === c.id),
      own = view.models.filter((m) => m.vendor === c.id);
    const outside =
      (list.visible &&
        !list.visible.some((n) => [p?.family, c.id].some((x) => x && x.toLowerCase() === n.toLowerCase()))) ||
      (p?.onlyAgents?.length && !p.onlyAgents.includes(agent));
    const reason = c.off
      ? 'stopped'
      : !own.length
        ? 'empty'
        : outside ||
            blocked ||
            !p ||
            p.unlisted ||
            p.hideGrouped ||
            p.rules?.length ||
            p.modelRules?.length ||
            own.some((m) => m.disabled || excluded.has(identity(m)))
          ? 'locked'
          : null;
    if (reason) reasons.set(c.id, reason);
    if (outside || p?.unlisted) own.forEach((m) => restricted.add(identity(m)));
    for (const m of own) if (m.disabled || excluded.has(identity(m))) restricted.add(identity(m));
    const group = groups.get(c.id);
    if (group) {
      // External edits win. Never re-hide a model explicitly restored in Magpie.
      if (group.only !== list.only || group.known.some((id) => !hidden(id))) {
        groups.delete(c.id);
        continue;
      }
      if (!reason) for (const m of own) if (!group.known.includes(identity(m))) pending.push(m);
    }
  }
  const state = () => ({
    revision,
    agent,
    hasProfiles,
    channels: [...groups.keys()],
    reasons: [...reasons],
    pending: pending.length,
    exceptions: [...rows]
      .filter(([id, m]) => restricted.has(id) || (hidden(id) && !groups.get(m.vendor)?.owned.includes(id)))
      .map(([id]) => id),
  });
  if (request.action === 'visibility') return state();
  check(live(), 'retired');
  check(request.listRevision === revision, 'configuration_changed');
  check(!blocked, 'visibility_locked');
  const { channel, keys, hide: off } = request;
  const before = structuredClone(saved[agent] || []);
  const changes = new Set();
  if (request.action === 'visibilityRefresh') {
    if (!pending.length) return state();
    for (const m of pending) {
      const id = identity(m),
        g = groups.get(m.vendor);
      g.known.push(id);
      if (!hidden(id)) {
        g.owned.push(id);
        hide(id, true);
        changes.add(id);
      }
    }
  } else if (request.action === 'visibilityUndo') {
    const last = get(41);
    check(last && last.agent === agent && last.revision === revision, 'configuration_changed');
    for (const id of last.changes) {
      check(rows.has(id) && !reasons.has(rows.get(id).vendor), 'visibility_locked');
      hide(id, !hidden(id));
    }
    groups.clear();
    for (const [id, g] of last.before) groups.set(id, g);
  } else {
    check(typeof off === 'boolean');
    if (channel != null) {
      const all = view.models.filter((m) => m.vendor === channel).map(identity);
      check(all.length && !reasons.has(channel) && groups.has(channel) !== off, 'visibility_locked');
      if (off) groups.set(channel, { only: list.only, known: all, owned: all.filter((id) => !hidden(id)) });
      for (const id of groups.get(channel).owned) {
        if (hidden(id) !== off) {
          hide(id, off);
          changes.add(id);
        }
      }
      if (!off) groups.delete(channel);
    } else {
      check(Array.isArray(keys) && keys.length > 0 && keys.length <= rows.size);
      for (const id of new Set(keys)) {
        const m = rows.get(id);
        check(
          m &&
            !reasons.has(m.vendor) &&
            !groups.has(m.vendor) &&
            m.overrides.state !== '禁用' &&
            hidden(id) !== off,
          'visibility_locked',
        );
        changes.add(id);
        hide(id, off);
      }
    }
  }
  const next = { ...list, [field]: sorted(ids) };
  if (!same(list, next)) {
    let failure;
    try {
      applyList(directory, agent, next, run, live, () => snapshot() === fingerprint);
    } catch (e) {
      failure = e;
    }
    const now = selection(read(directory, 'settings'), agent);
    if (!same(now, next)) throw failure || Error('readback_failed');
  } else check(snapshot() === fingerprint, 'configuration_changed');

  set(40, { ...saved, [agent]: [...groups] });
  const result = visibility({ directory, view, request: { action: 'visibility', agent }, run, live, get, set });
  set(
    41,
    request.action === 'visibilityApply'
      ? { agent, before, changes: [...changes], revision: result.revision }
      : null,
  );
  return result;
}
