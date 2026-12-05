'use strict'

// Each group is a different mock request. Only the first one changes provider.
const phaseExamples = [
  { id: 'arrival', group: '跨渠道应答', client: 'codex', phase: 'started', label: '收到请求' },
  { id: 'dispatch', group: '跨渠道应答', client: 'codex', provider: 'newapi', attempt: 1, phase: 'attempt', label: '发往 NewAPI' },
  { id: 'attempt-end', group: '跨渠道应答', client: 'codex', provider: 'newapi', attempt: 1, phase: 'attempt_done', limited: true, label: '首次尝试结束 · 429' },
  { id: 'reroute', group: '跨渠道应答', client: 'codex', provider: 'krill', attempt: 2, previousProvider: 'newapi', phase: 'attempt', label: '改道至 Krill-1' },
  { id: 'output', group: '跨渠道应答', client: 'codex', provider: 'krill', attempt: 2, phase: 'responding', label: '收到首内容' },
  { id: 'success', group: '跨渠道应答', client: 'codex', provider: 'krill', attempt: 2, phase: 'done', result: 'success', label: '请求已答复' },
  { id: 'failure', group: '其他请求的结果', client: 'claude', provider: 'a6', attempt: 1, phase: 'done', result: 'failure', label: '最终错误 · 503' },
  { id: 'cancel', group: '其他请求的结果', client: 'opencode', provider: 'a6', attempt: 1, phase: 'done', result: 'cancel', label: '客户端已取消' },
  { id: 'dropped', group: '其他请求的结果', client: 'opencode', provider: 'newapi', attempt: 1, phase: 'dropped', label: '跟踪已移出 · 结果未知' },
]

function selectedExample() {
  return state.period.live && state.scene === 'phases' ? phaseExamples[state.phaseStep] : null
}

function routeSignal() {
  const step = playbackStep()
  if (step) {
    const record = traces[state.selected], attempt = record.tries[step.attempt]
    const previous = record.tries[step.attempt - 1]
    const last = step.terminal && step.attempt === record.tries.length - 1
    return {
      phase: last ? 'done' : step.terminal ? 'attempt_done' : 'attempt',
      limited: !last && step.terminal && attempt.httpStatus === 429,
      result: last ? (record.status === 'failure' ? 'failure' : 'success') : null,
      turn: Boolean(!step.terminal && previous && previous.target !== attempt.target),
      seatChange: Boolean(!step.terminal && previous && previous.target === attempt.target && previous.seat && attempt.seat && previous.seat !== attempt.seat),
      client: record.client, provider: attempt.target,
    }
  }
  if (!state.period.live) return { phase: 'idle' }
  const example = selectedExample()
  if (example) return { ...example, turn: Boolean(example.previousProvider && example.previousProvider !== example.provider) }
  const active = liveFlows().filter(flowInFocus)
  if (active.length) return active.find(flow => flow.phase === 'responding') || active[0]
  const quiet = { offline: 'offline', empty: 'empty', shared: 'unknown', seats: 'idle' }
  return { phase: quiet[state.scene] || 'idle' }
}

// An interrupted transition restarts from the currently painted values. The wing clock keeps its phase.
const flightEnergy = { started: .29, attempt: .51, responding: .7, attempt_done: .27, done: .2, dropped: .12, idle: .19, unknown: .15, offline: 0, empty: 0 }
const flightChannels = ['energy', 'turn', 'calm', 'success', 'failure', 'cancel', 'trace-lost']
const flightBlend = { current: null, from: null, target: null, elapsed: 0, previous: null, frame: 0, rate: null }
const blendDuration = 760

function targetsForSignal(signal) {
  const rate = flightBlend.rate
  const energy = signal.phase === 'responding' && Number.isFinite(rate)
    ? .52 + .44 * Math.max(0, Math.min(1, (rate - 20) / 84))
    : flightEnergy[signal.phase]
  return [energy, signal.turn ? 1 : signal.seatChange ? .35 : 0, state.scene === 'offline' ? 1 : 0,
    Number(signal.result === 'success'), Number(signal.result === 'failure'), Number(signal.result === 'cancel'), Number(signal.phase === 'dropped')]
}

function applyFlight(values) {
  const chart = $('chart')
  flightChannels.forEach((channel, index) => {
    const value = values[index].toFixed(3)
    if (chart.style.getPropertyValue(`--flight-${channel}`) !== value) chart.style.setProperty(`--flight-${channel}`, value)
  })
  flightBlend.current = values
}

function advanceFlight(now) {
  flightBlend.frame = 0
  if (flightBlend.previous !== null) flightBlend.elapsed += now - flightBlend.previous
  flightBlend.previous = now
  const t = Math.min(1, flightBlend.elapsed / blendDuration)
  const mix = t * t * (3 - 2 * t)
  applyFlight(flightBlend.target.map((value, i) => flightBlend.from[i] + (value - flightBlend.from[i]) * mix))
  if (t < 1) flightBlend.frame = requestAnimationFrame(advanceFlight)
  else flightBlend.previous = null
}

function updateFlight(signal = routeSignal()) {
  const target = targetsForSignal(signal)
  const changed = !flightBlend.target || target.some((value, i) => value !== flightBlend.target[i])
  if (changed) {
    flightBlend.from = flightBlend.current || target
    flightBlend.target = target
    flightBlend.elapsed = 0
    flightBlend.previous = null
  }
  const staticPose = reducedMotion.matches || signal.phase === 'empty'
  if (staticPose || !flightBlend.current || !state.motion || document.hidden) {
    cancelAnimationFrame(flightBlend.frame)
    flightBlend.frame = 0
    flightBlend.previous = null
    if (staticPose || !flightBlend.current || changed) {
      applyFlight(target)
      flightBlend.elapsed = blendDuration
    }
  } else if (!flightBlend.frame && flightBlend.elapsed < blendDuration) {
    flightBlend.frame = requestAnimationFrame(advanceFlight)
  }
}

function setFlightRate(rate) {
  if (flightBlend.rate === rate) return
  flightBlend.rate = rate
  updateFlight()
}

function preparePhasePicker() {
  const select = $('phase-step')
  for (const name of new Set(phaseExamples.map(s => s.group))) {
    const group = document.createElement('optgroup')
    group.label = name
    for (const step of phaseExamples.filter(s => s.group === name)) group.append(new Option(step.label, step.id))
    select.append(group)
  }
  const choose = (index) => {
    stopPlayback(false)
    state.phaseStep = index
    render()
    say(`${phaseExamples[index].group}，${phaseExamples[index].label}`)
  }
  select.addEventListener('change', () => choose(select.selectedIndex))
  $('phase-next').addEventListener('click', () => choose((state.phaseStep + 1) % phaseExamples.length))
}
