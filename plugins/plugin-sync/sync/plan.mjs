import { createHash } from 'node:crypto';

export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const keyOf = (resource, source, name) => JSON.stringify([resource, source, name]);
export const signature = (value) => digest(JSON.stringify(value));
export const directions = ['auto', 'push', 'pull', 'skip'];

// An absent base value means the devices have never agreed on this file. Two
// different existing copies must be reconciled explicitly on first contact.
export function differences(local, remote, base, available) {
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const rows = [];
  for (const key of [...keys].sort()) {
    const [resource, source, name] = JSON.parse(key);
    if (!available.has(keyOf(resource, source, ''))) continue;
    const here = local[key]?.hash ?? null,
      there = remote[key]?.hash ?? null;
    if (here === there) continue;
    let action = 'conflict';
    if (Object.hasOwn(base, key)) {
      if (here === base[key]) action = 'pull';
      else if (there === base[key]) action = 'push';
    } else if (here === null) action = 'pull';
    else if (there === null) action = 'push';
    rows.push({ key, resource, source, name, action, local: here !== null, remote: there !== null });
  }
  return rows;
}

export function resolveAction(row, rules) {
  const direction = rules.directions?.[row.resource] || 'auto';
  const override = rules.files?.[row.key] || 'auto';
  if (![direction, override].every((value) => directions.includes(value))) throw Error('未知的同步方式');
  let choice = override !== 'auto' ? override : row.action;
  if (choice === 'conflict' && direction !== 'auto') choice = direction;
  if (direction !== 'auto' && choice !== direction) return 'skip';
  // Push and pull copy an existing source. A missing file never instructs
  // the other device to delete its copy, including during server recovery.
  if ((choice === 'push' && !row.local) || (choice === 'pull' && !row.remote)) return 'skip';
  return choice;
}
