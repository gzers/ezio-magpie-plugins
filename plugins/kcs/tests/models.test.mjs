import { test, expect, afterEach } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workspace } from '../models/workspace.mjs';
import { hash, load, commands } from '../models/adapter.mjs';
import { tools } from '../models/tools.mjs';
const id = 'suite/gpt-6.3-astra',
  dirs = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'kcs-models-'));
  dirs.push(dir);
  const rows = ['left', 'right'].map((n, i) => ({
    id: n,
    models: [id],
    contexts: i ? { [id]: 120000 } : {},
    key: 'never-return-this',
    responses: 'https://example.invalid',
  }));
  const save = () => writeFileSync(join(dir, 'providers.json'), JSON.stringify({ providers: rows }));
  save();
  const calls = [];
  const run = (args) => {
    calls.push(args);
    const [_, op, k, option, value] = args,
      p = rows.find((p) => p.id === k.split('/')[0]);
    if (op === 'models') p.models.push(option.slice(1));
    else if (op === 'spec' && option === '--context') {
      if (value === 'auto') delete p.contexts[id];
      else p.contexts[id] = Number(value);
    } else throw Error('host_rejected');
    save();
  };
  const q = workspace(dir, () => true, run);
  return { q, dir, rows, save, calls, run };
}
const changes = (n, vendor = 'left') => [{ vendor, id, fields: { context: n } }];
const view = (v) => ({
  items: v.models.map((m) => ({
    id: m.id,
    vendor: m.vendor,
    binding: m.binding,
    overrides: m.overrides,
    skipAuto: m.skipAuto,
  })),
  channels: v.channels.map((c) => c.id),
  icons: v.icons,
  pins: v.pins,
  templates: v.templates,
  groups: v.groups,
  history: v.history,
});
test('preview, full identity, stale revision, rollback and undo', async () => {
  const { q, rows, calls, dir, save } = setup(),
    revision = q().revision;
  const preview = q({ action: 'preview', changes: changes(512000) });
  expect(preview.targets).toEqual(['left/' + id]);
  expect(calls).toHaveLength(0);
  const cli = tools(dir, 'http://localhost');
  expect(Object.keys(cli)).toHaveLength(6);
  expect(await cli.models_list.execute({})).not.toContain('never-return-this');
  expect(() =>
    q({
      action: 'apply',
      revision,
      changes: [...changes(512000), { vendor: 'right', id, fields: { name: 'reject' } }],
    }),
  ).toThrow('host_rejected');
  expect(rows[0].contexts).toEqual({});
  const applied = q({ action: 'apply', revision, changes: changes(512000) });
  expect(rows[1].contexts[id]).toBe(120000);
  expect(rows[0].contexts[id]).toBe(512000);
  expect(() => q({ action: 'apply', revision, changes: changes(180000) })).toThrow('configuration_changed');
  q({ action: 'undo', revision: applied.revision });
  expect(rows[0].contexts).toEqual({});
  rows[0].contexts[id] = 560000;
  save();
  expect(() => q({ action: 'undo', revision: q().revision })).toThrow('configuration_changed');
});
test('template protects manual fields, detects conflict, persists order, pausing after undo', () => {
  const { q, rows, calls } = setup(),
    v = q(),
    s = view(v);
  s.templates[0].patch = { context: 250000 };
  s.channels.reverse();
  const saved = q({ action: 'save', revision: v.revision, workspace: s });
  expect(saved.channels[0].id).toBe('right');
  expect(calls).toHaveLength(0);
  const applied = q({ action: 'rematch', revision: saved.revision });
  expect(rows.map((r) => r.contexts[id])).toEqual([250000, 120000]);
  expect(applied.models[0].overrides).toEqual({});
  const repeated = q({ action: 'rematch', revision: applied.revision });
  expect(calls).toHaveLength(1);
  const reverted = q({ action: 'undo', revision: repeated.revision });
  expect(reverted.models.every((m) => m.skipAuto)).toBe(true);
  expect(q({ action: 'preview', match: true }).targets).toEqual([]);
  const m = { ...v.models[0], skipAuto: false },
    t = s.templates[0],
    rules = globalThis.KcsRules;
  expect(rules.resolve(m, [t, { ...t, uid: 25 }]).conflict).toBe(true);
  expect(rules.matches({ ...m, id: 'gpt-6.20-astra' }, { ...t.rule, version: '6.2' })).toBe(false);
});
test('external reset pauses auto-apply and external manual value wins', () => {
  const { q, rows, save } = setup(),
    v = q(),
    s = view(v);
  s.templates[0].patch = { context: 250000 };
  q({ action: 'save', revision: v.revision, workspace: s });
  q({ action: 'rematch', revision: q().revision });
  rows[0].contexts[id] = 380000;
  save();
  expect(q().models[0].overrides.context).toBe(380000);
  delete rows[0].contexts[id];
  save();
  expect(q().models[0].skipAuto).toBe(true);
});
test('add uses a single additive command, reserved and implicit lists are protected', () => {
  const { q, rows, save, calls } = setup(),
    add = (id) => q({ action: 'add', revision: q().revision, vendor: 'left', id });
  for (const key of ['all', 'none', 'best', '+all', '*', 'x,y', '--reset']) expect(() => add(key)).toThrow();
  add('suite/new');
  expect(calls).toEqual([['provider', 'models', 'left', '+suite/new']]);
  expect(rows[0].models).toEqual([id, 'suite/new']);
  rows[0].models = [];
  save();
  expect(() => add('extra')).toThrow();
});
test('exact Vane bindings, local image integrity, removed channel and catalog flags', () => {
  const { dir, rows, save } = setup(),
    blob = Buffer.from('logo'),
    digest = hash(blob),
    folder = join(dir, 'vane', 'blobs', 'sha256');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, digest), blob);
  writeFileSync(join(dir, 'plugins.json'), JSON.stringify({ plugins: [{ spec: 'npm:magpie-vane' }] }));
  writeFileSync(
    join(dir, 'vane', 'config.json'),
    JSON.stringify({
      schemaVersion: 3,
      iconLibrary: [{ id: 'pic', role: 'provider', digest, mime: 'image/png' }],
      bindings: [
        { nodeId: 'left', role: 'provider', iconId: 'local:pic' },
        { nodeId: 'right', role: 'provider', iconId: 'provider:openai' },
      ],
    }),
  );
  writeFileSync(
    join(dir, 'magpie-desktop-models.json'),
    JSON.stringify({ models: [{ slug: 'left/' + id, service_tiers: [{ id: 'priority' }, { id: 'ultrafast' }] }] }),
  );
  const v = load(dir);
  expect(v.channels[0].vane).toStartWith('data:image/png');
  expect(v.channels[1].vane).toBe('provider:openai');
  expect(v.models.map((m) => m.base.ultra)).toEqual([true, false]);
  writeFileSync(join(folder, digest), 'oops');
  expect(load(dir).channels[0].vane).toBeNull();
  rows.shift();
  save();
  expect(load(dir).channels).toHaveLength(1);
});
test('standard and enabled reset host overrides, protect unsupported metadata', () => {
  const m = setup().q().models[0];
  expect(commands(m, { state: '禁用', tier: 'Fast' }, { state: '可见', tier: '标准' }).map((a) => a[1])).toEqual([
    'tier',
    'enable',
  ]);
  expect(commands(m, {}, { state: '可见', tier: '标准' })).toEqual([]);
  expect(() => commands(m, {}, { api: 'Responses' })).toThrow('unsupported_api');
  expect(() => commands(m, {}, { priceIn: 1 })).toThrow('price_group');
  expect(() => commands(m, {}, { name: '--reset' })).toThrow();
  expect(() => commands({ ...m, disabled: true }, {}, { context: 20 })).toThrow('inactive_model');
});

test('Vane storage projection follows provider-only updates, preserves local choice, falls back on disable', async () => {
  const { dir, q } = setup(),
    reg = join(dir, 'plugins.json');
  writeFileSync(reg, JSON.stringify({ plugins: [{ spec: 'npm:magpie-vane@0.5.4' }] }));
  // Vane holds a database handle for its lifetime. Exit its isolated writer before
  // removing this test profile, including on Windows where open files cannot be removed.
  const assign = (iconId) => {
    const result = Bun.spawnSync(
      [
        process.execPath,
        '-e',
        `
      import { createConfiguration } from '../../page-vane/configuration/data.mjs';
      const vane = createConfiguration(process.env.FIXTURE_DIR);
      vane.read();
      vane.update(undefined, s => {
        const iconId = process.env.FIXTURE_ICON;
        s.bindings = [
          { role: 'provider', nodeId: 'left', iconId },
          { role: 'agent', nodeId: 'right', iconId },
        ];
      });
    `,
      ],
      { cwd: import.meta.dir, env: { ...process.env, FIXTURE_DIR: dir, FIXTURE_ICON: iconId } },
    );
    expect(result.exitCode).toBe(0);
  };
  assign('provider:google');
  const v = q(),
    s = view(v);
  expect(v.channels.map((c) => c.vane)).toEqual(['provider:google', null]);
  s.icons = [['left', 'library/claude-color.svg']];
  q({ action: 'save', revision: v.revision, workspace: s });
  assign('provider:anthropic');
  const newest = q();
  expect(newest.channels[0].vane).toBe('provider:anthropic');
  expect(newest.icons).toEqual(s.icons);
  writeFileSync(reg, JSON.stringify({ plugins: [{ spec: 'npm:magpie-vane', off: true }] }));
  expect(q().channels[0].vane).toBeNull();
});
test('request tiers retain failed and downgraded attempts without crediting another provider', async () => {
  const { speeds } = await import('../models/tools.mjs');
  const rows = [
    { tier_asked: 'priority', tier_sent: 'priority', tier_served: 'usual' },
    { tier_asked: 'ultrafast', tier_sent: 'ultrafast', status: 403 },
    { tier_asked: 'priority', handed_on: true },
    { tier_served: 'usual' },
    { tier_asked: 'ultrafast', tier_served: 'ultrafast', provider: 'right' },
    { tier_asked: 'ultrafast', tier_sent: 'ultrafast', tier_served: 'ultrafast' },
    { model: 'gpt-6.3-astra', tier_served: 'priority' },
  ].map((r) => ({ provider: 'left', model: id, ...r }));
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => Response.json({ rows }) });
  try {
    const a = await speeds(server.url, 'left', id);
    expect(a).toHaveLength(5);
    expect(a[0].served).toBe('usual');
    expect(a[0].asked).toBe('priority');
    expect(a[1].failed).toBe(true);
    expect(a[1].served).toBeNull();
    expect(a[2].handed).toBe(true);
    expect(a[3].asked).toBeNull();
    expect(a[4].served).toBe('ultrafast');
  } finally {
    server.stop(true);
  }
});
test('model order preview, stable template ranking, numeric versions, pinned and scoped undo', () => {
  const { q, calls } = setup(),
    ids = ['right/' + id, 'left/' + id],
    v = q();
  expect(q({ action: 'previewOrder', ids }).order).toEqual(ids);
  expect(q().revision).toBe(v.revision);
  const sorted = q({ action: 'sort', ids, revision: v.revision });
  expect(sorted.models.map((m) => m.vendor)).toEqual(['right', 'left']);
  expect(q({ action: 'undo', revision: sorted.revision }).models[0].vendor).toBe('left');
  expect(calls).toEqual([]);
  const rows = ['gpt-6.9-astra', 'gpt-6.10-astra', 'gpt-7-zenith', 'custom'].map((id, i) => ({
    id,
    binding: i < 3 ? { uid: i === 2 ? 11 : 1 } : null,
  }));
  expect(
    globalThis.KcsRules.sortModels(rows, [{ uid: 11 }, { uid: 1 }], new Set([rows[3]])).map((m) => m.id),
  ).toEqual(['custom', 'gpt-7-zenith', 'gpt-6.10-astra', 'gpt-6.9-astra']);
});
import { plan, commit, snapshot } from '../models/sync.mjs';
test('template-only restore keeps manual values and cannot change host fields on rematch', () => {
  const { dir, run, q, calls } = setup(),
    { templates, models } = snapshot(dir, run).documents;
  const t = templates.data.templates[0];
  t.rev++;
  t.patch = { context: 88000 };
  templates.data.history[0][1].push(t);
  for (const row of templates.data.items)
    row.binding = { uid: t.uid, rev: t.rev, name: t.name, manual: false, patch: t.patch, origins: {} };
  const p = plan(dir, [templates], run);
  commit(dir, p.before, p.after, false, run);
  q({ action: 'rematch', revision: q().revision });
  expect(calls).toHaveLength(0);
  expect(snapshot(dir, run).documents.models).toEqual(models);
  for (const m of models.data.items) m.values.context = 88000;
  const pair = plan(dir, [models, templates], run);
  expect(pair.details.models.join()).toContain('冲突');
  commit(dir, pair.before, pair.after, false, run);
  expect(q().models.map((m) => m.overrides.context || m.binding.patch.context)).toEqual([88000, 120000]);
});
test('a rejected model command rolls back the earlier field and attached preferences', () => {
  const { dir, run, rows } = setup(),
    initial = snapshot(dir, run),
    { general, models } = structuredClone(initial.documents);
  general.data.general.theme = 'dark';
  models.data.items[0].values.context = 91000;
  models.data.items[1].values.name = 'reject';
  const p = plan(dir, [general, models], run);
  expect(() => commit(dir, p.before, p.after, false, run)).toThrow('host_rejected');
  expect(rows[0].contexts).toEqual({});
  expect(snapshot(dir, run).documents).toEqual(initial.documents);
});
test('invalid versions, unsupported speed, hidden channels and non-local image data', () => {
  const { dir, rows, save, run } = setup();
  rows[1].off = true;
  save();
  const { models, icons } = snapshot(dir, run).documents;
  expect(() => plan(dir, [{ ...models, version: 5 }], run)).toThrow();
  icons.data.channels[0].icon = 'https://example.invalid/logo';
  expect(() => plan(dir, [icons], run)).toThrow();
  models.data.items[0].values.tier = 'Fast';
  models.data.items[1].values.state = '禁用';
  const p = plan(dir, [models], run);
  expect(p.details.models.filter((x) => x.startsWith('不支持'))).toHaveLength(2);
  expect(p.before).toEqual(p.after);
});
