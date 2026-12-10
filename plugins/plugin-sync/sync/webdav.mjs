import { directory, seal, openEnvelope, webdavClient } from './dav-transport.mjs';
import { fileName, maxBytes, maxEntries, plain, unpack } from './files.mjs';
const magic = Buffer.from('MAGPIE-PLUGIN-SYNC\x01');
const envelopeLimit = 72 * 1024 * 1024;
export const emptySnapshot = () => ({ version: 1, files: {}, devices: {}, rules: null });
export function validateSnapshot(value) {
  if (
    !plain(value) ||
    value.version !== 1 ||
    !plain(value.files) ||
    !plain(value.devices) ||
    !(value.rules === null || plain(value.rules))
  )
    throw Error('同步快照格式不受支持');
  for (const [id, d] of Object.entries(value.devices)) {
    if (
      !plain(d) ||
      id !== d.deviceId ||
      typeof d.displayName !== 'string' ||
      !Number.isFinite(Date.parse(d.reportedAt)) ||
      !Array.isArray(d.paths) ||
      d.paths.some(
        (p) =>
          !plain(p) ||
          ['itemId', 'pathId', 'resolvedPath', 'bindingStatus'].some((k) => typeof p[k] !== 'string'),
      )
    )
      throw Error('设备映射格式无效');
  }
  if (
    value.commits !== undefined &&
    (!Array.isArray(value.commits) ||
      value.commits.length > 64 ||
      value.commits.some((id) => typeof id !== 'string'))
  )
    throw Error('快照写入记录无效');
  let total = 0;
  const entries = Object.entries(value.files);
  if (entries.length > maxEntries) throw Error('同步文件数量超限');
  for (const [key, entry] of entries) {
    const tuple = JSON.parse(key);
    if (
      !Array.isArray(tuple) ||
      tuple.length !== 3 ||
      tuple.some((part) => typeof part !== 'string') ||
      JSON.stringify(tuple) !== key
    )
      throw Error('快照路径无效');
    for (const part of tuple) fileName(part);
    total += unpack(entry).length;
    if (total > maxBytes) throw Error('快照总容量超限');
  }
  return value;
}
export function transport(config, fetcher = fetch) {
  const dav = webdavClient({ ...config, url: directory(config.url) }, fetcher, {
    fileName: 'magpie-plugin-sync.v1',
    envelopeLimit,
    probePrefix: '.plugin-sync-check-',
    probeLabel: 'Plugin Sync',
  });
  return {
    test: dav.test,
    async read() {
      const remote = await dav.get();
      if (!remote) return { remote: null, snapshot: emptySnapshot() };
      const data = await openEnvelope(remote.bytes, config.phrase, magic);
      return {
        remote: { etag: remote.etag, version: remote.version },
        snapshot: validateSnapshot(JSON.parse(data)),
      };
    },
    async write(snapshot, remote) {
      const data = Buffer.from(JSON.stringify(validateSnapshot(snapshot)));
      if (data.length + 128 > envelopeLimit) throw Error('快照总容量超限');
      await dav.put(await seal(data, config.phrase, magic), remote, true);
    },
  };
}
