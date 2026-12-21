import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConfiguration, flatOptions, hash } from '../configuration/data.mjs';
import { createToolController } from '../configuration/tools.mjs';
import { createBackup, loadBackup, restoreBackup, validateState } from '../configuration/backup.mjs';
import { browserConfig, settingsEndpoint } from '../configuration/browser.mjs';
import { zipSync } from '../configuration/vendor/zip.mjs';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGOIOrD2PwgzwBgAYDILGbSTeagAAAAASUVORK5CYII=';
const pixel = 'data:image/png;base64,' + png;
const sample = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="6"/></svg>';
const faded = sample.replace('r="6"', 'r="3"');
const inline = { format: 'vane-icon-library', version: 1, assets: [
  { role: 'agent', id: 'my-icon', name: 'Agent artwork', dataUrl: pixel },
  { role: 'provider', id: 'my-icon', name: 'Provider artwork', dataUrl: pixel },
], bindings: [
  { role: 'agent', nodeId: 'codex', iconId: 'my-icon' },
  { role: 'provider', nodeId: 'codex', iconId: 'my-icon' },
  { role: 'provider', nodeId: 'demo-2', iconId: 'my-icon' },
] };

async function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'vane-config-test-'));
  const gateway = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const path = new URL(req.url).pathname;
    if (path.endsWith('/accounts')) return Response.json({ data: [] });
    if (path.endsWith('/snapshot')) return Response.json({ cursor: 'demo:1', routes: [] });
    if (path.endsWith('/requests')) return Response.json({ total: 0, rows: [], calls: 0 });
    return new Response(null, { status: 404 });
  } });
  try {
    const directory = join(root, 'one');
    mkdirSync(directory);
    writeFileSync(join(directory, 'providers.json'), JSON.stringify({ providers: [
      { id: 'codex', chat: 'https://example.invalid' }, { id: 'demo-2', chat: 'https://example.invalid' },
    ] }));
    const storage = createConfiguration(directory);
    const tools = createToolController({ storage, directory, gateway: gateway.url });
    await run({ root, storage, call: (name, args = {}) => tools[name].execute(args, {}) });
  } finally { gateway.stop(true); rmSync(root, { recursive: true, force: true }); }
}

test('imports shared images by role, keeps conflicts, removes bindings with colour retained', () => fixture(async ({ storage, call }) => {
  const before = storage.read();
  const preview = await call('icons_apply', { manifest: inline, dry_run: true });
  expect(preview.result).toMatchObject({ added: 2, bound: 3 });
  expect(storage.read()).toEqual(before);
  const first = await call('icons_apply', { manifest: inline });
  expect(first.result).toMatchObject({ added: 2, bound: 3 });
  expect(storage.read().iconLibrary[0].digest).toBe(storage.read().iconLibrary[1].digest);
  const again = await call('icons_apply', { manifest: inline });
  expect(again.result).toMatchObject({ reused: 2, bound: 0, kept: 3 });
  expect(again.generation).toBe(first.generation);
  await call('binding_set', { role: 'provider', node_id: 'codex', patch: { url: 'https://example.invalid/fixture.png', color: '#123456' } });
  expect((await call('icons_apply', { manifest: inline })).result.bindings[1].status).toBe('conflict');
  expect((await call('icons_apply', { manifest: inline, overwrite: true })).result.bindings[1].status).toBe('bound');
  await call('icon_rename', { role: 'provider', icon_id: 'my-icon', name: 'Renamed' });
  expect((await call('icon_remove', { role: 'provider', icon_id: 'my-icon' })).result.removed).toBe(false);
  await call('icon_remove', { role: 'provider', icon_id: 'my-icon', unbind: true });
  expect(await call('bindings_list')).toEqual([
    { role: 'agent', nodeId: 'codex', iconId: 'local:my-icon' }, { role: 'provider', nodeId: 'codex', color: '#123456' },
  ]);
}));

test('rejects corrupt images, traversal, conflicting revisions and damaged ZIP without mutating files', () => fixture(async ({ storage, root, call }) => {
  const initial = storage.read();
  const damaged = Buffer.from(png, 'base64'); damaged[48] ^= 1;
  await expect(call('icons_apply', { manifest: { ...inline, assets: [{ ...inline.assets[0], dataUrl: `data:image/png;base64,${damaged.toString('base64')}` }] } })).rejects.toThrow();
  const file = join(root, 'manifest.json');
  writeFileSync(file, JSON.stringify({ ...inline, assets: [{ ...inline.assets[0], dataUrl: undefined, path: '../fixture.png' }] }));
  await expect(call('icons_apply', { file })).rejects.toThrow();
  expect(() => loadBackup(zipSync({ '../bad': new Uint8Array([1]) }))).toThrow();
  expect(() => call('appearance_save', { id: 'look', patch: { effect: { name: 'broken.svg', svg: '<svg>' } } })).toThrow();
  expect(storage.read()).toEqual(initial);
  call('appearance_save', { id: 'look', patch: { name: 'One' } });
  expect(() => call('appearance_save', { id: 'look', base_revision: 2, patch: { name: 'Two' } })).toThrow('最新修订');
  expect(() => storage.update(0, () => { throw Error('not called'); })).toThrow('其他入口');
}));

test('round trips two themes, version history, independent displays and an unbound icon through a full ZIP', () => fixture(async ({ storage, root, call }) => {
  await call('icons_apply', { manifest: { ...inline, bindings: [inline.bindings[1]] } });
  const template = { name: 'test.svg', svg: sample, lightSvg: faded, response: { movement: 'drift', speedWeight: .6, maxSpeed: 1.5 } };
  call('appearance_save', { id: 'look', patch: { settings: { theme: 'light', motionScale: 2.75 }, effect: template } });
  call('appearance_save', { id: 'look', base_revision: 1, patch: { settings: { theme: 'dark' }, effect: { svg: faded } } });
  call('appearance_activate', { scope: 'embedded', id: 'look', revision: 1 });
  call('appearance_activate', { scope: 'standalone', id: 'look', revision: 2 });
  call('settings_update', { scope: 'standalone', patch: { window: 'all', backdrop: { enabled: false } } });
  const expected = storage.read();
  const zip = createBackup(storage);
  const unpacked = loadBackup(zip);
  expect(unpacked.resources.size).toBe(3);
  const target = createConfiguration(join(root, 'two'));
  target.update(0, (state, addBlob) => restoreBackup(state, addBlob, unpacked));
  const reopened = createConfiguration(join(root, 'two'));
  expect(reopened.read()).toEqual({ ...expected, generation: 1 });
  expect(flatOptions(reopened.read(), 'embedded')).toMatchObject({ theme: 'light', motionScale: 2.75, window: '24' });
  expect(flatOptions(reopened.read(), 'standalone')).toMatchObject({ theme: 'dark', window: 'all' });
  expect(browserConfig(reopened, 'standalone').appearance.versions[0].effect).toEqual(template);
  const info = call('backup_export');
  expect(hash(readFileSync(info.file))).toBe(info.sha256);
  expect(call('backup_restore', { file: info.file, dry_run: true }).result).toMatchObject({ profiles: 1, icons: 2, bindings: 1 });
}));

test('migrates legacy options and pins before considering cleanup on restart', () => fixture(async ({ root }) => {
  const dir = join(root, 'migration');
  const old = { theme: 'dark', window: '7d', nodeDisplay: { pins: { client: ['codex'], provider: [] } },
    overrides: [{ role: 'provider', id: 'demo-2', source: 'url', value: 'https://example.invalid/icon', color: '#123456' }] };
  let cleaned = false;
  const storage = createConfiguration(dir, { source: () => ({ source: 'previous', value: old }), clear: () => { cleaned = true; } });
  expect(flatOptions(storage.read(), 'embedded')).toMatchObject({ theme: 'dark', window: '7d', nodeDisplay: { pins: { client: ['codex'] } } });
  await storage.cleanupMigration(validateState);
  expect(cleaned).toBe(false);
  const marker = join(storage.folder, 'migration.json');
  const original = JSON.parse(readFileSync(marker, 'utf8'));
  writeFileSync(marker, JSON.stringify({ ...original, process: -1 }));
  await storage.cleanupMigration(validateState);
  expect(cleaned).toBe(true);
}));


test('browser saves local icon references, and partial legacy JSON preserves omitted fields', () => fixture(async ({ storage, call }) => {
  await call('icons_apply', { manifest: inline });
  await call('settings_update', { scope: 'embedded', patch: { showStandaloneShortcut: false, nodeDisplay: { sort: 'recent', pins: { agent: ['codex'] } } } });
  await call('settings_update', { scope: 'standalone', patch: { nodeDisplay: { limit: 6, pins: { provider: ['demo-2','codex'] } }, backdrop: { dark: '#112244' } } });
  const before = storage.read();
  const url = new URL('http://localhost/api/config?scope=standalone');
  const req = new Request(url, { method: 'POST', body: JSON.stringify({ generation: before.generation,
    display: { general: { window: '1' } }, options: flatOptions(before, 'standalone'), appearance: { active: 'builtin-stars', versions: [] } }) });
  const response = await settingsEndpoint({ key: 'api/config', req, url, storage });
  expect(response.status).toBe(200);
  expect(storage.read().bindings).toEqual(before.bindings);
  const legacy = loadBackup(Buffer.from('{"window":"7d"}'));
  const afterSave = storage.read();
  storage.update(afterSave.generation, (state, add) => restoreBackup(state, add, legacy));
  const actual = storage.read();
  expect(actual.displays).toEqual({
    embedded: { ...afterSave.displays.embedded, general: { ...afterSave.displays.embedded.general, window: '7d' } },
    standalone: { ...afterSave.displays.standalone, general: { ...afterSave.displays.standalone.general, window: '7d' } },
  });
  expect(actual.bindings).toEqual(before.bindings);
  expect(actual.iconLibrary).toEqual(before.iconLibrary);
}));

test('derives and shares portable main colors, migrates old icons and respects manual overrides', () => fixture(async ({ storage, call, root }) => {
  const assets = ['red.png','red.jpg','red.webp','transparent.png','neutral.png'].map((file, i) => ({
    role: 'provider', id: `color-${i}`, name: file,
    dataUrl: `data:image/${file.endsWith('jpg') ? 'jpeg' : file.split('.').pop()};base64,${readFileSync(new URL(`./fixtures/icon-colors/${file}`, import.meta.url)).toString('base64')}`,
  }));
  const manifest = { format: 'vane-icon-library', version: 1, assets, bindings: [{role:'provider', nodeId:'codex', iconId:'color-0'}, {role:'provider',nodeId:'demo-2',iconId:'color-0'}] };
  const before = storage.read();
  const preview = await call('icons_apply', { manifest, dry_run: true });
  expect(preview.result.assets[0].mainColor).toBe('#e74028');
  expect(storage.read()).toEqual(before);
  await call('icons_apply', { manifest });
  const rows = await call('icons_list', { role: 'provider', source: 'custom' });
  expect(rows.map(row => row.mainColor)).toEqual(['#e74028','#e83f28','#e74129','#14aa5a',null]);
  expect(rows[0].bindings).toBe(2);
  await call('binding_set', { role:'provider',node_id:'codex',patch:{color:'#123456'} });
  await call('icons_apply', { manifest: { ...manifest, assets: [{...assets[3],id:'color-0'}], bindings: [] }, overwrite:true });
  expect((await call('icons_list',{role:'provider',source:'custom'}))[0].mainColor).toBe('#14aa5a');
  expect((await call('bindings_list',{role:'provider',node_id:'codex'}))[0].color).toBe('#123456');
  await call('binding_set',{role:'provider',node_id:'codex',patch:{color:null}});
  expect((await call('bindings_list',{role:'provider',node_id:'codex'}))[0].color).toBeUndefined();
  storage.update(undefined,state=>{delete state.iconLibrary[0].mainColor});
  await call('icons_list',{role:'provider',source:'custom'});
  expect(storage.read().iconLibrary[0].mainColor).toBe('#14aa5a');
  const backup=loadBackup(createBackup(storage));
  const restored=createConfiguration(join(root,'color-restore'));
  restored.update(undefined,(state,addBlob)=>restoreBackup(state,addBlob,backup));
  expect(restored.read().iconLibrary).toEqual(storage.read().iconLibrary);
}));

test('changes one appearance part atomically and preserves both displays and legacy revisions', () => fixture(async ({ storage, root, call }) => {
  await call('icons_apply', { manifest: inline });
  await call('appearance_save', { id: 'existing', patch: { name: 'Existing', settings: { theme: 'dark' }, effect: { name: 'pair.svg', svg: sample, lightSvg: faded } } });
  await call('appearance_activate', { id: 'existing', revision: 1, scope: 'embedded' });
  await call('appearance_activate', { id: 'existing', revision: 1, scope: 'standalone' });
  const backupBefore = loadBackup(createBackup(storage));
  const before = storage.read();
  const pick = { id: 'spirit', scope: 'standalone', category: 'bird', generation: before.generation };
  expect((await call('appearance_part_apply', { ...pick, dry_run: true })).result.active).toEqual({ profileId: 'existing', revision: 2 });
  expect(storage.read()).toEqual(before);
  await call('appearance_part_apply', pick);
  await call('appearance_part_apply', { id: 'prism', scope: 'standalone', category: 'nodes' });
  await call('appearance_part_apply', { id: 'builtin-stars', scope: 'standalone', category: 'background' });
  expect(await call('appearance_get', { id: 'existing', revision: 1 })).toMatchObject({ schemaVersion: 1, effect: { svg: sample, lightSvg: faded } });
  expect(await call('appearance_get', { id: 'existing', revision: 4 })).toMatchObject({ schemaVersion: 2, bird: 'spirit', nodes: 'prism', settings: { theme: 'dark' } });
  expect(browserConfig(storage, 'embedded').appearance.active).toBe('existing:1');
  expect(browserConfig(storage, 'standalone').appearance.active).toBe('existing:4');
  const snapshot = storage.read();
  expect(snapshot.schemaVersion).toBe(3);
  expect(snapshot.iconLibrary).toEqual(before.iconLibrary);
  expect(snapshot.bindings).toEqual(before.bindings);
  expect(() => storage.update(snapshot.generation, () => { throw Error('failed'); })).toThrow('failed');
  expect(() => call('appearance_part_apply', { id: 'unknown', scope: 'standalone', category: 'nodes' })).toThrow();
  expect(storage.read()).toEqual(snapshot);
  const replica = createConfiguration(join(root, 'two'));
  replica.update(undefined, (state, addBlob) => restoreBackup(state, addBlob, loadBackup(createBackup(storage))));
  expect(replica.read().appearance).toEqual(snapshot.appearance);
  expect(replica.read().bindings).toEqual(snapshot.bindings);
  expect(replica.read().displays).toEqual(snapshot.displays);
  replica.update(undefined, (state, addBlob) => restoreBackup(state, addBlob, backupBefore));
  expect(replica.read().appearance).toEqual(before.appearance);
  expect(replica.read().displays).toEqual(before.displays);
}));

test('Battleworld is a separate background and does not replace the default or the other display', () => fixture(async ({ root, storage, call }) => {
  const id = 'builtin-battleworld';
  const look = await call('appearance_export', {id, revision: 1});
  expect(look).toMatchObject({name:'漫威', bird:'avengers', effect:{name:'斗界.svg'}});
  expect((await call('appearance_schema')).parts.backgrounds[id]).toBe('斗界');
  await call('appearance_activate', {id, revision:1, scope:'standalone'});
  expect(storage.read().displays.embedded.active.profileId).toBe('default');
  const { active } = (await call('appearance_part_apply', {category:'background', id, scope:'embedded'})).result;
  const split = await call('appearance_export', {id:active.profileId});
  expect(split.effect).toEqual(look.effect);
  expect(split.bird || 'classic').toBe('classic');
  const target = createConfiguration(join(root, 'roundtrip'));
  target.update(undefined, (state, add) => restoreBackup(state, add, loadBackup(createBackup(storage))));
  expect(browserConfig(target, 'standalone', true).appearance.active).toBe(id);
  expect(browserConfig(target, 'embedded', true).appearance.versions[0].effect).toEqual(look.effect);
}));

test('the Avengers preset and all four emblems agree across the schema, CLI and backup', () => fixture(async ({ root, storage, call }) => {
  const { schema, parts } = await call('appearance_schema');
  const actions = ['assemble', 'fantastic', 'mutant', 'doom'];
  expect(parts.figures.avengers).toEqual(actions);
  expect(schema.properties.bird.enum).toContain('avengers');
  const fields = schema.properties.poseBindings.properties.avengers.properties;
  for (const key of ['idle', 'arrival', 'dispatch', 'retry', 'output', 'success', 'failure', 'cancel', 'dropped']) {
    expect(fields[key].enum).toEqual(['fixed', ...actions]);
  }
  expect(fields.base.enum).toEqual(actions);
  expect(fields.idleActions.items.enum).toEqual(actions);
  const { active } = (await call('appearance_part_apply', { category: 'bird', id: 'avengers', scope: 'embedded' })).result;
  const id = active.profileId;
  const poseBindings = { avengers: { base: 'mutant', output: 'assemble', retry: 'doom', idleActions: ['fantastic'], switchMode: 'natural' } };
  await call('appearance_save', { id, base_revision: active.revision, patch: { poseBindings } });
  await call('appearance_activate', { id, revision: 2, scope: 'standalone' });
  const profile = await call('appearance_export', { id, revision: 2 });
  expect(profile).toMatchObject({ schemaVersion: 2, bird: 'avengers', poseBindings });
  const target = createConfiguration(join(root, 'restored'));
  target.update(undefined, (state, add) => restoreBackup(state, add, loadBackup(createBackup(storage))));
  expect(browserConfig(target, 'standalone', true).appearance.versions[0]).toMatchObject({ bird: 'avengers', poseBindings });
  expect(() => call('appearance_save', { id, base_revision: 2, patch: { poseBindings: { avengers: { idle: 'glide' } } } })).toThrow();
}));

test('new pose behavior round-trips via appearance files, CLI, revision activation and ZIP', () => fixture(async ({ root, storage, call }) => {
  const legacy = { arrival: 'frog', output: 'frog-laugh', success: 'frog-guard' };
  const rules = { ...legacy, fullResult: false, busyActions: false, autonomy: true, frequency: 'high', idleActions: [] };
  await call('appearance_save', { id: 'pose', patch: { bird: 'frog', poseBindings: { frog: legacy } } });
  await call('appearance_save', { id: 'pose', base_revision: 1, patch: { poseBindings: { frog: rules } } });
  const file = await call('appearance_get', { id: 'pose', revision: 2 });
  expect(file.poseBindings.frog).toEqual(rules);
  const path = join(root, 'appearance.json');
  writeFileSync(path, JSON.stringify(file));
  await call('appearance_save', { id: 'imported', file: path });
  expect((await call('appearance_get', { id: 'imported', revision: 1 })).poseBindings.frog).toEqual(rules);
  expect((await call('appearance_get', { id: 'pose', revision: 1 })).poseBindings.frog).toEqual(legacy);
  await call('appearance_activate', { id: 'pose', revision: 1, scope: 'embedded' });
  await call('appearance_activate', { id: 'pose', revision: 2, scope: 'standalone' });
  const restored = createConfiguration(join(root, 'pose-roundtrip'));
  restored.update(undefined, (state, add) => restoreBackup(state, add, loadBackup(createBackup(storage))));
  expect(browserConfig(restored, 'embedded', true).appearance.versions[0].poseBindings.frog).toEqual(legacy);
  expect(browserConfig(restored, 'standalone', true).appearance.versions[0].poseBindings.frog).toEqual(rules);
  for (const patch of [{ idleActions: ['frog','frog'] }, { idleActions: ['sheet'] }, { frequency: 'fast' }, { busyActions: 'no' },
    { switchMode: 'later' }, { switchMode: false }, { switchMode: 'natural', fullResult: true }]) {
    expect(() => call('appearance_save', { id: 'pose', base_revision: 2, patch: { poseBindings: { frog: patch } } })).toThrow();
  }
  const poseBindings = { frog: { ...legacy, switchMode: 'natural' }, classic: { switchMode: 'instant' }, paper: { switchMode: 'complete' } };
  await call('appearance_save', { id: 'pose', base_revision: 2, patch: { poseBindings } });
  const selected = await call('appearance_get', { id: 'pose', revision: 3 });
  expect(selected.poseBindings).toEqual(poseBindings);
  writeFileSync(path, JSON.stringify(selected));
  await call('appearance_save', { id: 'switched', file: path });
  expect((await call('appearance_get', { id: 'switched', revision: 1 })).poseBindings).toEqual(poseBindings);
  await call('appearance_activate', { id: 'pose', revision: 3, scope: 'embedded' });
  const upgraded = createConfiguration(join(root, 'switch-roundtrip'));
  upgraded.update(undefined, (state, add) => restoreBackup(state, add, loadBackup(createBackup(storage))));
  expect(browserConfig(upgraded, 'embedded', true).appearance.versions[0].poseBindings).toEqual(poseBindings);
  expect(browserConfig(upgraded, 'standalone', true).appearance.versions[0].poseBindings.frog).toEqual(rules);
}));
