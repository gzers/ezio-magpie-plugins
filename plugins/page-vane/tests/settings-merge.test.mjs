import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const { rebase, save } = runInNewContext(
  readFileSync(new URL('../page/settings/save-merge.js', import.meta.url), 'utf8') + '\nvaneSettingsSave',
);
function edit() {
  const general = { embedded: { window: '24', showStandaloneShortcut: true }, standalone: { window: '1' } };
  const backdrop = { enabled: false, light: '#eeeeee', dark: '#111111' };
  const nodeDisplay = { limit: 4, sort: 'calls', pins: { client: [], provider: [] } };
  const appearance = { active: 'default', versions: [] };
  const base = {
    generation: 1,
    general,
    backdrop,
    appearance,
    icons: [],
    options: { nodeDisplay, overrides: [] },
  };
  const latest = structuredClone(base);
  latest.generation++;
  const draft = structuredClone({
    generation: 1,
    general,
    appearance,
    options: { overrides: [] },
    display: { backdrop, nodeDisplay: { ...nodeDisplay, pins: { agent: [], provider: [] } } },
  });
  return { base, latest, draft };
}
test('merges general, pins, backdrop and overrides by field without restoring removed artwork', () => {
  const { base, latest, draft } = edit();
  latest.general.embedded.window = '6';
  draft.general.standalone.window = 'all';
  latest.options.nodeDisplay.pins.provider = ['a'];
  draft.display.nodeDisplay.pins.agent = ['b'];
  latest.backdrop.enabled = true;
  draft.display.backdrop.light = '#abcdef';
  latest.options.overrides.push({ role: 'provider', id: 'a', color: '#123456' });
  draft.options.overrides.push({ role: 'client', id: 'a', color: '#000000' });
  const merged = rebase(base, draft, latest);
  expect(merged.display.nodeDisplay.pins).toEqual({ agent: ['b'], provider: ['a'] });
  expect(merged.display.backdrop).toEqual({ enabled: true, light: '#abcdef', dark: '#111111' });
  expect(merged.general.embedded.window).toBe('6');
  expect(merged.general.standalone.window).toBe('all');
  expect(merged.options.overrides).toEqual([...latest.options.overrides, ...draft.options.overrides]);
  base.icons.push({ id: 'a', role: 'agent', aliases: [], digest: 'a' });
  draft.options.overrides[0] = { role: 'client', id: 'a', source: 'local', value: 'local:a' };
  expect(() => rebase(base, draft, latest)).toThrow('其他入口');
});
test('identical persisted revision is acknowledged, divergent revision and same-field edits conflict', () => {
  const { base, latest, draft } = edit();
  const version = { profileId: 'custom', revision: 1, name: 'n', settings: {}, tokens: {} };
  draft.appearance = { active: 'temp', versions: [{ ...version, id: 'temp', bird: 'classic', nodeMotion: {} }] };
  latest.appearance = { active: 'custom:1', versions: [{ ...version, id: 'custom:1' }] };
  expect(rebase(base, draft, latest)).toBeNull();
  latest.appearance.versions[0].bird = 'frog';
  expect(() => rebase(base, draft, latest)).toThrow('其他入口');
  latest.general.embedded.window = '6';
  draft.general.embedded.window = '7d';
  expect(() => rebase(base, draft, latest)).toThrow('其他入口');
});
test('at most one optimistic retry and no reissue on transport failure', async () => {
  for (const status of [409, undefined]) {
    const { base, latest, draft } = edit();
    let writes = 0;
    draft.general.embedded.window = '6';
    const write = async () => {
      writes++;
      throw Object.assign(Error('interrupted'), { status });
    };
    await expect(save(base, draft, write, async () => latest)).rejects.toThrow('interrupted');
    expect(writes).toBe(status ? 2 : 1);
  }
});
