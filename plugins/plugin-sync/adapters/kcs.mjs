import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unpack, packed } from '../sync/files.mjs';
import { discover } from '../discovery.mjs';
export const kcsResource = (id) => id.startsWith('kcs-');
export async function api(item) {
  if (!item || item.unavailable || item.adapter !== 'kcs-config') throw Error('Quill / KCS 未启用或版本不兼容');
  const mod = await import(pathToFileURL(path.join(item.installedDirectory, 'models', 'sync.mjs')).href);
  if (mod.version !== 1 || !['snapshot', 'plan', 'commit'].every((k) => typeof mod[k] === 'function'))
    throw Error('Quill / KCS 配置接口不兼容');
  return mod;
}
export function readGroup(row, entry) {
  const value = JSON.parse(unpack(entry));
  if (
    row.resource !== row.source ||
    row.name !== 'config.json' ||
    'kcs-' + value.group !== row.resource ||
    value.version !== 1
  )
    throw Error('Quill / KCS 配置格式或版本不受支持');
  return value;
}
export function encode(value) {
  return Buffer.from(JSON.stringify(value));
}
export async function prepareKcs(profile, item, pulls, revision, base) {
  const lib = await api(item);
  const docs = pulls.map((row) => readGroup(row, row.entry));
  const p = lib.plan(profile, docs);
  if (p.revision !== revision) throw Error('Quill / KCS 配置已变化，请重新预览');
  for (const row of pulls) {
    const group = row.resource.slice(4);
    const local = packed(encode(p.documents[group])).hash;
    base[row.key] = { local, remote: row.entry.hash, missing: p.pending[group] };
  }
  return { type: 'kcs', profile, directory: item.installedDirectory, before: p.before, after: p.after };
}
export async function changeKcs(op, undo, dry) {
  const items = await discover(op.profile, { bindings: {}, rules: { custom: [] } });
  const item = items.find((i) => i.adapter === 'kcs-config');
  if (item?.installedDirectory !== op.directory) throw Error('Quill / KCS 安装位置已变，请重新预览');
  const lib = await api(item);
  try {
    lib.commit(op.profile, undo ? op.after : op.before, undo ? op.before : op.after, dry);
  } catch (e) {
    throw Error(
      'Quill / KCS 恢复失败 · ' +
        (e.model ? e.model + ' ' + e.operation + ' · ' : '') +
        ({
          configuration_changed: '本机已修改，请重新预览',
          host_rejected: '宿主拒绝模型参数，已停止后续写入',
          readback_failed: '回读不一致，请核对本机设置',
          partial_write: '部分模型参数未能回退，请核对本机设置',
        }[e.message] || '请检查所选字段和宿主版本'),
    );
  }
}
export async function describe(profile, items, local, remote, rows, base, issues, restore) {
  const item = items.find((i) => i.adapter === 'kcs-config');
  if (!item || !local.kcs) return;
  const lib = await api(item),
    inventory = local.kcs.documents.order.data;
  const known = new Set([...inventory.channels, ...inventory.items.map((m) => m.vendor + '/' + m.id)]);
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (!kcsResource(row.resource)) continue;
    const previous = base[row.key],
      here = local.files[row.key]?.hash,
      there = remote[row.key]?.hash;
    if (previous?.remote) {
      const pending = previous.missing || [],
        retry = pending.some((k) => known.has(k));
      if (here === previous.local && there === previous.remote && !retry && !restore) {
        if (pending.length) issues.push('Quill / KCS · 待匹配 ' + pending.join('、') + '，补齐后重新预览');
        rows.splice(i, 1);
        continue;
      }
      row.action =
        (retry && there === previous.remote) || here === previous.local
          ? 'pull'
          : there === previous.remote && !pending.length
            ? 'push'
            : 'conflict';
    }
    if (!row.remote) {
      row.detail = '新增 · 将上传本机配置';
      continue;
    }
    try {
      const doc = readGroup(row, remote[row.key]);
      const plan = lib.plan(profile, [doc]);
      row.detail = plan.details[doc.group].join('；') || '保留本机独有项';
      if (doc.group === 'models') {
        const sibling = rows.find((x) => x.resource === 'kcs-templates' && x.remote);
        if (sibling) {
          try {
            const both = lib.plan(profile, [readGroup(sibling, remote[sibling.key]), doc]);
            row.jointDetail = both.details.models.join('；') || '保留本机独有项';
          } catch {}
        }
      }
    } catch {
      issues.push('Quill / KCS · ' + row.resource + ' 格式或版本不兼容，已跳过');
      rows.splice(i, 1);
    }
  }
}
