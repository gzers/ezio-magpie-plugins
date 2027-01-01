import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';

export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const defaults = { enabled: true, first: true, conflict: true, recovered: true };
const general = { theme: 'system', refresh: 30, paths: true };

// The only stable identifiers in this database are local digests and provider IDs.
// Never persist prompts, titles, the encrypted item, account names or raw session IDs.
export function history(path) {
  const db = new Database(path);
  db.exec(`PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checkpoints (session TEXT PRIMARY KEY, seal TEXT NOT NULL,
      provider TEXT NOT NULL, writer TEXT NOT NULL, model TEXT NOT NULL, at INTEGER NOT NULL,
      changed INTEGER NOT NULL, conflict TEXT, recovered INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, time INTEGER, provider TEXT,
      kind TEXT, number TEXT, detail TEXT, failed INTEGER, transport TEXT, notify INTEGER);
    CREATE TABLE IF NOT EXISTS tests (provider TEXT PRIMARY KEY, stamp TEXT NOT NULL, result TEXT NOT NULL);`);
  const read = (key) => JSON.parse(db.query('SELECT value FROM settings WHERE id=?').get(key)?.value ?? 'null');
  const write = (key, value) =>
    db.query('INSERT OR REPLACE INTO settings VALUES(?,?)').run(key, JSON.stringify(value));
  const alerts = (id) => read('alerts:' + id) ?? defaults;
  const number = (hash) => hash.slice(0, 10).toUpperCase();
  function log(provider, kind, detail, { session, failed, transport, notify } = {}) {
    db.query(
      'INSERT INTO events(time,provider,kind,number,detail,failed,transport,notify) VALUES(?,?,?,?,?,?,?,?)',
    ).run(
      Date.now(),
      provider,
      kind,
      session ? number(session) : '',
      detail,
      Number(!!failed),
      transport || '未知',
      Number(!!notify),
    );
    db.exec('DELETE FROM events WHERE id <= (SELECT max(id)-100 FROM events)');
  }
  function notice(row, kind, detail, transport) {
    const rule = alerts(row.provider);
    log(row.provider, kind, detail, {
      session: row.session,
      transport,
      failed: kind === 'conflict',
      notify: rule.enabled && rule[kind],
    });
  }
  function prune() {
    db.query('DELETE FROM checkpoints WHERE at < ?').run(Date.now() - 30 * 86400000);
    db.exec(
      'DELETE FROM checkpoints WHERE session IN (SELECT session FROM checkpoints ORDER BY at DESC LIMIT -1 OFFSET 1024)',
    );
  }
  const find = (session) => db.query('SELECT * FROM checkpoints WHERE session=?').get(session);
  const record = db.transaction((event) => {
    const { session, time, incoming, seal, provider, writer, model, conflict, transport } = event;
    const old = find(session);
    if (old && time <= old.changed) return;
    if (conflict) {
      if (!old || old.seal !== incoming || old.conflict) return;
      db.query('UPDATE checkpoints SET changed=?,conflict=?,recovered=0 WHERE session=?').run(
        time,
        conflict,
        session,
      );
      notice(old, 'conflict', `尝试切换至 ${conflict} 时被 Magpie 拒绝。请切回原账号或新开对话。`);
      return;
    }
    if (!provider || !writer) return;
    if (old && ((incoming && incoming !== old.seal) || provider !== old.provider || writer !== old.writer)) return;
    if (seal && seal !== old?.seal) {
      db.query(
        'INSERT OR REPLACE INTO checkpoints(session,seal,provider,writer,model,at,changed) VALUES(?,?,?,?,?,?,?)',
      ).run(session, seal, provider, writer, model, time, time);
      prune();
      if (!old) notice(event, 'first', '已生成原生压缩项，后续需要原账号或 Key。', transport);
      else log(provider, 'compact', '已更新原生压缩项。', { session, transport });
    } else if (old && incoming === old.seal) {
      db.query('UPDATE checkpoints SET changed=?,conflict=NULL,recovered=? WHERE session=?').run(
        time,
        old.conflict ? 1 : old.recovered,
        session,
      );
      if (old.conflict) notice(old, 'recovered', '原账号已恢复接续，仍需保留原账号或 Key。', transport);
    }
  });
  return {
    close: () => db.close(),
    find,
    record: record.immediate,
    log,
    alerts,
    preference: (id) => read('check:' + id),
    savePreference: (id, model, mode) => write('check:' + id, { model, mode }),
    // Local UI only. Keep this key outside the synced general settings document.
    railCollapsed: () => read('ui:railCollapsed') === true,
    saveRailCollapsed(value) {
      if (typeof value !== 'boolean') throw Error('invalid_settings');
      write('ui:railCollapsed', value);
    },
    settings: () => read('general') ?? general,
    saveGeneral(data) {
      if (
        !['light', 'dark', 'system'].includes(data.theme) ||
        ![0, 15, 30, 60].includes(data.refresh) ||
        typeof data.paths !== 'boolean'
      )
        throw Error('invalid_settings');
      write('general', { theme: data.theme, refresh: data.refresh, paths: data.paths });
    },
    saveAlerts: db.transaction((ids, data) => {
      const values = {};
      for (const key of Object.keys(defaults)) {
        if (typeof data[key] !== 'boolean') throw Error('invalid_settings');
        values[key] = data[key];
      }
      for (const id of ids) write('alerts:' + id, values);
    }),
    test: (id, stamp) =>
      JSON.parse(
        db.query('SELECT result FROM tests WHERE provider=? AND stamp=?').get(id, stamp)?.result ?? 'null',
      ),
    saveTest(id, stamp, test) {
      db.query('INSERT OR REPLACE INTO tests VALUES(?,?,?)').run(id, stamp, JSON.stringify(test));
    },
    events: () => db.query('SELECT * FROM events ORDER BY id').all(),
    restrictions() {
      prune();
      return db
        .query(
          'SELECT session,provider,model,writer,at,changed,conflict,recovered FROM checkpoints ORDER BY changed DESC',
        )
        .all()
        .map(({ session, writer, ...row }) => ({
          ...row,
          number: number(session),
          account: writer.slice(0, 6).toUpperCase(),
        }));
    },
  };
}
