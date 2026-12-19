'use strict'

// The event stream updates the counters immediately. Only the optional final
// gesture waits for a brief gap. No unbounded event queue or replay on resume.
const requestScope = (() => {
  const key = () =>
    [
      state.scene,
      state.period.request,
      state.playback ? 'replay' : 'live',
      state.inspect,
      state.inspect === 'record' ? state.selected : state.focus,
    ].join('/')
  let scope,
    settle,
    retire,
    queued,
    recent = [],
    summary = '',
    completed = []
  function reset() {
    clearTimeout(settle)
    clearTimeout(retire)
    queued = terminalSignal = null
    recent = []
    summary = ''
    completed = []
    scope = key()
  }
  function live() {
    return state.period.live && connection === 'online' && !state.playback && pageVisible()
  }
  function sync() {
    if (scope !== key() || !live()) reset()
  }
  function describe(rows) {
    return [
      ['success', '完成'],
      ['failure', '失败'],
      ['cancel', '取消'],
      ['dropped', '待核对'],
    ]
      .map(([type, name]) => {
        const n = rows.filter((r) => r.result === type).length
        return n ? name + ' ' + n : ''
      })
      .filter(Boolean)
      .join(' · ')
  }
  function offer(rows) {
    if (!rows.length || rows[0].result === 'dropped' || !rows.every((r) => r.result === rows[0].result)) return
    const mode = vaneBirdMotion.liveState()?.rules?.switchMode || 'complete'
    const delay = state.inspect === 'record' || mode === 'instant' ? 0 : 300
    const expected = scope
    function apply() {
      queued = null
      if (key() !== expected || !live() || !state.motion || reducedMotion || liveFlows().some(flowInFocus)) return
      const last = rows.at(-1)
      if (last.result === 'dropped' || !rows.every((r) => r.result === last.result)) return
      terminalSignal = { ...last, phase: 'done' }
      if (delay) scheduleRender()
    }
    if (!delay) apply()
    else {
      queued = rows.at(-1)
      settle = setTimeout(apply, delay)
    }
  }
  function arrival(row) {
    sync()
    if (!flowInFocus(row)) return
    clearTimeout(settle)
    // A neutral/mixed group can also close an interval without a queued gesture.
    if (!liveFlows().some(flowInFocus)) recent = []
    queued = terminalSignal = null
  }
  // Called in event order before the next frame. Keep one short batch, not a
  // replay queue. A simultaneous success and failure has no single gesture.
  function finish(row, result) {
    sync()
    if (!live() || !flowInFocus(row)) return
    const now = performance.now()
    clearTimeout(settle)
    clearTimeout(retire)
    terminalSignal = queued = null
    recent = recent.filter((r) => now - r.at <= 250 && r.id !== row.id)
    const ended = { id: row.id, client: row.client, provider: row.provider, at: now, result }
    recent.push(ended)
    completed = recent
    summary = describe(completed)
    if (state.motion && !reducedMotion && !liveFlows().some(flowInFocus)) offer(completed)
    retire = setTimeout(() => {
      terminalSignal = queued = null
      summary = ''
      completed = []
      recent = []
      if (key() === scope && pageVisible()) scheduleRender()
    }, 2400)
  }
  // Later evidence can correct a visible row or a pending decision. It must
  // never start another animation for a completion that was already handled.
  function correct(id, result) {
    const row = completed.find((item) => item.id === id)
    if (!row || row.result === result) return
    row.result = result
    summary = describe(completed)
    if (queued || terminalSignal) {
      clearTimeout(settle)
      queued = terminalSignal = null
    }
  }
  return {
    key,
    reset,
    sync,
    arrival,
    finish,
    correct,
    get result() {
      return terminalSignal
    },
    get pending() {
      return queued
    },
    get summary() {
      return summary
    },
    finished(id) {
      return completed.some((item) => [item.id, item.client, item.provider].includes(id))
    },
  }
})()

const flowClockKey = (flow) =>
  `${state.scene}-${flow.replay ? 'replay-' + flow.stepIndex : 'live'}-${flow.id}-${flow.attempt || 0}-${flow.phase}`
function rateNote(flow) {
  if (traceAccess === 'denied') return '无采样权限'
  if (traceAccess === 'unavailable') return '采样不可用'
  const sample = samples.get(`${flow.id}:${flow.attempt}`)
  if (sample && performance.now() - sample.observed >= 3500) return '采样已过期'
  return '速率待测'
}
function stageOf(flow) {
  if (flow.phase === 'responding') return 'return'
  if (flow.phase === 'attempt_done') return 'result'
  if (flow.phase === 'started') return 'assign'
  if (flow.replay) return 'send'
  if (reducedMotion) return 'wait'
  return flow.atPort || flowClocks.get(flowClockKey(flow))?.arrived ? 'wait' : 'send'
}
function isMoving(flow) {
  const phase = stageOf(flow)
  if (phase === 'assign') return !flowClocks.get(flowClockKey(flow))?.arrived
  return phase === 'return' || phase === 'send'
}
const flowStages = [
  ['assign', '待分配', '分配'],
  ['send', '发出', '发出'],
  ['wait', '待首内容', '等待'],
  ['return', '回传', '回传'],
  ['result', '待结果', '待结果'],
]
function flowCounts(rows, short = false) {
  const counts = {}
  for (const row of rows) {
    const stage = stageOf(row)
    counts[stage] = (counts[stage] || 0) + 1
  }
  return flowStages
    .map(([key, name, compact]) => (counts[key] ? `${counts[key]} ${short ? compact : name}` : ''))
    .filter(Boolean)
    .join(short ? ' · ' : ' / ')
}
function activePairs(rows, live) {
  const pairs = paired(rows),
    keys = new Set(pairs.map((p) => p.client + '/' + p.provider))
  for (const route of live) {
    if (!route.provider) continue
    const key = route.client + '/' + route.provider
    if (keys.has(key)) continue
    keys.add(key)
    pairs.push({ client: route.client, provider: route.provider, ...totalRows([]) })
  }
  // Keep the visible pair across the gap between a verified terminal event
  // and the next ledger snapshot. Only that snapshot can grant tokens/counts.
  if (state.period.live)
    for (const id of Object.keys(traces)) {
      const item = traces[id]
      if (!item?.awaitingArchive || !inPeriod(item.at) || !item.target || item.target === 'gateway') continue
      const key = item.client + '/' + item.target
      if (keys.has(key)) continue
      keys.add(key)
      pairs.push({ client: item.client, provider: item.target, awaitingArchive: true, ...totalRows([]) })
    }
  return pairs
}
function activityButtons(list) {
  return list
    .filter((f) => traces[f.id])
    .map((f) => {
      const model = f.model ? modelName(f.model) : '等待分配'
      const route = nameOf(f.client) + ' · ' + (f.provider ? nameOf(f.provider) : 'Magpie')
      const time = traces[f.id]?.time || ''
      return `<button type="button" class="active-route" data-live-record="${f.id}" aria-label="${time} ${route}，${model}，${directionLabel(f)}，定位请求"><span><strong>${route}</strong><small>${time} · ${model}</small></span><span class="live-phase" data-phase="${stageOf(f)}">${directionLabel(f)}</span></button>`
    })
    .join('')
}
const liveMarkup = new WeakMap()
function updateLiveContent(root, html) {
  if (liveMarkup.get(root) === html) return
  const focused = root.contains(document.activeElement) ? document.activeElement.dataset : null
  const top = root.scrollTop
  root.innerHTML = html
  liveMarkup.set(root, html)
  if (focused) {
    const button = [...root.querySelectorAll('button')].find((el) =>
      focused.liveRecord ? el.dataset.liveRecord === focused.liveRecord : el.dataset.node === focused.node
    )
    ;(button || root.querySelector('button'))?.focus({ preventScroll: true })
  }
  root.scrollTop = top
}
function liveOverview(live) {
  const local = live.filter(flowInFocus)
  const name =
    state.inspect === 'record' ? '当前请求' : state.focus && state.focus !== 'gateway' ? nameOf(state.focus) : ''
  const summary = name ? `<div class="local-count">${name} · ${local.length ? flowCounts(local) : '无在途'}</div>` : ''
  const extra = state.period.live
    ? [...auxiliary.values()]
        .reverse()
        .filter((r) => inPeriod(r.at))
        .map((r) => [
          { mcp: 'MCP 工具', search: '搜索', probe: '探测', pending: '来源待核对' }[r.purpose],
          clockStamp(r.at) + ' · ' + (r.phase === 'attempt_done' ? '尝试结束' : statusLabels[r.status] || '待核对'),
        ])
    : []
  const other = extra.length
    ? `<details class="extra-activity" ${document.querySelector('#live-entries details[open]') ? 'open' : ''}><summary>其他活动 · ${extra.length}</summary>${extra.map(([type, desc]) => `<div><span>${type}</span><span>${desc}</span></div>`).join('')}</details>`
    : ''
  updateLiveContent($('live-entries'), summary + activityButtons(live) + other)
  const badge = $('scope-feedback')
  badge.textContent = requestScope.summary || (name ? `${name} · ${local.length} 在途` : '')
  badge.hidden = !badge.textContent || !!state.playback || !state.period.live
  badge.toggleAttribute('data-completed', !!requestScope.summary)
}
