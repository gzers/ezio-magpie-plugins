'use strict'

const apiKey = document.querySelector('meta[name="vane-api"]').content
const archiveRecords = new Map(), traceRecords = new Map(), eventRecords = new Map(), samples = new Map()
const dynamicNodes = new Map()
const agentIcons = { codex: 'codex', claude: 'claude', opencode: 'opencode' }
let stream, windowRead, refreshTimer, completionTimer, sampleTimer, retryTimer, nextRender = 0, failures = 0, gatewayPID = null
let traceRead = null, terminalTimer, traceSeq = 0
let reopening = false

function endpoint(role, value, label) {
  const key = value.trim().toLowerCase()
  if (role === 'client') {
    const id = !key ? 'unknown' : ['api', 'shared', '共用入口'].includes(key) ? 'shared' : agentIcons[key]
    if (typeof id === 'string') {
      const glyph = preferences.icons?.[`client:${id}`]
      if (glyph) nodes[id].file = `${glyph}.svg`
      return id
    }
  }
  const idKey = `${role}:${key}`
  if (!dynamicNodes.has(idKey)) {
    const id = `${role}${dynamicNodes.size}`
    const known = Object.values(nodes).find(node => node.name.toLowerCase() === key)
    const glyph = preferences.icons?.[idKey]
    nodes[id] = { name: safeText(value) || '渠道未识别', color: known?.color || (role === 'client' ? 'purple' : ['teal', 'blue', 'gold'][dynamicNodes.size % 3]), file: glyph ? `${glyph}.svg` : known?.file || 'unidentified.svg' }
    dynamicNodes.set(idKey, id)
  }
  const id = dynamicNodes.get(idKey)
  if (label) nodes[id].name = safeText(label)
  return id
}
function safeText(value) {
  return String(value || '').replace(/[<>&"']/g, c => ({ '<': '‹', '>': '›', '&': '＆', '"': '″', "'": '′' })[c])
}
async function api(path, signal) {
  const response = await fetch(`api/${path}`, { signal, headers: { 'X-Vane-Key': apiKey }, cache: 'no-store' })
  if (response.status === 401 && pageVisible() && !signal.aborted && !reopening) {
    // WebKit can retain the document when reloading a sandboxed service frame.
    reopening = true
    const next = new URL(location.href)
    next.searchParams.set('_vane', Date.now())
    next.searchParams.delete('_vane_retry')
    location.replace(next.href)
  }
  if (!response.ok) throw Error(`Vane read ${response.status}`)
  return response
}
const json = async (path, signal) => (await api(path, signal)).json()

function outputRate(route) {
  const pair = samples.get(`${route.id}:${route.attempt}`)
  if (!pair?.previous || performance.now() - pair.observed > 3500) return null
  const { current, previous } = pair
  const elapsed = current.contentAt - previous.contentAt, tokens = current.estTok - previous.estTok
  return elapsed > 0 && tokens > 0 && previous.estTok > 0 ? tokens * 1000 / elapsed : null
}
function scheduleRender() {
  if (nextRender || !pageVisible()) return
  nextRender = requestAnimationFrame(() => { nextRender = 0; render() })
}
function evidence(r, current) {
  const target = endpoint('provider', r.provider || current?.provider || '', r.providerName)
  const when = r.at ?? current?.at
  const tries = (r.tries || []).map(t => ({ target: endpoint('provider', t.provider, t.providerName), seat: safeText(t.seat),
    upstream: safeText(t.model) || '未记录', served: safeText(t.served), httpStatus: t.httpStatus,
    ms: t.ms || null, first: t.first || null, net: t.net, state: t.state,
    result: `${{ active: '等待上游', ok: '已答复', failure: '尝试失败', cancel: '已取消' }[t.state]}${t.httpStatus ? ` · HTTP ${t.httpStatus}` : ''}${t.served ? ` · 回报 ${safeText(t.served)}` : ''}`,
  }))
  const candidates = (r.order || []).map(s => [nameOf(endpoint('provider', s.provider, s.providerName)), safeText(s.seat), safeText(s.model)].filter(Boolean).join(' '))
  return { id: r.id, at: when, date: dateParts(when), time: clockStamp(when), client: endpoint('client', r.agent || current?.agent || ''),
    target, tries, order: candidates.length ? `候选顺序 ${candidates.join(' → ')}` : '候选顺序未留存',
    model: safeText(r.model || current?.model), served: safeText(r.served), swapped: r.swapped,
    status: r.status, phase: current?.phase, duration: r.ms ? r.ms / 1000 : null, ttft: r.ttft ? r.ttft / 1000 : null,
    usage: r.usage, prompt: r.prompt }
}
function syncRecords() {
  const merged = new Map(archiveRecords)
  for (const [id, event] of eventRecords) if (!merged.has(id)) merged.set(id, event)
  for (const [id, trace] of traceRecords) {
    const previous = merged.get(id)
    if (trace.status === 'active' && previous && previous.status !== 'active') continue
    merged.set(id, { ...trace, usage: trace.usage?.length ? trace.usage : previous?.usage })
  }
  for (const row of activityRows.values()) {
    const previous = merged.get(row.id)
    if (!previous) merged.set(row.id, evidence({ ...row, status: 'active' }, row))
  }
  for (const key of Object.keys(traces)) if (!merged.has(key)) delete traces[key]
  for (const [id, item] of merged) traces[id] = item
}

function selectArchive() {
  clearTimeout(completionTimer)
  completionTimer = 0
  archiveRows = []
  archiveSummary = null
  archiveP50 = null
  archiveP50Series = []
  timedCount = 0
  archiveState = 'loading'
  archiveRecords.clear()
  syncRecords()
  refreshArchive()
}
async function refreshArchive() {
  clearTimeout(refreshTimer)
  windowRead?.abort()
  if (!pageVisible()) return
  const controller = new AbortController()
  windowRead = controller
  const { signal } = controller
  const readIsCurrent = () => windowRead === controller && !signal.aborted
  let selected = state.period
  try {
    const result = await json(`summary?window=${encodeURIComponent(selected.request)}`, signal)
    if (!readIsCurrent()) return
    zone = result.timeZone
    selected = readPeriod(selected.key, selected.from, selected.to)
    if (selected.request !== state.period.request) {
      state.period = selected
      selectArchive()
      return
    }
    state.period = selected
    archiveSummary = result
    scheduleRender()
    const full = await json(`archive?window=${encodeURIComponent(selected.request)}`, signal)
    if (!readIsCurrent()) return
    archiveSummary = { ...full.summary, earliest: full.earliest }
    archiveP50 = full.p50
    archiveP50Series = full.p50Series
    timedCount = full.timed
    archiveRows = full.pairs.map(row => ({ ...row, client: endpoint('client', row.agent), provider: endpoint('provider', row.provider, row.providerName) }))
    archiveRecords.clear()
    for (const r of full.records) archiveRecords.set(r.id, evidence(r))
    archiveState = 'ready'
    syncRecords()
    scheduleRender()
    // Roll time windows forward during quiet periods, too.
    if (state.period.live) refreshTimer = setTimeout(refreshArchive, 60000)
  } catch {
    if (!readIsCurrent()) return
    archiveState = 'error'
    scheduleRender()
    refreshTimer = setTimeout(refreshArchive, 4000)
  } finally {
    if (windowRead === controller) windowRead = null
  }
}
function queueArchive() {
  if (completionTimer || !state.period.live) return
  // A busy stream still refreshes the ledger periodically. A single completion
  // never restarts an archive read already in progress.
  completionTimer = setTimeout(() => {
    completionTimer = 0
    if (windowRead) queueArchive()
    else if (state.period.live) refreshArchive()
  }, 1500)
}
function sessionMatches(signal) { return stream?.signal === signal && !signal.aborted && pageVisible() }
async function readTrace(signal) {
  if (traceRead?.signal === signal) return traceRead.job
  const job = (async () => {
    try {
      let delta = await json(`trace?after=${traceSeq}`, signal)
      if (!sessionMatches(signal)) return
      if (gatewayPID !== null && gatewayPID !== delta.pid) {
        samples.clear()
        eventRecords.clear()
        traceRecords.clear()
        delta = await json('trace', signal)
        if (!sessionMatches(signal)) return
      }
      const { routes, ids, seq, pid } = delta
      gatewayPID = pid
      traceSeq = seq
      const currentIDs = new Set(ids)
      for (const id of traceRecords.keys()) if (!currentIDs.has(id)) traceRecords.delete(id)
      for (const record of routes) {
        if (!record.id || record.at === null) continue
        const active = activityRows.get(record.id)
        if (active?.phase === 'responding' && active.attempt === record.tries.length) {
          const key = `${record.id}:${active.attempt}`
          const old = samples.get(key)
          if (record.contentAt > (old?.current.contentAt || 0)) samples.set(key, { previous: old?.current, current: record, observed: performance.now() })
        }
        traceRecords.set(record.id, evidence(record, active))
      }
      const liveSampleKeys = new Set([...activityRows.values()].map(row => `${row.id}:${row.attempt}`))
      for (const key of samples.keys()) if (!liveSampleKeys.has(key)) samples.delete(key)
      syncRecords()
      scheduleRender()
    } catch {
      // Snapshot and ledger remain usable when the trace API is unavailable.
    }
  })()
  traceRead = { signal, job }
  try { await job } finally { if (traceRead?.job === job) traceRead = null }
}
function sampleActive(signal) {
  if (sampleTimer || !sessionMatches(signal) || ![...activityRows.values()].some(r => r.phase === 'responding')) return
  sampleTimer = setTimeout(async () => {
    sampleTimer = 0
    await readTrace(signal)
    sampleActive(signal)
  }, 750)
}
function setTerminal(row) {
  terminalSignal = { phase: row.phase, id: row.id, result: row.failed ? 'failure' : row.status === 499 ? 'cancel' : row.phase === 'done' ? 'success' : null }
  clearTimeout(terminalTimer)
  terminalTimer = setTimeout(() => { terminalSignal = null; scheduleRender() }, 900)
}
function receive(row, signal) {
  if (!row.id || !row.phase || row.at === null) return
  snapshotAt = Date.now()
  const terminal = row.phase === 'done' || row.phase === 'dropped'
  if (terminal) {
    activityRows.delete(row.id)
    setTerminal(row)
    const status = row.phase === 'dropped' ? 'stale' : row.status === 499 ? 'cancel' : row.failed ? 'failure' : 'ok'
    eventRecords.set(row.id, evidence({ ...row, status, ttft: 0 }))
    if (eventRecords.size > 60) eventRecords.delete(eventRecords.keys().next().value)
    if (row.phase === 'done') queueArchive()
  } else activityRows.set(row.id, row)
  if (terminal || row.phase === 'attempt_done' || row.phase === 'attempt') void readTrace(signal)
  sampleActive(signal)
  syncRecords()
  scheduleRender()
}
async function follow(signal, cursor) {
  const response = await api(`events?after=${encodeURIComponent(cursor)}`, signal)
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let buffer = ''
  try {
    while (sessionMatches(signal)) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let end
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (block.startsWith('event: reset')) return
        if (block.startsWith('event: route')) receive(JSON.parse(block.slice(block.indexOf('data: ') + 6)), signal)
      }
    }
  } finally { await reader.cancel().catch(() => {}) }
}
async function connect() {
  stream?.abort()
  if (!pageVisible()) return
  const controller = new AbortController()
  stream = controller
  const { signal } = controller
  try {
    const snapshot = await json('snapshot', signal)
    if (!sessionMatches(signal)) return
    activityRows.clear()
    samples.clear()
    traceRecords.clear()
    traceSeq = 0
    for (const row of snapshot.routes) if (row.id && row.at !== null) activityRows.set(row.id, row)
    snapshotAt = Date.now()
    connection = 'online'
    failures = 0
    refreshArchive()
    void readTrace(signal)
    sampleActive(signal)
    syncRecords()
    scheduleRender()
    await follow(signal, snapshot.cursor)
  } catch {
    // If the gateway restarts or a cursor falls out of retention, resnapshot.
  }
  if (!sessionMatches(signal)) return
  connection = 'offline'
  clearTimeout(sampleTimer)
  sampleTimer = 0
  scheduleRender()
  retryTimer = setTimeout(connect, Math.min(10000, 500 * 2 ** failures++))
}
function visibilityChanged() {
  if (pageVisible()) {
    if (!stream || stream.signal.aborted) void connect()
    return
  }
  stream?.abort()
  windowRead?.abort()
  clearTimeout(refreshTimer)
  clearTimeout(completionTimer)
  completionTimer = 0
  clearTimeout(sampleTimer)
  sampleTimer = 0
  clearTimeout(retryTimer)
  clearTimeout(terminalTimer)
  terminalSignal = null
  cancelAnimationFrame(nextRender)
  nextRender = 0
  if (connection === 'online') connection = 'offline'
  renderMotion()
  drawWires()
  schedulePlayback()
}
document.addEventListener('visibilitychange', visibilityChanged)
window.addEventListener('pagehide', () => { hostVisible = false; visibilityChanged() })
window.addEventListener('pageshow', () => { hostVisible = true; visibilityChanged() })
window.addEventListener('message', event => {
  const message = event.data
  if (window.parent === window || event.source !== window.parent || message?.magpie !== 1) return
  if (message.event === 'visibility' && typeof message.data?.visible === 'boolean') {
    hostVisible = message.data.visible
    visibilityChanged()
  }
})
void connect()
