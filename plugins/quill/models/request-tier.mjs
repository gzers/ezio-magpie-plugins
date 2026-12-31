import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A rule belongs to one explicit Responses endpoint. No URL or credential is exported.
export function endpoint(p) {
  if (!p.responses || p.account || p.preset || p.plugin) return '';
  try {
    const url = new URL(p.responses);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    return createHash('sha256')
      .update(url.origin + url.pathname + url.search)
      .digest('hex');
  } catch {
    return '';
  }
}
export function stopped(p, id, settings) {
  const key = p.id + '/' + id;
  if (
    !Array.isArray(p.models) ||
    p.off ||
    p.noModels ||
    !p.models?.includes(id) ||
    p.hiddenApiModels?.includes(id) ||
    settings.disabledModels?.includes(key)
  )
    return '渠道或模型不可用';
  if (p.rules?.length || p.modelRules?.length) return '已配置路由规则';
  if (p.fallback?.length || settings.fallback?.length) return '已配置备用路由';
  if (
    settings.modelTiers?.[key] ||
    settings.fastPicks?.codex?.includes(key) ||
    settings.ultraPicks?.codex?.includes(key)
  )
    return 'Magpie 已设置加速';
  if ((settings.modelAPIs?.[key] || p.baseAPI || 'responses') !== 'responses') return '当前协议不是 Responses';
  return '';
}
// KCS and the request hook run in different runtimes. Store a small projection alongside
// the workspace, in the very same SQLite transaction. Never reload other plugins for a rule.
export function updateTiers(saved, edits) {
  const rows = new Map(saved.map((r) => [r.vendor + '/' + r.id, r]));
  for (const { m, before, after } of edits) {
    if (before.requestTier === after.requestTier) continue;
    const key = m.vendor + '/' + m.id;
    if (after.requestTier === undefined) rows.delete(key);
    else rows.set(key, { vendor: m.vendor, id: m.id, endpoint: m.tierEndpoint, tier: after.requestTier });
  }
  return Array.from(rows.values());
}
export function requestTier(directory, body, ctx) {
  if (
    !directory ||
    ctx.agent !== 'codex' ||
    ctx.protocol !== 'responses' ||
    ctx.path !== '/backend-api/codex/responses' ||
    ctx.caller?.via?.length ||
    !['local', 'magpie-key'].includes(ctx.origin) ||
    ctx.kind ||
    !ctx.session ||
    ctx.session.startsWith('kcs-test-') ||
    typeof ctx.model !== 'string' ||
    !ctx.model.includes('/') ||
    ctx.model.startsWith('group/') ||
    ctx.model !== body?.model ||
    body.service_tier !== undefined ||
    body.models !== undefined ||
    body.input?.at?.(-1)?.type === 'compaction_trigger'
  )
    return;
  const file = join(directory, 'kcs', 'models.sqlite');
  try {
    if (!existsSync(file)) return;
    const db = new Database(file, { readonly: true });
    let r;
    try {
      db.exec('PRAGMA busy_timeout=0');
      const row = db.query('SELECT content FROM workspace WHERE id=3').get();
      if (!row) return;
      r = JSON.parse(row.content).find((x) => x.vendor + '/' + x.id === ctx.model);
    } finally {
      db.close();
    }
    if (!r || !['Fast', 'Ultrafast'].includes(r.tier)) return;
    const providers = JSON.parse(readFileSync(join(directory, 'providers.json'), 'utf8')).providers;
    const p = providers.find((v) => v.id === r.vendor);
    if (!p || !r.endpoint || endpoint(p) !== r.endpoint) return;
    const path = join(directory, 'settings.json');
    const settings = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
    if (stopped(p, r.id, settings)) return;
    return { ...body, service_tier: r.tier === 'Fast' ? 'priority' : 'ultrafast' };
  } catch {
    // Missing, unreadable or busy state must not delay or modify the request.
    return;
  }
}
