import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { workspace } from '../models/workspace.mjs';
import { snapshot } from '../models/sync.mjs';

function fixture(real = false) {
  const home = mkdtempSync(join(tmpdir(), 'quill-visibility-')),
    dir = join(home, 'magpie');
  mkdirSync(dir);
  const write = (file, data) => writeFileSync(join(dir, file + '.json'), JSON.stringify(data));
  const read = (file) => JSON.parse(readFileSync(join(dir, file + '.json'), 'utf8'));
  const providers = [
    { id: 'p', family: 'work', models: ['a', 'b', 'c', 'd', 'sub/e'] },
    { id: 'q', models: ['a'] },
  ].map((p) => ({ ...p, baseAPI: 'responses', responses: 'http://127.0.0.1:1/v1', key: 'synthetic' }));
  write('providers', { providers });
  write('settings', {
    visible: { codex: ['work', 'q', 'group/example'] },
    orderedModels: { codex: ['q/a', 'p/a'] },
    hiddenModels: { codex: ['p/b', 'q/a'], claude: ['p/c'] },
    pickedModels: { opencode: ['p/a', 'q/a'] },
  });
  function run(args) {
    if (real)
      return execFileSync(process.env.QUILL_TEST_MAGPIE, args, {
        env: {
          HOME: home,
          PATH: '/bin:/usr/bin',
          XDG_CONFIG_HOME: home,
          XDG_DATA_HOME: home,
          XDG_CACHE_HOME: home,
          CODEX_HOME: join(home, 'codex'),
          MAGPIE_NO_ACCOUNTS: '1',
          MAGPIE_ADDR: '127.0.0.1:1',
          HTTPS_PROXY: 'http://127.0.0.1:1',
        },
        cwd: home,
        timeout: 10000,
        encoding: 'utf8',
      });
    expect(args[0]).toBe('use');
    const obj = read('profiles')[args[1]];
    expect(Object.keys(obj)).toEqual(['models']);
    const s = read('settings');
    for (const [a, l] of Object.entries(obj.models)) {
      if (l.only) s.pickedModels[a] = l.picked;
      else s.hiddenModels[a] = l.hidden;
    }
    write('settings', s);
  }
  const query = workspace(dir, () => true, run);
  const list = (agent = 'codex') => query({ action: 'visibility', agent });
  const change = (params, agent = 'codex', v = list(agent)) =>
    query({ agent, action: 'visibilityApply', listRevision: v.revision, ...params });
  return {
    dir,
    write,
    read,
    run,
    list,
    change,
    providers,
    done: () => rmSync(home, { recursive: true, force: true }),
  };
}
for (const real of process.env.QUILL_TEST_MAGPIE ? [false, true] : [false])
  test(
    'client visibility: identity, new models, channel exceptions and revisions ' + (real ? 'Magpie' : 'fixture'),
    () => {
      const { dir, write, read, run, list, change, providers, done } = fixture(real);
      try {
        const before = snapshot(dir).documents;
        expect(list().exceptions).toEqual(['p/b', 'q/a']);
        const hidden = change({ channel: 'p', hide: true });
        expect(hidden.channels).toEqual(['p']);
        expect(read('settings').hiddenModels.codex).toEqual(['p/a', 'p/b', 'p/c', 'p/d', 'p/sub/e', 'q/a']);
        if (real) expect(run(['models', 'codex'])).not.toContain('p/sub/e');
        providers[0].models.push('next');
        write('providers', { providers });
        expect(list().pending).toBe(1);
        change({ action: 'visibilityRefresh' });
        expect(read('settings').hiddenModels.codex).toContain('p/next');
        change({ channel: 'p', hide: false });
        expect(read('settings').hiddenModels.codex).toEqual(['p/b', 'q/a']);
        if (real) expect(run(['models', 'codex'])).toContain('p/sub/e');
        expect(list('claude').exceptions).toEqual(['p/c']);
        expect(read('settings').visible.codex).toEqual(['work', 'q', 'group/example']);
        expect(read('settings').orderedModels.codex).toEqual(['q/a', 'p/a']);
        change({ keys: ['p/sub/e', 'p/a'], hide: true });
        change({ action: 'visibilityUndo' });
        expect(list().exceptions).toEqual(['p/b', 'q/a']);
        change({ keys: ['p/sub/e'], hide: false }, 'opencode');
        expect(read('settings').pickedModels.opencode).toEqual(['p/a', 'p/sub/e', 'q/a']);
        expect(() => change({ action: 'visibilityUndo' }, 'codex', hidden)).toThrow('configuration_changed');
        expect(existsSync(join(dir, 'profiles.json'))).toBe(false);
        providers[0].models.pop();
        write('providers', { providers });
        expect(snapshot(dir).documents).toEqual(before);
      } finally {
        done();
      }
    },
    30000,
  );
test('client visibility: existing profiles, global list exclusions, disabled channels and stale undo are protected', () => {
  const { dir, write, read, list, change, providers, done } = fixture();
  try {
    const saved = change({ keys: ['p/a'], hide: true });
    const s = read('settings');
    s.hiddenModels.codex.push('p/d');
    write('settings', s);
    expect(() => change({ action: 'visibilityUndo' }, 'codex', saved)).toThrow('configuration_changed');
    write('profiles', { personal: {} });
    expect(() => change({ channel: 'p', hide: true })).toThrow('visibility_locked');
    expect(read('profiles')).toEqual({ personal: {} });
    rmSync(join(dir, 'profiles.json'));
    s.hiddenModels['*'] = ['p/sub/e'];
    write('settings', s);
    providers[1].off = true;
    write('providers', { providers });
    expect(list().reasons).toEqual([
      ['p', 'locked'],
      ['q', 'stopped'],
    ]);
    expect(() => change({ keys: ['q/a'], hide: false })).toThrow('visibility_locked');
    expect(read('settings')).toEqual(s);
  } finally {
    done();
  }
});
