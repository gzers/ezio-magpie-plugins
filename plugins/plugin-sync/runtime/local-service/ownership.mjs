import { closeSync, openSync, mkdirSync, realpathSync } from 'node:fs';
import { dlopen, ptr } from 'bun:ffi';

let native;
export function lockHandle(file) {
  if (process.platform === 'win32') {
    native ??= dlopen('kernel32.dll', {
      CreateFileW: { args: ['ptr','u32','u32','ptr','u32','u32','ptr'], returns: 'i64' },
      LockFileEx: { args: ['i64','u32','u32','u32','u32','ptr'], returns: 'i32' },
      CloseHandle: { args: ['i64'], returns: 'i32' },
    });
    const filename = Buffer.from(file + '\0', 'utf16le');
    const handle = native.symbols.CreateFileW(ptr(filename), 0xc0000000, 3, null, 4, 0x80, null);
    if (handle === -1n) throw Error('无法打开 Magpie 文件锁');
    const overlapped = new Uint8Array(32);
    return { tryLock: () => native.symbols.LockFileEx(handle, 3, 0, 1, 0, ptr(overlapped)), close: () => native.symbols.CloseHandle(handle) };
  }
  native ??= dlopen(process.platform === 'darwin' ? '/usr/lib/libSystem.B.dylib' : 'libc.so.6', {
    flock: { args: ['i32','i32'], returns: 'i32' },
  });
  const fd = openSync(file, 'a+', 0o600);
  return { tryLock: () => native.symbols.flock(fd, 6) === 0, close: () => closeSync(fd) };
}

// The directory names the data set, independently of port, process and release.
// Keep the inode in place so waiters always contend for the same lock.
import { join } from 'node:path';
export function acquire(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const handle = lockHandle(join(realpathSync(directory), 'service.lock'));
  let held = false;
  try {
    held = !!handle.tryLock();
    if (!held) return null;
    return () => { if (held) { held = false; handle.close(); } };
  } finally { if (!held) handle.close(); }
}
