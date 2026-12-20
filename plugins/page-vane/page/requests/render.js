'use strict'

const requestFilters = { model: '', status: '' }
function requestInPeriod(item) {
  return item && ((item.status === 'active' && state.period.live) || inPeriod(item.at))
}
function scopedRequests() {
  return Object.values(traces).filter(item => {
    if (!requestInPeriod(item)) return false
    return (state.inspect === 'record' && item.id === state.selected) || !state.focus || state.focus === 'gateway' ||
      [item.client, item.target, ...item.tries.map(t => t.target)].includes(state.focus)
  }).sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.at - a.at)
}
function requestModels(item) {
  return [item.model, item.selected, item.wire, item.served, ...item.tries.flatMap(t => [t.selected, t.wire, t.upstream, t.served])].filter(Boolean)
}
function matchesRequestFilters(item) {
  return (!requestFilters.model || requestModels(item).includes(requestFilters.model)) &&
    (!requestFilters.status || traceStatus(item) === requestFilters.status)
}
function traceStatus(item) {
  return connection === 'offline' && item.status === 'active' ? 'stale' : item.status
}
function emptyCard(title, text) {
  return `<div class="list-empty">${icon('branch')}<h3>${title}</h3><p>${text}</p></div>`
}
function updateRequestFilters(records) {
  const models = new Set(records.flatMap(requestModels))
  if (requestFilters.model) models.add(requestFilters.model)
  const select = $('request-model-filter')
  const sorted = [...models].sort((a, b) => a.localeCompare(b))
  if (select.options.length !== sorted.length + 1 || sorted.some((model, i) => select.options[i + 1]?.value !== model)) {
    select.replaceChildren(new Option('全部模型', ''), ...sorted.map(model => new Option(model, model)))
    select.value = requestFilters.model
    syncVaneSelects($('request-filters'))
  }
}
function renderTraces() {
  const records = scopedRequests(), ids = records.filter(matchesRequestFilters).map(item => item.id)
  const active = new Map(liveFlows().map(flow => [flow.id, flow]))
  if (state.inspect !== 'record' && !ids.includes(state.selected)) {
    state.selected = ids[0] || null
    state.attempt = null
  }
  updateRequestFilters(records)
  $('request-match-count').textContent = `${ids.length} 条留存`
  const allMatches = state.focus || requestFilters.model || requestFilters.status
  const retained = allMatches ? ids : ids.slice(0, 5)
  const shown = state.inspect === 'record' && !retained.includes(state.selected) ? [...retained, state.selected] : retained
  const markup = shown.map(id => {
    const item = traces[id], status = traceStatus(item), activeFlow = active.get(id)
    const duration = activeFlow?.phase === 'attempt_done' && item.tries.at(-1)?.httpStatus === 429 ? '429 限流' : item.duration !== null ? `${item.duration.toFixed(2)} s`
      : activeFlow?.phase === 'responding' ? '正在应答' : status === 'active' ? (activeFlow && stageOf(activeFlow)==='wait' ? '待首内容' : '—')
      : status === 'stale' ? '终态未知' : '总耗时未记录'
    const quiet = activeFlow && ['assign','wait','result'].includes(stageOf(activeFlow))
    const arrow = quiet ? `<b aria-label="${directionLabel(activeFlow)}">·</b>` : activeFlow?.phase === 'responding' ? '<b aria-label="回传至客户端">←</b>' : '<b aria-label="请求路径">→</b>'
    const target = item.target === 'gateway' ? 'Magpie' : nodeImage(item.target) + nameOf(item.target)
    const routeLabel = `${nodeImage(item.client)}${nameOf(item.client)} ${arrow} ${target}`
    const date = `<span class="request-day">${item.date.slice(5).replace('-', '.')} </span>${item.time}`
    const source = item.heldSnapshot ? '所读快照' : item.source === 'trace' ? '含轨迹' : item.source === 'ledger' ? '仅账本' : ''
    return `<button type="button" class="request" data-record="${id}"><time class="time" title="${item.date} ${item.time}">${date}</time><span class="request-route">${routeLabel}</span><span class="request-model">${item.model || '模型未记录'}</span><span class="request-duration">${duration}</span><span class="status ${status}"${source ? ` title="${source}"` : ''}${activeFlow ? ` data-phase="${activeFlow.phase}"` : ''}>${activeFlow ? directionLabel(activeFlow) : statusLabels[status]}${source ? `<small class="request-retention">${source}</small>` : ''}</span>${icon('arrow')}</button>`
  })
  const empty = emptyCard(archiveState === 'loading' ? '正在读取请求' : '没有符合条件的请求',
    requestFilters.model || requestFilters.status ? '可调整模型或状态筛选。' : '当前时段没有可查看的近期记录。')
  renderRequestRows(shown, markup, empty)
  for (const row of $('requests').querySelectorAll('[data-record]')) row.toggleAttribute('data-finished', requestScope.finished(row.dataset.record))
  $('trace-note').textContent =
    connection === 'offline' && state.period.live
      ? (snapshotAt ? `保留 ${clockStamp(snapshotAt)} 的最近快照。` : '等待 Magpie 网关。')
      : archiveState === 'loading' ? '正在计算归档路径与首内容 P50。'
      : archiveState === 'error' ? '归档明细暂不可用，正在重试。' : ''
}
function renderLedgerView() {
  const paths = state.inspect === 'overview' && state.ledgerView === 'paths' && !$('plot').hidden
  $('requests').hidden = paths
  $('request-filters').hidden = paths
  $('mobile-map').hidden = !paths
  const dock = $('history')
  const title = paths ? '路径明细' : '最近请求'
  const related = Boolean(state.focus)
  dock.setAttribute('aria-label', related ? `${nameOf(state.focus)} · ${title}` : title)
  dock.dataset.view = paths ? 'paths' : 'recent'
  dock.querySelector('.panel-head').hidden = $('plot').hidden
  if (webReconnectHint) {
    $('trace-note').textContent = webReconnectHint
  } else if (paths) {
    $('trace-note').textContent = `${state.period.label} · 各路径已计量的非缓存输入与输出`
  }
  $('trace-note').hidden = !$('trace-note').textContent
  dock.querySelectorAll('[data-ledger]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ledger === dock.dataset.view)))
}
