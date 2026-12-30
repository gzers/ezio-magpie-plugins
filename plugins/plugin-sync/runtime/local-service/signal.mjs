import { closeSync, fstatSync, lstatSync, mkdirSync, openSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

// WebKit can report the first frame's dimensions instead of the logical
// screen. Encode both identically. Repeated clear/pixel pairs keep GIF LZW
// codes at 3 bits. Each heartbeat is a single fixed-size positional write.
function frame(width, height) {
  const gif = Buffer.alloc(80);
  Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAAC', 'base64').copy(gif);
  gif[6] = gif[24] = width;
  gif[8] = gif[26] = height;
  let bit = 0;
  const emit = (code) => {
    const n = 31 + (bit >> 3);
    gif[n] |= code << (bit % 8);
    gif[n + 1] |= code >> (8 - (bit % 8));
    bit += 3;
  };
  for (let i = 0; i < width * height; i++) { emit(4); emit(1); }
  emit(5);
  gif[30] = Math.ceil(bit / 8);
  gif[32 + gif[30]] = 0x3b;
  return gif;
}

export function publishSignal(port, directory, height) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const file = new URL(`service-v1-${port}.gif`, directory);
  const temp = new URL(`${randomUUID()}.tmp`, directory);
  const fd = openSync(temp, 'wx+', 0o600);
  let tick = 1;
  try {
    writeSync(fd, frame(tick, height));
    renameSync(temp, file);
  } catch (e) {
    closeSync(fd);
    try { unlinkSync(temp); } catch {}
    throw e;
  }
  // A stale image after a crash cannot advance. No per-tick file creation.
  const timer = setInterval(() => {
    tick = tick % 8 + 1;
    try { writeSync(fd, frame(tick, height), 0, 80, 0); }
    catch { close(); }
  }, 1500);
  timer.unref();
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    try {
      const ours = fstatSync(fd), current = lstatSync(file);
      if (current.dev === ours.dev && current.ino === ours.ino) unlinkSync(file);
    } catch {} finally { closeSync(fd); }
    process.off('exit', close);
  }
  process.once('exit', close);
  return close;
}
