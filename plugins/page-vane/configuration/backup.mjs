import { zipSync, unzipSync } from './vendor/zip.mjs';
import { builtin, digest, exactFields, findVersion, hash, initialState, nodeId, profileId, resourceId, roles, scopes, validateBinding, validateDisplay } from './data.mjs';
import { checkEffectRef, validateAppearanceFields } from './appearance.mjs';
import { cleanIconPath, raster } from './icons.mjs';
import { importOptions } from '../options/index.mjs';

export const backupLimit = 64 * 1024 * 1024;
const resourcePath = key => `blobs/sha256/${key}`;
const resourceName = /^blobs\/sha256\/([a-f0-9]{64})$/;
const formats = ['image/png','image/jpeg','image/webp'];
const plugin = 'ezio-magpie-page-vane';
const encode = value => Buffer.from(JSON.stringify(value));
const parse = bytes => JSON.parse(Buffer.from(bytes).toString('utf8'));

export function referenced(state) {
  const resources = new Map(state.iconLibrary.map(row => [row.digest, row.mime]));
  for (const profile of state.appearance.profiles) {
    for (const { effectRef } of profile.revisions) {
      if (effectRef?.digest) resources.set(effectRef.digest, 'image/svg+xml');
      if (effectRef?.lightDigest) resources.set(effectRef.lightDigest, 'image/svg+xml');
    }
  }
  return resources;
}

export function createBackup(storage, state = storage.read()) {
  const files = { 'config.json': encode(state) };
  const entries = [{ path: 'config.json', type: 'application/json', size: files['config.json'].length, sha256: hash(files['config.json']) }];
  let total = files['config.json'].length;
  for (const [key, type] of referenced(state)) {
    const bytes = storage.blob(key), path = resourcePath(key);
    total += bytes.length;
    if (total > backupLimit - 1024 * 1024) throw Error('备份内容超过 63 MiB。');
    files[path] = bytes;
    entries.push({ path, type, size: bytes.length, sha256: key });
  }
  files['manifest.json'] = encode({ format: 'vane-backup', version: 1, plugin, files: entries });
  return zipSync(files, { level: 4 });
}

export function validateState(state, blob) {
  exactFields(state, ['schemaVersion','generation','displays','appearance','iconLibrary','bindings'], '配置索引包含未知字段。');
  exactFields(state.displays, scopes, '配置场景无效。');
  exactFields(state.appearance, ['profiles'], '外观索引无效。');
  if (state.schemaVersion !== 2 || !Number.isSafeInteger(state.generation) || state.generation < 0 || !Array.isArray(state.appearance.profiles) || !Array.isArray(state.iconLibrary) || !Array.isArray(state.bindings)) throw Error('备份的配置索引无法读取。');
  const profiles = new Set();
  for (const row of state.appearance.profiles) {
    exactFields(row, ['id','revisions'], '方案字段无效。');
    if (typeof row.id !== 'string' || !profileId.test(row.id) || builtin(row.id) || profiles.has(row.id) || !Array.isArray(row.revisions) || !row.revisions.length) throw Error('方案身份或修订无效。');
    profiles.add(row.id);
    for (const [index, entry] of row.revisions.entries()) {
      exactFields(entry, ['revision','name','settings','tokens','effectRef'], '方案修订字段无效。');
      if (entry.revision !== index + 1) throw Error('方案修订顺序不完整。');
      validateAppearanceFields(entry);
      checkEffectRef(entry.effectRef, blob);
    }
  }
  for (const scope of scopes) {
    const display = validateDisplay(scope, state.displays[scope]);
    findVersion(state, display.active.profileId, display.active.revision);
  }
  const ids = new Set();
  for (const row of state.iconLibrary) {
    exactFields(row, ['id','role','name','mime','digest','aliases','sourcePath'], '图标索引格式无效。');
    if (!roles.includes(row.role) || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 160 || !formats.includes(row.mime) || !digest.test(row.digest) || !Array.isArray(row.aliases)) throw Error('图标索引内容无效。');
    for (const id of [row.id, ...row.aliases]) {
      const key = `${row.role}:${id}`;
      if (typeof id !== 'string' || !resourceId.test(id) || ids.has(key)) throw Error('图标 ID 无效或重复。');
      ids.add(key);
    }
    if (row.sourcePath !== undefined) cleanIconPath(row.sourcePath);
    raster(blob(row.digest), row.mime);
  }
  const nodes = new Set();
  for (const binding of state.bindings) {
    validateBinding(binding);
    const node = `${binding.role}:${binding.nodeId}`;
    if (nodes.has(node) || !nodeId.test(binding.nodeId)) throw Error('节点绑定重复或无效。');
    nodes.add(node);
    if (binding.iconId?.startsWith('local:') && !ids.has(`${binding.role}:${binding.iconId.slice(6)}`)) throw Error(`节点 ${binding.nodeId} 缺少对应的自定义图标。`);
  }
}

export function loadBackup(bytes) {
  if (bytes.length > backupLimit) throw Error('备份文件超过 64 MiB。');
  if (bytes[0] !== 80 || bytes[1] !== 75) return { legacy: importOptions(Buffer.from(bytes).toString('utf8')) };
  let expanded = 0;
  const names = new Set();
  const files = unzipSync(bytes, { filter({ name, size, originalSize, compression }) {
    if (names.has(name) || !['manifest.json','config.json'].includes(name) && !resourceName.test(name) || ![0,8].includes(compression) || size > backupLimit) throw Error('备份包含重复或无效的文件。');
    names.add(name);
    expanded += originalSize;
    if (expanded > backupLimit || names.size > 5000) throw Error('解压后的备份超过限制。');
    return true;
  } });
  const header = parse(files['manifest.json']);
  if (header.format !== 'vane-backup' || header.plugin !== plugin || header.version !== 1 || !Array.isArray(header.files)) throw Error('请选择 Vane 完整备份 ZIP。');
  const index = new Map();
  for (const entry of header.files) {
    const match = resourceName.exec(entry.path);
    if (!match && entry.path !== 'config.json' || index.has(entry.path) || !names.has(entry.path)) throw Error('备份文件索引无效。');
    const data = files[entry.path];
    if (data.length !== entry.size || hash(data) !== entry.sha256 || (match && entry.sha256 !== match[1])) throw Error('备份文件校验失败。');
    index.set(entry.path, entry.type);
  }
  if (index.size + 1 !== names.size || index.get('config.json') !== 'application/json') throw Error('备份文件不完整。');
  const state = parse(files['config.json']);
  const resources = new Map();
  const blob = key => {
    const path = resourcePath(key);
    const data = files[path];
    if (!data || !index.has(path)) throw Error('备份缺少引用的资源。');
    if (!resources.has(key)) resources.set(key, Buffer.from(data));
    return resources.get(key);
  };
  validateState(state, blob);
  const expected = referenced(state);
  if (resources.size + 1 !== index.size || [...expected].some(([key, type]) => index.get(resourcePath(key)) !== type)) throw Error('备份资源索引不匹配。');
  return { state, resources };
}

export function restoreBackup(target, addBlob, input) {
  if (input.legacy) {
    const migrated = initialState(input.legacy);
    for (const scope of scopes) {
      const { general, nodeDisplay } = migrated.displays[scope];
      Object.assign(target.displays[scope], { general, nodeDisplay });
    }
    const imported = migrated.appearance.profiles[0];
    if (imported) {
      const id = 'imported-legacy';
      const profile = target.appearance.profiles.find(row => row.id === id) || { id, revisions: [] };
      if (!profile.revisions.length) target.appearance.profiles.push(profile);
      const value = imported.revisions[0], latest = profile.revisions.at(-1);
      if (!latest || JSON.stringify(latest.settings) !== JSON.stringify(value.settings)) profile.revisions.push({ ...value, revision: profile.revisions.length + 1 });
      for (const scope of scopes) target.displays[scope].active = { profileId: id, revision: profile.revisions.at(-1).revision };
    }
    for (const row of migrated.bindings) {
      const previous = target.bindings.findIndex(value => row.role === value.role && row.nodeId === value.nodeId);
      if (previous === -1) target.bindings.push(row);
      else target.bindings.splice(previous, 1, row);
    }
  } else {
    for (const bytes of input.resources.values()) addBlob(bytes);
    const { generation, ...content } = input.state;
    Object.assign(target, content);
  }
  return { profiles: target.appearance.profiles.length, icons: target.iconLibrary.length, bindings: target.bindings.length, legacy: Boolean(input.legacy) };
}
