import { Database } from 'bun:sqlite';
import { profilesOf } from './rules.mjs';

export function readOptions(options, upstreamPort) {
  const { port = 43692, autoStart = false } = options || {};
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === upstreamPort) throw Error('invalid_port');
  if (typeof autoStart !== 'boolean') throw Error('invalid_autostart');
  return { port, autoStart, profiles: profilesOf(options) };
}

export function openBindings(path) {
  const db = new Database(path);
  db.exec(`PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS bindings (
      thread TEXT PRIMARY KEY, provider TEXT NOT NULL, key TEXT NOT NULL, base TEXT NOT NULL, ready INTEGER NOT NULL DEFAULT 0
    );`);
  const get = db.query('SELECT provider, key, base, ready FROM bindings WHERE thread = ?');
  const reserve = db.query(
    'INSERT INTO bindings (thread, provider, key, base) VALUES (?, ?, ?, ?) ON CONFLICT(thread) DO NOTHING',
  );
  const confirm = db.query('UPDATE bindings SET ready = 1 WHERE thread = ?');
  return {
    clearPending: () => db.exec("DELETE FROM bindings WHERE ready=0 AND provider<>''"),
    get: (thread) => get.get(thread),
    reserve(thread, { provider, key, base }) {
      reserve.run(thread, provider, key, base);
      return get.get(thread);
    },
    release: (thread) => db.query('DELETE FROM bindings WHERE thread=? AND ready=0').run(thread),
    confirm: (thread) => confirm.run(thread),
    close: () => db.close(),
  };
}

export function openState(path, legacy, upstreamPort) {
  const db = new Database(path);
  db.exec(`PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS settings (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1), revision INTEGER NOT NULL, value TEXT NOT NULL
    );`);
  const read = db.query('SELECT revision, value FROM settings WHERE singleton = 1');
  const write = db.query(`INSERT INTO settings VALUES (1, 1, ?)
    ON CONFLICT(singleton) DO UPDATE SET revision = revision + 1, value = excluded.value
    WHERE revision = ?`);
  return {
    read() {
      const current = read.get();
      return current
        ? { revision: current.revision, options: JSON.parse(current.value) }
        : { revision: 0, options: readOptions(legacy, upstreamPort) };
    },
    write(revision, options) {
      if ((revision !== 0 && !read.get()) || write.run(JSON.stringify(options), revision).changes !== 1)
        throw Error('configuration_changed');
    },
    close() {
      db.close();
    },
  };
}
