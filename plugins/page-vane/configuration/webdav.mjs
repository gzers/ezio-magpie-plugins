import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { backupLimit, createBackup, loadBackup, restoreBackup, validateState } from './backup.mjs';
import { exactFields, hash } from './data.mjs';

const deriveKey = promisify(scrypt);
const magic = Buffer.from('VANE-DAV\x01');
const envelopeLimit = backupLimit + magic.length + 44;
const frequencies = [0, 3, 15, 30, 60];
const fileName = 'vane-sync.v1';
const strongETag = value => /^"[!\x23-\x7e]{1,256}"$/.test(value || '');
const authError = '服务器拒绝访问，请检查账号、应用密码和目录权限。';
const staleError = '预览后配置已变化，请重新预览。';
const sha = /^[a-f0-9]{64}$/;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function directory(value) {
  let url;
  try { url = new URL(value); } catch { throw fail('请输入有效的 HTTPS 目录地址。'); }
  if (typeof value !== 'string' || value.length > 2048 || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw fail('请输入不含凭据、查询参数和片段的 HTTPS 目录地址。');
  }
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/`;
  return url.href;
}

function connection(input, previous) {
  exactFields(input, ['url','account','password','phrase','minutes','mode'], '连接设置字段无效。');
  const url = directory(input.url), account = input.account ?? '';
  const same = previous?.url === url && previous.account === account;
  const password = input.password || (same ? previous.password : '');
  const phrase = input.phrase || (same ? previous.phrase : '');
  const { minutes, mode } = input;
  if (typeof account !== 'string' || account.length > 512 || /[\r\n:]/.test(account) ||
      typeof password !== 'string' || password.length > 2048 || typeof phrase !== 'string' || phrase.trim().length < 8 || phrase.length > 1024 ||
      !frequencies.includes(minutes) || !['both','follow'].includes(mode)) throw fail('请检查账号、至少 8 字符的同步口令和同步选项。');
  return { url, account, password, phrase, minutes, mode };
}

async function encrypt(bytes, phrase) {
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = await deriveKey(phrase, salt, 32);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(magic);
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([magic, salt, iv, cipher.getAuthTag(), encrypted]);
}

async function decrypt(bytes, phrase) {
  const start = magic.length;
  if (bytes.length <= start + 44 || !bytes.subarray(0, start).equals(magic)) throw fail('远端文件不是有效的 Vane 同步快照。');
  let contents;
  try {
    const key = await deriveKey(phrase, bytes.subarray(start, start + 16), 32);
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(start + 16, start + 28));
    cipher.setAAD(magic);
    cipher.setAuthTag(bytes.subarray(start + 28, start + 44));
    contents = Buffer.concat([cipher.update(bytes.subarray(start + 44)), cipher.final()]);
  } catch { throw fail('远端快照无法解密。请检查同步口令或快照完整性。'); }
  try {
    const input = loadBackup(contents);
    if (!input.state) throw Error();
    return input;
  } catch { throw fail('远端同步快照中的配置或资源校验失败。'); }
}

async function limitedBody(response) {
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > envelopeLimit) throw fail('远端快照超过大小限制。');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
}

function client(config, fetcher) {
  const call = async (name, method, { headers, body } = {}) => {
    let response;
    try {
      response = await fetcher(new URL(name, config.url), {
        method, redirect: 'manual', signal: AbortSignal.timeout(15_000), body,
        headers: { ...(config.account && { Authorization: `Basic ${Buffer.from(`${config.account}:${config.password}`).toString('base64')}` }), ...headers },
      });
    } catch { throw fail('无法连接 WebDAV 服务器，或请求超时。', 502); }
    if ([401,403].includes(response.status) || response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw fail(response.status < 400 ? 'WebDAV 地址发生重定向，请填写最终 HTTPS 目录。' : authError, 502);
    }
    return response;
  };
  async function code(name, method, options) {
    const response = await call(name, method, options);
    await response.body?.cancel();
    return response.status;
  }
  async function get() {
    const response = await call(fileName, 'GET');
    if (response.status !== 200) {
      await response.body?.cancel();
      if (response.status === 404) return null;
      throw fail(`无法读取 WebDAV 快照（HTTP ${response.status}）。`, 502);
    }
    const etag = response.headers.get('etag');
    if (config.mode === 'both' && !strongETag(etag)) {
      await response.body?.cancel();
      throw fail('服务器没有提供可用于条件写入的 ETag。');
    }
    let bytes;
    try { bytes = await limitedBody(response); }
    catch (error) { throw error.status ? error : fail('同步下载中断，请重试。', 502); }
    return { etag, bytes, version: hash(bytes) };
  }
  async function put(bytes, etag) {
    const status = await code(fileName, 'PUT', { body: bytes, headers: {
      'Content-Type':'application/octet-stream', ...(etag ? { 'If-Match': etag } : { 'If-None-Match':'*' }),
    } });
    if (status === 412 || status === 409) throw fail(staleError, 409);
    if (![200,201,204].includes(status)) throw fail(`无法上传 WebDAV 快照（HTTP ${status}）。`, 502);
  }
  async function test() {
    const status = await code('', 'PROPFIND', { headers: { Depth:'0' } });
    if (![200,207].includes(status)) throw fail(status === 404 ? 'WebDAV 目录不存在，请先创建目录。' : `无法检查 WebDAV 目录（HTTP ${status}）。`, 502);
    if (config.mode === 'follow') return;
    const probe = `.vane-check-${randomUUID()}`;
    const body = Buffer.from('Vane WebDAV connection check');
    const headers = { 'If-None-Match':'*', 'Content-Type':'application/octet-stream' };
    const made = await code(probe, 'PUT', { body, headers });
    if (![200,201,204].includes(made)) throw fail('WebDAV 目录不允许写入。');
    try {
      const response = await call(probe, 'GET');
      const etag = response.headers.get('etag');
      await response.body?.cancel();
      if (response.status !== 200 || !strongETag(etag) ||
          await code(probe, 'PUT', { body, headers }) !== 412 ||
          await code(probe, 'PUT', { body, headers: { 'If-Match': `"${randomUUID()}"` } }) !== 412 ||
          ![200,201,204].includes(await code(probe, 'PUT', { body, headers: { 'If-Match': etag } }))) {
        throw fail('此 WebDAV 目录不支持安全的版本条件写入。');
      }
    } finally { await code(probe, 'DELETE').catch(() => {}); }
  }
  return { get, put, test };
}

// The write generation is local. Snapshot equality uses only portable data.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}
function contentKey({ generation, ...content }) {
  return hash(JSON.stringify(canonical(content)));
}
function summary(state) {
  if (!state) return null;
  return {
    icons: state.iconLibrary.length, bindings: state.bindings.filter(row => row.iconId || row.url || row.color).length,
    profiles: state.appearance.profiles.length, revisions: state.appearance.profiles.reduce((total, row) => total + row.revisions.length, 0),
    displays: Object.fromEntries(Object.entries(state.displays).map(([scope, { active, general, nodeDisplay }]) => [scope, { active, window: general.window, limit: nodeDisplay.limit }])),
  };
}

export async function createWebDAV(storage, { fetcher = fetch, millisecondsPerMinute = 60_000 } = {}) {
  const folder = join(storage.folder, 'sync');
  const settings = join(folder, 'device.json');
  const oldRemoteFile = join(folder, 'replaced-remote.v1');
  async function replace(path, bytes) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx', flush: true });
      await rename(temporary, path);
    } finally { await rm(temporary, { force: true }); }
  }
  let config;
  try { config = JSON.parse(await readFile(settings, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  let plan, running = false, timer, next = 0, error = '';
  const undoPath = hash => join(folder, `undo-${hash}.zip`);
  const save = async updated => { await replace(settings, JSON.stringify(updated)); config = updated; };
  const status = () => ({
    enabled: !!config?.enabled, configured: !!config, url: config?.url || '', account: config?.account || '',
    passwordSaved: !!config?.password, phraseSaved: !!config?.phrase, minutes: config?.minutes ?? 0, mode: config?.mode || 'both',
    pending: plan?.view ?? null, running, next: next || null, last: config?.last || null,
    undo: Boolean(config?.undo && storage.read().generation >= config.undo.generation), error,
    generation: storage.read().generation,
  });
  function schedule() {
    clearTimeout(timer);
    next = 0;
    if (!config?.enabled || !config.minutes || plan) return;
    const delay = config.minutes * millisecondsPerMinute;
    next = Date.now() + delay;
    timer = setTimeout(() => { void run(() => prepare('automatic')).catch(() => {}); }, delay);
    timer.unref?.();
  }
  async function run(operation) {
    if (running) throw fail('另一次同步操作正在进行。', 409);
    running = true;
    try { const result = await operation(); error = ''; return result; }
    catch (cause) { error = cause.status ? cause.message : '同步未完成，请检查本机配置和存储后重试。'; throw fail(error, cause.status || 500); }
    finally { running = false; schedule(); }
  }
  function requireEnabled() {
    if (!config?.enabled) throw fail('请先测试连接并启用 WebDAV。');
  }
  async function prepare(intent) {
    requireEnabled();
    plan = null;
    const local = storage.read(), remote = await client(config, fetcher).get();
    const source = remote ? await decrypt(remote.bytes, config.phrase) : null;
    const localKey = contentKey(local), remoteKey = source ? contentKey(source.state) : null;
    const base = config.base ?? null, first = !base, following = config.mode === 'follow';
    const localChanged = !first && localKey !== base, remoteChanged = !first && remoteKey !== base;
    if (!remote && (following || intent === 'restore' || !first)) throw fail('远端暂无可恢复的快照，请检查目录。');
    if (localKey === remoteKey) {
      if (intent === 'now' || intent === 'automatic') await save({ ...config, base: localKey, last: { at: Date.now(), result: 'equal' } });
      return { unchanged: true };
    }
    const conflict = localChanged && remoteChanged;
    const directions = following || intent === 'restore' ? ['pull'] : remote && (first || conflict) ? ['push','pull'] : [remoteChanged ? 'pull' : 'push'];
    const changes = source ? [
      [local.displays.embedded, source.state.displays.embedded, '内嵌设置'], [local.displays.standalone, source.state.displays.standalone, '副屏设置'],
      [local.appearance, source.state.appearance, '外观方案与历史'], [local.iconLibrary, source.state.iconLibrary, '图标库'], [local.bindings, source.state.bindings, '节点绑定与配色'],
    ].filter(([left,right]) => JSON.stringify(canonical(left)) !== JSON.stringify(canonical(right))).map(([, ,label]) => label) : ['全部 Vane 配置'];
    plan = {
      generation: local.generation, remoteVersion: remote?.version, source, remote, local, localKey, remoteKey,
      view: { token: randomUUID(), directions, first, conflict, localChanged, remoteChanged, changes, local: summary(local), remote: summary(source?.state) },
    };
    if (['now','automatic'].includes(intent) && !first && !conflict) return commit(plan, directions[0], false);
    return { preview: plan.view };
  }
  async function commit(expected, direction, recheck = true) {
    const remoteClient = client(config, fetcher);
    const current = recheck ? await remoteClient.get() : expected.remote;
    if (storage.read().generation !== expected.generation || current?.version !== expected.remoteVersion || current?.etag !== expected.remote?.etag) {
      plan = null;
      throw fail(staleError, 409);
    }
    plan = null;
    validateState(expected.local, storage.blob);
    if (direction === 'push') {
      const bytes = await encrypt(createBackup(storage, { ...expected.local, generation: 0 }), config.phrase);
      if (current) await replace(oldRemoteFile, current.bytes);
      if (storage.read().generation !== expected.generation) throw fail(staleError, 409);
      await remoteClient.put(bytes, current?.etag);
      await save({ ...config, base: expected.localKey, last: { at: Date.now(), result: 'push' } });
    } else {
      const before = createBackup(storage, expected.local);
      const archive = hash(before), prior = config.undo?.archive;
      await replace(undoPath(archive), before);
      // Persist the recovery pointer before applying the shared snapshot. A crash
      // after the config write still leaves the previous local version available.
      await save({ ...config, undo: { hash: expected.remoteKey, generation: expected.generation + 1, archive } });
      storage.update(expected.generation, (state, add) => restoreBackup(state, add, expected.source));
      await save({ ...config, base: expected.remoteKey, last: { at: Date.now(), result: 'pull' } });
      if (sha.test(prior || '') && prior !== archive) await rm(undoPath(prior), { force: true }).catch(() => {});
    }
    return { direction };
  }
  async function action(command, input) {
    return run(async () => {
      if (command === 'connect') {
        const nextConfig = connection(input, config);
        const same = config?.url === nextConfig.url && config.account === nextConfig.account && config.phrase === nextConfig.phrase;
        const remote = client(nextConfig, fetcher);
        await remote.test();
        const current = await remote.get();
        if (current) await decrypt(current.bytes, nextConfig.phrase);
        if (!current && nextConfig.mode === 'follow') throw fail('远端暂无可恢复的快照，请先在另一台设备初始化。');
        await save({ ...(same ? config : {}), ...nextConfig, enabled: true });
        plan = null;
      } else if (command === 'policy') {
        exactFields(input, ['minutes','mode'], '同步选项无效。');
        const { minutes, mode } = input;
        requireEnabled();
        if (!frequencies.includes(minutes) || !['both','follow'].includes(mode)) throw fail('同步选项无效。');
        if (mode !== config.mode) {
          const remote = client({ ...config, mode }, fetcher);
          await remote.test();
          if (mode === 'follow' && !await remote.get()) throw fail('远端暂无可恢复的快照。');
        }
        await save({ ...config, minutes, mode });
        plan = null;
      } else if (command === 'pause') {
        requireEnabled();
        await save({ ...config, enabled: false });
        plan = null;
      } else if (command === 'cancel') plan = null;
      else if (command === 'confirm') {
        requireEnabled();
        exactFields(input, ['token','direction'], '无效的同步确认。');
        if (!plan || plan.view.token !== input.token || !plan.view.directions.includes(input.direction)) throw fail(staleError, 409);
        return commit(plan, input.direction);
      } else if (command === 'undo') {
        const local = storage.read();
        if (!config?.undo || !sha.test(config.undo.hash) || config.undo.hash !== contentKey(local) || local.generation < config.undo.generation) {
          throw fail('本机配置已有变化，已保留当前内容和恢复前副本。', 409);
        }
        if (!sha.test(config.undo.archive || '')) throw fail('撤销文件索引无效。');
        const archived = await readFile(undoPath(config.undo.archive));
        if (hash(archived) !== config.undo.archive) throw fail('撤销文件校验失败。');
        const previous = loadBackup(archived);
        if (!previous.state) throw fail('撤销文件缺少完整配置。');
        await save({ ...config, minutes: 0, enabled: false });
        storage.update(local.generation, (state, add) => restoreBackup(state, add, previous));
        await save({ ...config, undo: null, last: { at: Date.now(), result: 'undo' } });
        plan = null;
      } else if (['preview','restore','now'].includes(command)) return prepare(command);
      else throw fail('不支持的同步操作。', 404);
      return {};
    });
  }
  schedule();
  return { status, action, stop() { clearTimeout(timer); } };
}
