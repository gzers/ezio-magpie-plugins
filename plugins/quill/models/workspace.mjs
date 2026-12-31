import { visibility } from './visibility.mjs';
import '../page/messages.js';
import '../page/template-rules.js';
import { updateTiers } from './request-tier.mjs';
import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import { mkdirSync, existsSync } from 'node:fs';
import {
  commands,
  addableId,
  normalize,
  identity,
  hash,
  load,
  runner,
  check,
  validId,
  checkFields,
  same,
  baseFields,
} from './adapter.mjs';
const rules = globalThis.KcsRules;
const groups = ['gpt', 'claude', 'deepseek', 'local', 'custom'];
const schema = () => {
  const templates = rules.defaults().map((t, i) => ({ ...t, uid: i + 1, rev: 1 }));
  return {
    templates,
    history: templates.map((t) => [t.uid, [t]]),
    groups: [...groups],
    items: [],
    channels: [],
    icons: [],
    pins: [],
  };
};
const compact = (m) => ({
  vendor: m.vendor,
  id: m.id,
  binding: m.binding || null,
  overrides: m.overrides,
  skipAuto: !!m.skipAuto,
});
const effective = (m) => normalize({ ...m.binding?.patch, ...m.overrides });
const sortBy = (rows, ids, fn) => {
  const index = new Map(ids.map((id, i) => [id, i]));
  rows.sort((a, b) => (index.get(fn(a)) ?? Infinity) - (index.get(fn(b)) ?? Infinity));
};
const revision = (value) => hash(JSON.stringify(value));
const keyed = (items) => new Map(items.map((m) => [identity(m), m]));
export const project = (state) => ({
  templates: state.templates,
  groups: state.groups,
  history: state.history,
  items: state.models.map(compact),
  channels: state.channels.map((c) => c.id),
  icons: state.icons,
  pins: state.pins,
});
function hydrate(view, saved) {
  const prior = keyed(saved.items);
  for (const m of view.models) {
    const old = prior.get(identity(m));
    m.binding = old?.binding || null;
    m.skipAuto = !!old?.skipAuto;
    if (!old) continue;
    // Ownership ends when a field is edited or reset in Magpie.
    for (const [key, written] of Object.entries(old.binding?.patch || {})) {
      if (Object.hasOwn(old.overrides, key)) continue;
      if (m.overrides[key] === normalize({ [key]: written })[key]) delete m.overrides[key];
      else if (m.overrides[key] === undefined) {
        delete m.binding.patch[key];
        m.skipAuto = true;
      }
    }
    for (const key of Object.keys(old.overrides))
      if (m.overrides[key] === undefined && Object.hasOwn(m.binding?.patch || {}, key)) {
        delete m.binding.patch[key];
        m.skipAuto = true;
      }
  }
  sortBy(view.models, saved.items.map(identity), identity);
  sortBy(view.channels, saved.channels, (c) => c.id);
  return { ...saved, ...view, icons: saved.icons.filter(([id]) => view.channels.some((c) => c.id === id)) };
}
export function validateTemplate(t) {
  check(
    Number.isSafeInteger(t.uid) &&
      t.uid > 0 &&
      Number.isSafeInteger(t.rev) &&
      t.rev > 0 &&
      groups.includes(t.group) &&
      typeof t.enabled === 'boolean' &&
      typeof t.name === 'string' &&
      t.name.length <= 180,
  );
  check(Array.isArray(t.conditions) && t.conditions.length <= 100);
  for (const { rule, patch } of [t, ...t.conditions]) {
    check(
      ['version', 'family', 'include', 'exclude', 'exact'].every(
        (k) => typeof rule[k] === 'string' && rule[k].length <= 500,
      ) &&
        Array.isArray(rule.vendors) &&
        rule.vendors.every(validId),
    );
    checkFields(patch, true);
  }
  check(!rules.validate(t), 'invalid_template');
}
function validate(next, view) {
  for (const [ids, required] of [
    [next.groups, groups],
    [next.channels, view.channels.map((c) => c.id)],
    [next.items.map(identity), view.models.map(identity)],
  ])
    check(
      ids.length === required.length &&
        new Set(ids).size === required.length &&
        required.every((x) => ids.includes(x)),
    );
  check(next.templates.length <= 500 && new Set(next.templates.map((t) => t.uid)).size === next.templates.length);
  next.templates.forEach(validateTemplate);
  for (const [id, versions] of next.history) {
    check(Number.isSafeInteger(id) && Array.isArray(versions));
    for (const t of versions) {
      validateTemplate(t);
      check(t.uid === id);
    }
  }
  check(next.pins.every((id) => typeof id === 'string'));
  for (const [id, pick] of next.icons)
    check(
      next.channels.includes(id) &&
        typeof pick === 'string' &&
        pick.length <= 2900000 &&
        (/^[\w-]+(?:\/[\w-]+)*\.svg$/.test(pick) ||
          /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(pick)),
    );
}
export function actions(view, next) {
  validate(next, view);
  const current = keyed(view.models),
    edits = [];
  for (const entry of next.items) {
    const m = current.get(identity(entry));
    check(m.vendor === entry.vendor && m.id === entry.id);
    if (same(compact(m), entry)) continue;
    checkFields(Object.fromEntries(Object.entries(entry.overrides).filter(([k, v]) => v !== m.overrides[k])));
    const b = entry.binding;
    if (b) {
      check(
        typeof b.name === 'string' &&
          Number.isSafeInteger(b.uid) &&
          Number.isSafeInteger(b.rev) &&
          typeof b.origins === 'object',
      );
      checkFields(b.patch);
    }
    const before = effective(m),
      after = effective(entry);
    const a = { ...m.base, ...after };
    check(!rules.issue(a), 'invalid_combination');
    const ops = commands(m, before, after);
    if (before.requestTier !== after.requestTier && after.requestTier && after.requestTier !== '关闭')
      check(
        m.requestEligible &&
          !m.tierStale &&
          !m.disabled &&
          a.state !== '禁用' &&
          (!a.api || ['Responses', '未知'].includes(a.api)),
        'tier_unavailable',
      );
    if (ops.length || before.requestTier !== after.requestTier) edits.push({ m, before, after, ops });
  }
  return edits;
}
const safeLoad = (dir) => load(dir);
function execute(dir, run, edits, live) {
  const applied = [];
  try {
    for (const e of edits) {
      if (!e.ops.length) continue;
      check(run, 'host_unavailable');
      check(live(), 'retired');
      const fresh = safeLoad(dir).models.find((x) => identity(x) === identity(e.m));
      check(
        fresh && !fresh.disabled && sameFields(fresh.overrides, { ...e.before, requestTier: undefined }),
        'configuration_changed',
      );
      for (const args of e.ops) {
        check(live(), 'retired');
        try {
          run(args);
        } catch (error) {
          error.model = identity(e.m);
          error.operation = args[1];
          throw error;
        }
        applied.push({ e, args });
      }
      const got = safeLoad(dir).models.find((x) => identity(x) === identity(e.m));
      check(got && sameFields(got.overrides, { ...e.after, requestTier: undefined }), 'readback_failed');
    }
  } catch (error) {
    // Revert only fields still equal to our own writes, never an intervening user change.
    let partial = false;
    for (const e of new Set(applied.reverse().map((x) => x.e))) {
      try {
        const now = safeLoad(dir).models.find((x) => identity(x) === identity(e.m)).overrides,
          reset = { ...now };
        for (const key of Object.keys({ ...e.after, ...e.before }))
          if (key !== 'requestTier' && e.before[key] !== e.after[key] && now[key] === e.after[key]) {
            if (e.before[key] === undefined) delete reset[key];
            else reset[key] = e.before[key];
          }
        for (const args of commands(e.m, now, reset)) run(args);
        check(sameFields(safeLoad(dir).models.find((x) => identity(x) === identity(e.m)).overrides, reset));
      } catch {
        partial = true;
      }
    }
    if (partial) throw Error('partial_write');
    throw error;
  }
}
const sameFields = (a, b) => Object.keys({ ...a, ...b }).every((k) => a[k] === b[k]);
export function workspace(directory, live = () => true, run = runner(directory), participant) {
  const dir = join(directory, 'kcs'),
    file = join(dir, 'models.sqlite');
  function handle(request = {}) {
    const action = request.action || 'list',
      write = [
        'visibilityApply',
        'visibilityUndo',
        'visibilityRefresh',
        'save',
        'add',
        'apply',
        'undo',
        'rematch',
        'sort',
      ].includes(action);
    if (write) {
      check(live(), 'retired');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    let db;
    try {
      if (write || existsSync(file)) {
        db = new Database(file, write ? { create: true } : { readonly: true });
        db.exec('PRAGMA busy_timeout=3500');
        if (write) participant?.attach(db);
        if (write) db.exec('CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY, content TEXT NOT NULL)');
      }
      const transaction = () => {
        const get = (id) => {
          const row = db?.query('SELECT content FROM workspace WHERE id=?').get(id);
          return row && JSON.parse(row.content);
        };
        const set = (id, v) => db.query('INSERT OR REPLACE INTO workspace VALUES (?,?)').run(id, JSON.stringify(v));
        const read = () => {
          const raw = safeLoad(directory),
            tiers = keyed(get(3) || []);
          for (const model of raw.models) {
            const r = tiers.get(identity(model));
            if (r) model.overrides.requestTier = r.tier;
            model.tierStale = !!r && r.tier !== '关闭' && r.endpoint !== model.tierEndpoint;
          }
          const view = hydrate(raw, get(1) || schema());
          delete view.items;
          view.writable = !!run;
          view.revision = revision({ ...view, channels: view.channels.map(({ vane, ...c }) => c) });
          view.iconRevision = revision(view.channels.map((c) => c.vane));
          return view;
        };
        const view = read();
        if (action === 'list') return view;
        if (['visibility', 'visibilityApply', 'visibilityUndo', 'visibilityRefresh'].includes(action))
          return visibility({ directory, view, request, run, live, get, set });
        if (write) check(request.revision === view.revision, 'configuration_changed');
        let next = project(view),
          undoTiers;
        if (action === 'save') next = request.workspace;
        else if (action === 'undo') {
          const last = get(2);
          check(last && last.revision === view.revision, 'configuration_changed');
          next = last.previous;
          undoTiers = last.tiers;
          if (last.auto)
            for (const item of next.items) if (last.auto.includes(identity(item))) item.skipAuto = true;
        } else if (action === 'add') {
          const p = view.channels.find((x) => x.id === request.vendor),
            id = request.id;
          check(p?.add && addableId(id) && run);
          const raw = load(directory)
            .models.filter((x) => x.vendor === p.id)
            .map((x) => x.id);
          check(!raw.includes(id) && raw.every(addableId) && read().revision === view.revision);
          check(live(), 'retired');
          run(['provider', 'models', p.id, '+' + id]);
          const result = read();
          check(
            [...raw, id].every((n) => result.models.some((m) => m.id === n && m.vendor === p.id)),
            'readback_failed',
          );
          return result;
        } else if (action === 'sort' || action === 'previewOrder') {
          const ids = request.ids;
          check(
            Array.isArray(ids) &&
              new Set(ids).size === ids.length &&
              ids.every((id) => next.items.some((m) => identity(m) === id)),
          );
          const map = keyed(next.items);
          let n = 0;
          next.items = next.items.map((m) => (ids.includes(identity(m)) ? map.get(ids[n++]) : m));
          if (action === 'previewOrder')
            return { revision: view.revision, order: next.items.map(identity), scope: 'KCS' };
        } else {
          check(['apply', 'preview', 'rematch'].includes(action));
          const batch = request.changes || [];
          const targets = new Set();
          const conflicts = [];
          if (action === 'rematch' || request.match) {
            for (const m of view.models) {
              const r = rules.resolve(m, view.templates, {
                provider: view.channels.find((c) => c.id === m.vendor).name,
              });
              if (r.conflict) conflicts.push(identity(m));
              if (r.changed) {
                const item = next.items.find((x) => identity(x) === identity(m));
                item.binding = r.binding;
                item.skipAuto = false;
                targets.add(identity(m));
              }
            }
          } else
            for (const change of batch) {
              const item = next.items.find((m) => m.id === change.id && m.vendor === change.vendor);
              check(item && !targets.has(identity(item)));
              targets.add(identity(item));
              item.overrides = { ...item.overrides };
              for (const [k, v] of Object.entries(change.fields)) {
                check(['magpie', 'hook'].includes(KcsCatalog.fields[k]?.scope));
                if (v === null) delete item.overrides[k];
                else item.overrides[k] = v;
              }
            }
          if (action === 'preview')
            return {
              revision: view.revision,
              conflicts,
              targets: [...targets],
              changes: actions(view, next).map(({ m, before, after }) => ({ model: identity(m), before, after })),
            };
        }
        const edits = actions(view, next),
          previous = project(view);
        check(live(), 'retired');
        participant?.commit(db, view);
        if (same(previous, next)) return view;
        set(1, next);
        const tiers = get(3) || [];
        if (edits.some((e) => e.before.requestTier !== e.after.requestTier))
          set(3, undoTiers ?? updateTiers(tiers, edits));
        execute(directory, run, edits, live);
        const result = read();
        const auto =
          action === 'rematch' || request.match
            ? next.items.filter((x, i) => !same(x.binding, previous.items[i].binding)).map(identity)
            : null;
        set(2, { revision: result.revision, previous, auto, tiers });
        return result;
      };
      return write ? db.transaction(transaction).immediate() : transaction();
    } finally {
      db?.close();
    }
  }
  return handle;
}
