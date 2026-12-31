import { test, expect } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { workspace, project } from '../models/workspace.mjs';
import { history } from '../history.mjs';

if (process.env.QUILL_PREVIOUS_PACKAGE)
  test('released KCS data roundtrip through Quill without importing twice', async () => {
    // The old release installs its own browser catalog and rules when loaded by Bun.
    const { KcsCatalog, KcsRules } = globalThis;
    const old = process.env.QUILL_PREVIOUS_PACKAGE;
    const { workspace: previous, project: pack } = await import(join(old, 'models/workspace.mjs'));
    const { history: observe } = await import(join(old, 'history.mjs'));
    const dir = mkdtempSync(join(tmpdir(), 'quill-legacy-'));
    try {
      const file = join(dir, 'kcs', 'observations.sqlite');
      mkdirSync(join(dir, 'kcs'));
      writeFileSync(
        join(dir, 'providers.json'),
        JSON.stringify({ providers: [{ id: 'one', models: ['suite/id'] }] }),
      );
      const api = previous(dir),
        v = api(),
        draft = structuredClone(pack(v));
      draft.icons = [['one', 'provider.svg']];
      draft.pins = ['one/suite/id'];
      draft.templates[0].name = 'Existing family';
      draft.templates[0].rev++;
      draft.history.find(([k]) => k === draft.templates[0].uid)[1].push(draft.templates[0]);
      draft.items[0].skipAuto = true;
      const original = pack(api({ action: 'save', revision: v.revision, workspace: draft }));
      const settings = { paths: false, theme: 'dark', refresh: 60 };
      const oldDB = observe(file);
      oldDB.saveGeneral(settings);
      oldDB.record({
        session: 'token-one',
        provider: 'one',
        writer: 'sample',
        model: 'suite/id',
        seal: 'test',
        time: Date.now(),
      });
      oldDB.close();
      const current = workspace(dir);
      expect(project(current())).toEqual(original);
      const db = history(file);
      expect(db.settings()).toEqual(settings);
      expect(db.restrictions()).toHaveLength(1);
      expect(db.events()).toHaveLength(1);
      db.close();
      const changed = structuredClone(original);
      changed.pins = [];
      current({ action: 'save', revision: current().revision, workspace: changed });
      expect(pack(api())).toEqual(changed);
      const back = observe(file);
      expect(back.settings()).toEqual(settings);
      expect(back.restrictions()).toHaveLength(1);
      expect(back.events()).toHaveLength(1);
      back.close();
    } finally {
      Object.assign(globalThis, { KcsCatalog, KcsRules });
      rmSync(dir, { recursive: true, force: true });
    }
  });
