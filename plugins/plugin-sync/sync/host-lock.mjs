import { closeSync, openSync, statSync, unlinkSync } from 'node:fs';
import { lockHandle } from '../runtime/local-service/ownership.mjs';

export async function withHostLock(file, auth, change) {
  const lock = file + '.lock';
  const deadline = performance.now() + 1800;
  const handle = auth ? null : lockHandle(lock);
  try {
    do {
      if (handle) {
        if (handle.tryLock()) return await change();
      } else {
        let owned = false;
        try {
          closeSync(openSync(lock, 'wx', 0o600));
          owned = true;
        } catch (e) {
          if (e.code !== 'EEXIST') throw e;
          // Match the host's ten-second stale age. A live lock stays put.
          try { if (Date.now() - statSync(lock).mtimeMs > 10000) unlinkSync(lock); }
          catch (err) { if (err.code !== 'ENOENT') throw err; }
        }
        if (owned) {
          try { return await change(); } finally { unlinkSync(lock); }
        }
      }
      await Bun.sleep(25);
    } while (performance.now() < deadline);
    throw Error('Magpie 正在更新配置，请稍后重试');
  } finally { handle?.close(); }
}
