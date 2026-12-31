import { openSync, closeSync, readSync, readFileSync, statSync, fstatSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

// Vane v2/v3 emits its two icon indexes together. Decode only these arrays.
// Missing permission, unknown serialization and missing assets all use the local fallback.
export function iconIndex(dir) {
  const plugins = JSON.parse(readFileSync(join(dir, 'plugins.json'), 'utf8')).plugins;
  if (
    !plugins?.some(
      (p) => !p.off && !p.disabled && /(?:^|[:/\\])(?:magpie-vane|page-vane)(?:@[^/]+|#.*|[/\\])?$/.test(p.spec),
    )
  )
    return null;
  const fd = openSync(join(dir, 'vane', 'config.json'), 'r');
  try {
    let end = fstatSync(fd).size;
    const parts = [];
    const head = Buffer.alloc(64);
    readSync(fd, head, 0, 64, 0);
    if (!/^\{"schemaVersion":[23],/.test(head.toString())) return null;
    let bytes = 0;
    while (end > 0 && bytes < 4194304) {
      const n = Math.min(8192, end);
      end -= n;
      const buf = Buffer.alloc(n);
      if (readSync(fd, buf, 0, n, end) !== n) return null;
      parts.unshift(buf);
      bytes += n;
      if (!buf.includes('"iconLibrary"') && !Buffer.concat(parts.slice(0, 2)).includes('"iconLibrary"')) continue;
      const text = Buffer.concat(parts).toString(),
        start = text.lastIndexOf('"iconLibrary":[');
      if (start < 0) continue;
      const data = JSON.parse('{' + text.slice(start));
      if (!Array.isArray(data.bindings) || !Array.isArray(data.iconLibrary) || Object.keys(data).length !== 2)
        return null;
      return data;
    }
  } finally {
    closeSync(fd);
  }
}
export function vaneIcon(dir, config, id) {
  const entry = config?.bindings?.find((b) => b.role === 'provider' && b.nodeId === id)?.iconId;
  if (!entry?.startsWith('local:')) return /^(generic|provider):[\w.-]+$/.test(entry) ? entry : null;
  const row = config.iconLibrary?.find(
    (i) => i.role === 'provider' && [i.id, ...(i.aliases || [])].includes(entry.slice(6)),
  );
  if (!row || !/^[a-f0-9]{64}$/.test(row.digest) || !['image/png', 'image/jpeg', 'image/webp'].includes(row.mime))
    return null;
  const path = join(dir, 'vane', 'blobs', 'sha256', row.digest);
  if (statSync(path).size > 2097152) return null;
  const image = readFileSync(path);
  if (image.length <= 2097152 && createHash('sha256').update(image).digest('hex') === row.digest)
    return 'data:' + row.mime + ';base64,' + image.toString('base64');
}
