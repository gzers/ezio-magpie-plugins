'use strict'

const apiKey = document.querySelector('meta[name="vane-api"]').content
const archiveRecords = new Map(), traceRecords = new Map(), eventRecords = new Map(), samples = new Map()
let stream, windowRead, refreshTimer, completionTimer, sampleTimer, retryTimer, nextRender = 0, failures = 0, gatewayPID = null
let recordsChanged = false, sampleExpiry, traceTimer, lastCursor, lateTraceTimer, lastCheck = 0
const closedRequests = new Map(), traceVersions = new Map(), attemptHistory = new Map()
const phases = ['started','attempt','responding','attempt_done','done','dropped']
function remember(map, key, value, limit = 60) {
  map.delete(key)
  map.set(key, value)
  if (map.size > limit) map.delete(map.keys().next().value)
}
let traceRead = null, traceSeq = 0, traceAccess = 'loading'
let traceRefreshQueued = false
let reopenAfter = 0, noticedRestart = false
// Magpie Web issues a new proxied page address on a host restart. Only the
// parent can reopen it. Never navigate away from a draft or try a local port.
const webServiceFrame = window.parent !== window && location.pathname.includes('/_magpie/service/')
let snapshotMisses = 0
function noteSnapshot(ok) {
  if (!webServiceFrame) return
  snapshotMisses = ok ? 0 : snapshotMisses + 1
  const hint = snapshotMisses >= 3 ? '正在重连。若 Magpie Web 已重启，请刷新宿主页并重新打开 Vane。' : ''
  if (hint === webReconnectHint) return
  webReconnectHint = hint
  const note = document.querySelector('[data-web-reconnect]')
  if (note) note.hidden = !hint
}

async function api(path, signal) {
  const response = await fetch(`api/${path}`, { signal, headers: { 'X-Vane-Key': apiKey }, cache: 'no-store' })
  if (response.status === 401 && pageVisible() && !signal.aborted && performance.now() >= reopenAfter) {
    if (document.querySelector('#vane-options[open]')) {
      if (!noticedRestart) window.dispatchEvent(new Event('vane-service-renewed'));
      noticedRestart = true;
    } else {
      // WebKit can retain the document when reloading a sandboxed frame.
      // An interrupted WebKit navigation can leave this document alive.
      // Coalesce concurrent failures, but allow a fresh 401 to retry later.
      reopenAfter = performance.now() + 2500
      const next = new URL(location.href)
      next.searchParams.set('_vane', Date.now())
      next.searchParams.delete('_vane_retry')
      location.replace(next.href)
    }
  }
  if (!response.ok) throw Object.assign(Error(`Vane read ${response.status}`), { status: response.status })
  return response
}
const json = async (path, signal) => (await api(path, signal)).json()

function outputRate(route) {
  if (traceAccess !== 'ready' || route.phase !== 'responding') return null
  const pair = samples.get(`${route.id}:${route.attempt}`)
  if (!pair?.previous || performance.now() - pair.observed >= 3500) return null
  const { current, previous } = pair
  const elapsed = current.contentAt - previous.contentAt, tokens = current.estTok - previous.estTok
  return elapsed > 0 && tokens > 0 && previous.estTok > 0 ? tokens * 1000 / elapsed : null
}
// The stream may become completely silent after the last token. Its speed
// expires independently of the next packet and without rebuilding the map.
function expireReadings() {
  clearTimeout(sampleExpiry)
  const now = performance.now()
  let next = Infinity
  for (const {observed} of samples.values()) if (observed + 3500 > now) next = Math.min(next, observed + 3500)
  if (Number.isFinite(next)) sampleExpiry = setTimeout(() => {
    if (!pageVisible()) return
    renderModelReadings()
    expireReadings()
  }, Math.ceil(next - now))
}
function scheduleRender() {
  if (nextRender || !pageVisible()) return
  nextRender = requestAnimationFrame(() => {
    nextRender = 0
    if (recordsChanged) syncRecords()
    render()
  })
}
function evidence(r, current) {
  const target = r.provider || current?.provider ? endpoint('provider', r.provider || current.provider, r.providerName) : 'gateway'
  const when = r.at ?? current?.at
  const tries = (r.tries || []).map(t => ({ ...t, target: t.provider ? endpoint('provider', t.provider, t.providerName) : 'gateway', seat: safeText(t.seat),
    selected: safeText(t.selected), actualProvider: safeText(t.upstream), upstream: safeText(t.wire || t.model || t.selected), served: safeText(t.served),
    ms: t.ms || null, first: t.first || null,
    result: `${{ active: '等待上游', ok: '已答复', failure: '尝试失败', cancel: '已取消' }[t.state] || '结果未留存'}${t.httpStatus ? ` · HTTP ${t.httpStatus}` : ''}`,
  }))
  return { ...r, at: when, date: dateParts(when), time: clockStamp(when), client: endpoint('client', r.agent || current?.agent || ''),
    target, tries, model: safeText(r.model || current?.model), served: safeText(r.served),
    phase: current?.phase || r.phase, duration: r.ms ? r.ms / 1000 : null, ttft: r.ttft ? r.ttft / 1000 : null }
}
function activityOutcome(row) {
  if (row.canceled) return 'cancel'
  if (row.failed) return 'failure'
  if (row.status === 499) return 'cancel'
  return row.status >= 400 ? 'failure' : row.status >= 200 && row.status < 300 ? 'ok' : 'stale'
}
function applyAttemptEnd(tries, row) {
  const index = row.attempt - 1, attempt = tries[index]
  if (attempt?.state !== 'active' || (row.provider && attempt.target !== endpoint('provider', row.provider))) return
  tries[index] = { ...attempt, state: activityOutcome(row), httpStatus: row.status, ms: row.ms || attempt.ms,
    result: row.status ? `尝试结束 · HTTP ${row.status}` : '尝试结束' }
}
function motionOutcome(status) {
  return ['ok','fallback','retry'].includes(status) ? 'success' : ['failure','cancel'].includes(status) ? status : 'dropped'
}
function observedAttempts(row, previous) {
  const tries = previous?.tries.slice() ?? []
  // A retry can arrive before the detailed trace or without permission to
  // read it. Retain the original observed attempt index and its channel.
  for (const part of attemptHistory.get(row.id)?.values() || []) {
    const index = part.attempt - 1
    if (index < 0 || index >= 128 || !part.provider) continue
    while (tries.length <= index) tries.push({ target:'gateway', upstream:'', state:'stale', result:'尝试轨迹待同步', ms:null, first:null })
    const target = endpoint('provider', part.provider)
    const existing = tries[index]
    const item = existing.target === target ? existing : { target, upstream:safeText(part.model), state:'active', ms:null, first:null, result:'等待上游' }
    tries[index] = part.ttft && !item.first ? { ...item, first:part.ttft } : item
    if (part.phase === 'attempt_done') applyAttemptEnd(tries, part)
    else if (part.phase === 'responding' && item.state === 'active') tries[index] = { ...item, first:item.first || part.ttft || null, result:'正在接收上游输出' }
  }
  return tries
}
function syncRecords() {
  recordsChanged = false
  const merged = new Map(archiveRecords)
  for (const [id, event] of eventRecords) {
    const saved = merged.get(id)
    if (!saved || saved.at < event.at) merged.set(id, event)
  }
  for (const [id, trace] of traceRecords) {
    const previous = merged.get(id)
    // An in-progress trace is observational, not an independent source of
    // live routes. Never revive a completed event or obsolete snapshot.
    if (trace.status === 'active' && !previous && !activityRows.has(id)) continue
    const terminal = previous && previous.status !== 'active' &&
      (['active','stale'].includes(trace.status) || previous.source === 'ledger' || (['failure','cancel'].includes(previous.status) && motionOutcome(trace.status)==='success')) ? previous : null
    let record = { ...trace, usage: trace.usage?.length ? trace.usage : previous?.usage, cost: previous?.cost }
    if (terminal) {
      record = { ...record, status: terminal.status, phase: terminal.phase, duration: terminal.duration ?? record.duration,
        ttft: terminal.ttft ?? record.ttft, target: terminal.target, httpStatus: terminal.httpStatus || record.httpStatus }
      const attemptEnd = eventRecords.get(id)?.attemptEnd
      if (attemptEnd) {
        record.tries = record.tries.slice()
        applyAttemptEnd(record.tries, attemptEnd)
      }
    }
    if (terminal && terminal.status === 'ok' && ['fallback','retry'].includes(trace.status)) record.status = trace.status
    if (eventRecords.has(id) && !archiveRecords.has(id)) record.awaitingArchive = true
    merged.set(id, record)
  }
  for (const [id, row] of merged) {
    if (eventRecords.has(id) && row.status !== 'active') requestScope.correct(id, motionOutcome(row.status))
  }
  for (const row of activityRows.values()) {
    const saved = merged.get(row.id)
    const previous = saved?.source === 'ledger' && saved.at < row.at ? null : saved
    const active = evidence({ ...row, status: 'active', source: 'activity' }, row)
    const tries = observedAttempts(row, previous)
    const attempt = tries[row.attempt - 1]
    const first = attempt?.offset != null && row.ttft ? (attempt.offset + row.ttft) / 1000 : null
    const detail = previous?.source === 'trace' ? previous : active
    merged.set(row.id, { ...detail, status:'active', target:row.provider ? active.target : 'gateway', client:active.client,
      phase:row.phase, attempt:row.attempt, ttft:detail.ttft ?? first, tries, incomplete: !previous || (previous.tries.length < row.attempt) })
  }
  const opened = state.inspect === 'record' && traces[state.selected]
  if (opened && inPeriod(opened.at)) {
    const current = merged.get(opened.id)
    if (!current || (opened.source === 'trace' && !traceRecords.has(opened.id) && !activityRows.has(opened.id))) {
      const status = opened.status !== 'active' && opened.status !== 'stale' ? opened.status : current?.status ?? 'stale'
      merged.set(opened.id, { ...opened, cost: current?.cost ?? opened.cost, status,
        duration: opened.duration ?? current?.duration ?? null, ttft: opened.ttft ?? current?.ttft ?? null, heldSnapshot: true })
    }
  }
  for (const key of Object.keys(traces)) if (!merged.has(key)) delete traces[key]
  for (const [id, item] of merged) traces[id] = item
}

function resetArchive() {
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
}
function selectArchive() {
  resetArchive()
  refreshArchive()
}
function rollover() {
  const before = state.period
  const next = readPeriod(before.key, before.from, before.to)
  state.period = next
  if (expireSelection()) scheduleRender()
  const byDay = ['today', 'yesterday', '7d', '30d', 'custom'].includes(next.key)
  if (before.request === next.request && (!byDay ||
      (before.start === next.start && before.end === next.end && before.live === next.live))) return false
  // Never show yesterday's totals under a new heading.
  requestScope.reset()
  resetArchive()
  scheduleRender()
  return true
}
async function refreshArchive() {
  clearTimeout(refreshTimer)
  windowRead?.abort()
  if (!pageVisible()) return
  if (calendarReady) rollover()
  const controller = new AbortController()
  windowRead = controller
  const { signal } = controller
  const readIsCurrent = () => windowRead === controller && !signal.aborted
  try {
    const result = await json(`summary?window=${encodeURIComponent(state.period.request)}`, signal)
    if (!readIsCurrent()) return
    calendarReady = true
    if (setDisplayZone(result.timeZone, result.dayStart)) {
      for (const records of [archiveRecords, eventRecords, traceRecords]) {
        for (const record of records.values()) {
          record.date = dateParts(record.at)
          record.time = clockStamp(record.at)
        }
      }
    }
    if (rollover()) return refreshArchive()
    if (archiveState !== 'ready') {
      archiveSummary = result
      scheduleRender()
    }
    const full = await json(`archive?window=${encodeURIComponent(state.period.request)}&share=1`, signal)
    if (!readIsCurrent()) return
    if (rollover()) return refreshArchive()
    archiveSummary = { ...full.summary, earliest: full.earliest }
    archiveP50 = full.p50
    archiveP50Series = full.p50Series
    timedCount = full.timed
    archiveRows = full.pairs.map(row => ({ ...row, client: endpoint('client', row.agent), provider: endpoint('provider', row.provider, row.providerName) }))
    archiveRecords.clear()
    for (const r of full.records) {
      archiveRecords.set(r.id, evidence(r))
      if (auxiliary.get(r.id)?.purpose === 'pending') auxiliary.delete(r.id)
    }
    archiveState = 'ready'
    syncRecords()
    scheduleRender()
    window.dispatchEvent(new Event('vane-endpoints'))
    // Roll time windows forward during quiet periods, too.
    const delay = nextArchiveDelay(state.period)
    if (Number.isFinite(delay)) refreshTimer = setTimeout(refreshArchive, delay)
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
        gatewayPID = delta.pid
        clearEpoch()
        stream.abort()
        connection = 'offline'
        scheduleRender()
        retryTimer = setTimeout(connect, 0)
        return
      }
      let changed = traceAccess !== 'ready', readings = false
      traceAccess = 'ready'
      const { routes, ids, seq, pid } = delta
      gatewayPID = pid
      traceSeq = seq
      const currentIDs = new Set(ids)
      for (const id of traceRecords.keys()) if (!currentIDs.has(id)) {
        traceRecords.delete(id); traceVersions.delete(id); changed = true
      }
      for (const record of routes) {
        if (!record.id || record.at === null) continue
        const { id, purpose, contentAt, estTok } = record
        const active = activityRows.get(id)
        const extra = auxiliary.get(id)
        if (purpose !== 'model') {
          const last = extra || active
          if (!last || last.purpose !== purpose || last.status !== record.status) changed = true
          remember(auxiliary, id, { purpose, at:record.at, phase:record.status === 'active' ? last?.phase : 'done', status:record.status })
          if (active) { activityRows.delete(id); attemptHistory.delete(id); requestScope.reset() }
          if (eventRecords.delete(id)) { requestScope.reset(); changed = true }
          traceRecords.delete(id); traceVersions.delete(id)
          continue
        }
        if (extra?.purpose === 'pending') {
          auxiliary.delete(id)
          if (extra.phase === 'attempt_done' && record.status === 'active' && !closedRequests.has(id)) rememberActivity(extra.row)
          changed = true
        }
        if (active?.phase === 'responding' && active.attempt === record.tries.length && contentAt && estTok) {
          const key = `${id}:${active.attempt}`
          const old = samples.get(key)
          // Repeating the same estimate is not new throughput evidence.
          if (!old || (contentAt > old.current.contentAt && estTok > old.current.estTok)) {
            samples.set(key, { previous: old?.current, current:{ contentAt, estTok }, observed: performance.now() })
            readings = true
          }
        }
        const version = JSON.stringify({...record, contentAt:undefined, estTok:undefined})
        if (traceVersions.get(id) === version) continue
        traceVersions.set(id, version)
        traceRecords.set(id, evidence(record, active))
        changed = true
      }
      const liveSampleKeys = new Set([...activityRows.values()].map(row => `${row.id}:${row.attempt}`))
      for (const key of samples.keys()) if (!liveSampleKeys.has(key)) { samples.delete(key); readings = true }
      if (readings) expireReadings()
      if (changed) { recordsChanged = true; scheduleRender() }
      else if (readings && paintedBoard) renderModelReadings()
    } catch (error) {
      if (!sessionMatches(signal)) return
      const next = error.status === 403 ? 'denied' : 'unavailable'
      if (next === traceAccess) return
      traceAccess = next
      samples.clear()
      scheduleRender()
    }
  })()
  traceRead = { signal, job }
  try { await job } finally {
    if (traceRead?.job === job) {
      traceRead = null
      if (traceRefreshQueued && sessionMatches(signal)) {
        traceRefreshQueued = false
        void readTrace(signal)
      }
    }
  }
}
function sampleActive(signal) {
  if (sampleTimer || !sessionMatches(signal) || ![...activityRows.values()].some(r => r.phase === 'responding')) return
  sampleTimer = setTimeout(async () => {
    sampleTimer = 0
    await readTrace(signal)
    sampleActive(signal)
  }, 750)
}
function checkLateEvidence(signal) {
  if (lateTraceTimer) return
  const retry = () => {
    lateTraceTimer = 0
    if (!sessionMatches(signal)) return
    const pending = [...auxiliary.values()].some(row => row.purpose === 'pending')
    if (pending || [...activityRows.values()].some(row => !traceRecords.has(row.id))) {
      refreshTrace(signal)
      if (performance.now()-lastCheck < 3500) lateTraceTimer = setTimeout(retry, 1250)
    }
  }
  lateTraceTimer = setTimeout(retry, 800)
}
function refreshTrace(signal) {
  if (traceRead?.signal === signal) { traceRefreshQueued = true; return }
  if (traceTimer) return
  traceTimer = setTimeout(() => {
    traceTimer = 0
    if (sessionMatches(signal)) void readTrace(signal)
  }, 0)
}
function clearEpoch() {
  lastCursor = null
  activityRows.clear(); closedRequests.clear(); eventRecords.clear(); auxiliary.clear()
  attemptHistory.clear(); traceRecords.clear(); traceVersions.clear(); samples.clear()
  requestScope.reset()
  clearTimeout(lateTraceTimer); lateTraceTimer = 0
  clearTimeout(traceTimer); traceTimer = 0
  clearTimeout(sampleTimer); sampleTimer = 0
  clearTimeout(sampleExpiry)
}
function requestRef(row) {
  return { id:row.id, client:endpoint('client', row.agent), provider:row.provider ? endpoint('provider', row.provider) : null }
}
function purposeOf(row, prior) {
  if (auxiliary.get(row.id)?.purpose === 'pending' && ['started','attempt','responding'].includes(row.phase)) auxiliary.delete(row.id)
  return row.purpose || traceRecords.get(row.id)?.purpose ||
    (archiveRecords.has(row.id) || prior ? 'model' : auxiliary.get(row.id)?.purpose) ||
    (['started','attempt','responding'].includes(row.phase) ? 'model' : 'pending')
}
function receive(row, signal, snapshot = false) {
  if (!row.id || !row.phase || row.at === null || closedRequests.has(row.id)) return
  // A newly started host can reuse an old numeric ID. Only an observation
  // from this same or a later request can supersede its in-flight state.
  const archived = archiveRecords.get(row.id), traced = traceRecords.get(row.id)
  if (row.phase !== 'done' && row.phase !== 'dropped' && !activityRows.has(row.id) &&
      (archived?.at >= row.at || (traced?.at >= row.at && traced.status !== 'active'))) return
  const last = activityRows.get(row.id)
  const terminal = row.phase === 'done' || row.phase === 'dropped'
  if (last && (((!terminal || row.attempt) && row.attempt < last.attempt) || (!terminal && row.attempt === last.attempt && phases.indexOf(row.phase) < phases.indexOf(last.phase)))) return
  if (last) row = { ...row, agent:row.agent || last.agent, provider:row.provider || (row.attempt === last.attempt ? last.provider : '') }
  snapshotAt = Date.now()
  const purpose = purposeOf(row, last)
  requestDiagnostics.capture(row, purpose)
  if (terminal) remember(closedRequests, row.id, true, 1024)
  if (purpose !== 'model') {
    if (last) { activityRows.delete(row.id); attemptHistory.delete(row.id); requestScope.reset() }
    remember(auxiliary, row.id, { purpose, at:row.at, phase:row.phase, status:terminal ? activityOutcome(row) : 'active',
      row:purpose === 'pending' && !terminal ? row : undefined })
    if (!snapshot && terminal && purpose === 'pending') queueArchive()
  } else if (terminal) {
    const attemptEnd = last?.phase === 'attempt_done' && last.attempt === row.attempt ? last : null
    const record = evidence({ ...row, status:row.phase === 'dropped' ? 'stale' : activityOutcome(row),
      source:'activity', ttft:0, httpStatus:row.status, attemptEnd, awaitingArchive:row.phase === 'done' })
    const prior = traces[row.id]
    // An entire retry can happen before the next animation frame. The last
    // painted row may not yet contain even the first try.
    record.tries = observedAttempts(row, prior)
    applyAttemptEnd(record.tries, attemptEnd || row)
    activityRows.delete(row.id)
    attemptHistory.delete(row.id)
    samples.delete(`${row.id}:${last?.attempt}`)
    remember(eventRecords, row.id, record)
    // Never offer success when a known terminal observation already contradicts it.
    const knownFailure = traced?.at >= row.at && ['failure', 'cancel'].includes(traced.status)
    const final = archived?.at >= row.at ? archived : knownFailure ? traced : record
    if (!snapshot && last) requestScope.finish(requestRef(row), motionOutcome(final.status))
    if (!snapshot && row.phase === 'done') queueArchive()
  } else {
    if (!snapshot) requestScope.arrival(requestRef(row))
    rememberActivity(row)
  }
  if (snapshot) return
  if (terminal || row.phase === 'attempt_done' || row.phase === 'attempt') refreshTrace(signal)
  if (purpose === 'pending' || row.phase === 'attempt') { lastCheck = performance.now(); checkLateEvidence(signal) }
  sampleActive(signal)
  recordsChanged = true
  scheduleRender()
}
function rememberActivity(row) {
  const previous = activityRows.get(row.id)
  if (previous && (row.attempt !== previous.attempt || row.phase !== 'responding')) samples.delete(`${row.id}:${previous.attempt}`)
  activityRows.set(row.id, row)
  if (!attemptHistory.has(row.id)) attemptHistory.set(row.id, new Map())
  if (row.attempt) {
    const attempts = attemptHistory.get(row.id)
    const first = row.ttft || attempts.get(row.attempt)?.ttft
    remember(attempts, row.attempt, first ? { ...row, ttft:first } : row, 128)
  }
  if (row.agent) endpoint('client', row.agent)
  if (row.provider) endpoint('provider', row.provider)
}
function cursorOf(value) {
  const [epoch, number] = String(value).split(':')
  return { epoch, seq:Number(number) }
}
async function follow(signal, cursor) {
  // A stalled socket can keep showing an old request. Wait three 15 s heartbeats
  // and abort only this read, leaving the session in charge of reconnecting.
  const silenceLimit = 45000
  const transport = new AbortController()
  let heardAt = Date.now(), timer, reader
  const expired = elapsed => elapsed >= silenceLimit || elapsed < 0
  function cancel() {
    clearTimeout(timer)
    // WebKit can leave an already-open read pending after fetch aborts.
    reader?.cancel().catch(() => {})
    transport.abort()
  }
  function check() {
    const elapsed = Date.now() - heardAt
    if (expired(elapsed)) cancel()
    else timer = setTimeout(check, silenceLimit - elapsed)
  }
  signal.addEventListener('abort', cancel, { once: true })
  timer = setTimeout(check, silenceLimit)
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    const response = await api(`events?after=${encodeURIComponent(cursor)}`, transport.signal)
    reader = response.body.getReader()
    while (sessionMatches(signal) && !transport.signal.aborted) {
      const { done, value } = await reader.read()
      // On resume a queued pre-sleep chunk can beat the overdue timer.
      if (done || expired(Date.now() - heardAt) || transport.signal.aborted || !sessionMatches(signal)) break
      buffer += decoder.decode(value, { stream: true })
      let end
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (block.startsWith('event: reset')) return
        if (block.startsWith('event: heartbeat\n')) heardAt = Date.now()
        if (block.startsWith('event: route')) {
          const row = JSON.parse(block.slice(block.indexOf('data: ') + 6))
          heardAt = Date.now()
          if (row.cursor) {
            const next = cursorOf(row.cursor)
            if (next.epoch !== lastCursor.epoch || next.seq > lastCursor.seq + 1) return
            if (next.seq <= lastCursor.seq) continue
            lastCursor = next
          }
          receive(row, signal)
        }
      }
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!transport.signal.aborted) cancel()
  }
}
async function connect() {
  clearTimeout(retryTimer)
  stream?.abort()
  if (!pageVisible()) return
  const controller = new AbortController()
  stream = controller
  const { signal } = controller
  let accepted = false
  try {
    const snapshot = await json('snapshot', AbortSignal.any([signal, AbortSignal.timeout(12000)]))
    if (!sessionMatches(signal)) return
    const cursor = cursorOf(snapshot.cursor)
    if (lastCursor && cursor.epoch !== lastCursor.epoch) clearEpoch()
    if (lastCursor && cursor.seq < lastCursor.seq) throw Error('stale snapshot')
    lastCursor = cursor
    const previousIDs = new Set(activityRows.keys())
    for (const [id, row] of auxiliary) if (row.status === 'active') auxiliary.delete(id)
    requestScope.reset()
    activityRows.clear()
    attemptHistory.clear()
    samples.clear()
    traceRecords.clear()
    traceVersions.clear()
    traceSeq = 0
    traceRefreshQueued = false
    traceAccess = 'loading'
    for (const row of snapshot.routes) {
      if (row.phase === 'attempt_done' && previousIDs.has(row.id) && !row.purpose) row.purpose = 'model'
      receive(row, signal, true)
    }
    snapshotAt = Date.now()
    connection = 'online'
    accepted = true
    noteSnapshot(true)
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
  if (!accepted) noteSnapshot(false)
  requestScope.reset()
  vaneBirdMotion.suspend()
  controller.abort()
  clearTimeout(lateTraceTimer); lateTraceTimer = 0
  clearTimeout(traceTimer); traceTimer = 0
  clearTimeout(sampleExpiry)
  clearTimeout(sampleTimer)
  sampleTimer = 0
  scheduleRender()
  retryTimer = setTimeout(connect, Math.min(10000, 500 * 2 ** failures++))
}
let lastVisible = pageVisible()
function visibilityChanged() {
  requestDiagnostics.capture()
  const visible = pageVisible()
  if (lastVisible !== visible) {
    lastVisible = visible
    window.dispatchEvent(new Event('vane-visibilitychange'))
  }
  if (visible) {
    scheduleRender() // Resume the visual clock even while a fresh snapshot is pending.
    if (!stream || stream.signal.aborted) void connect()
    return
  }
  vaneBirdMotion.suspend()
  stream?.abort()
  windowRead?.abort()
  clearTimeout(refreshTimer)
  clearTimeout(completionTimer)
  completionTimer = 0
  clearTimeout(sampleTimer)
  sampleTimer = 0
  clearTimeout(retryTimer)
  clearTimeout(lateTraceTimer); lateTraceTimer = 0
  clearTimeout(traceTimer); traceTimer = 0
  clearTimeout(sampleExpiry)
  requestScope.reset()
  cancelAnimationFrame(nextRender)
  nextRender = 0
  if (connection === 'online') connection = 'offline'
  renderMotion()
  drawWires()
  schedulePlayback()
}
document.addEventListener('visibilitychange', visibilityChanged)
window.addEventListener('pagehide', () => { pageActive = false; visibilityChanged() })
window.addEventListener('pageshow', () => { pageActive = true; visibilityChanged() })
window.addEventListener('message', event => {
  const message = event.data
  if (window.parent === window || event.source !== window.parent || message?.magpie !== 1) return
  if (message.event === 'visibility' && typeof message.data?.visible === 'boolean') {
    hostVisible = message.data.visible
    visibilityChanged()
  }
})
void connect()
