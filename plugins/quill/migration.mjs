import { Database } from 'bun:sqlite';
import { existsSync, readFileSync, rmSync, linkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { nativeBase } from './rules.mjs';
import { openState, readOptions } from './state.mjs';

// Import once into a separate file, never open the original database for writing.
export function migrate(directory, path, options, upstreamPort) {
  const registry = join(directory, 'plugins.json');
  const plugins = existsSync(registry) ? JSON.parse(readFileSync(registry, 'utf8')).plugins : [];
  const old = plugins?.find((p) =>
    /(?:^|\/|npm:)(?:ezio-)?magpie-superba(?:@[^/]*)?$|\/superba\/?$/.test(p.spec || p),
  );
  if (old && !old.off && !old.disabled) throw Error('Disable magpie-superba before starting Quill');
  if (existsSync(path)) return;
  const previous = join(directory, 'superba', 'threads.sqlite');
  let config = options?.profiles?.length ? options : old?.options || options;
  if (config?.profiles?.some((p) => p.enabled)) config = { autoStart: true, ...config };
  const temp = `${path}.${randomUUID()}`;
  let db, legacy;
  try {
    if (existsSync(previous)) {
      legacy = new Database(previous, { readonly: true });
      const has = (name) => legacy.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
      const saved = has('settings') && legacy.query('SELECT value FROM settings WHERE singleton=1').get();
      if (saved) config = JSON.parse(saved.value);
      db = new Database(temp);
      db.exec(
        'CREATE TABLE bindings(thread TEXT PRIMARY KEY,provider TEXT NOT NULL,key TEXT NOT NULL,base TEXT NOT NULL,ready INTEGER NOT NULL DEFAULT 0)',
      );
      const insert = db.query('INSERT INTO bindings VALUES(?,?,?,?,?)');
      const valid = /^[a-f0-9]{64}$/;
      if (has('bindings'))
        db.transaction(() => {
          for (const b of legacy.query('SELECT * FROM bindings WHERE ready=1').all()) {
            const rule = config?.profiles?.find((r) => r.providers.includes(b.provider));
            if (
              rule &&
              valid.test(b.thread) &&
              valid.test(b.key) &&
              nativeBase(b.base) &&
              (rule.endpoint === 'inherit' || rule.address === b.base)
            )
              insert.run(b.thread, b.provider, b.key, b.base, 1);
          }
        })();
      db.close();
      db = null;
    }
    const state = openState(temp, {}, upstreamPort);
    try {
      state.write(0, readOptions(config, upstreamPort));
    } finally {
      state.close();
    }
    try {
      linkSync(temp, path);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  } finally {
    legacy?.close();
    db?.close();
    rmSync(temp, { force: true });
  }
}
