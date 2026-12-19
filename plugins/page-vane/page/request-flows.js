'use strict'

// One clock per attempt. Only the geometry, not the number of requests, limits
// the number of painted trains. A focused request can leave the shared train.
let logicalFlows = [],
  updateStageFrame = 0
function retireTraffic(flows) {
  if (!paintedFlows.length && !logicalFlows.length) return
  // Measurement of new geometry is deferred. Obsolete light must disappear with
  // the corresponding counter, even if another rAF callback runs before layout.
  const keys = new Set(flows.map(flowClockKey))
  for (const group of paintedFlows) {
    group.rows = group.rows.filter((row) => keys.has(row.key))
    if (group.rows.length) {
      if (!group.rows.some((row) => row.id === group.marker.dataset.request))
        group.marker.dataset.request = group.rows[0].id
      group.marker.dataset.count = group.rows.length
      continue
    }
    group.marker.remove()
    group.lightLayer.remove()
    wireMarkup.delete($('wires'))
    wireMarkup.delete($('current-overlay'))
    if (
      group.entry.livePort &&
      !flows.some((f) => f.phase === 'responding' && [f.client, f.provider].includes(group.entry.id))
    )
      group.entry.livePort.style.opacity = '0'
  }
  paintedFlows = paintedFlows.filter((group) => group.marker.isConnected)
  logicalFlows = logicalFlows.filter((row) => keys.has(row.key))
}
function prepareTraffic(flows, geometry, hubSize) {
  const bundles = new Map()
  function edgeFor(id) {
    const edge = geometry.get(id)
    if (!edge?.connected || edge.card.inert) return null
    edge.distances ||= new Float64Array(57)
    return edge
  }
  logicalFlows = flows.map((flow, i) => {
    const key = flowClockKey(flow),
      clientEdge = edgeFor(flow.client),
      providerEdge = edgeFor(flow.provider)
    let clock = flowClocks.get(key)
    const returning = flow.phase === 'responding'
    if (!clock) {
      const fraction = returning && !flow.replay ? (0.16 + i * 0.29) % 1 : 0
      clock = {
        elapsed: 0,
        visualElapsed: 0,
        fraction,
        entryPos: fraction,
        exitPos: (fraction + 0.43) % 1,
        speed: null,
        arrived: false,
      }
      flowClocks.set(key, clock)
    }
    if (flow.atPort) clock.arrived = true
    const row = { ...flow, key, clock, clientEdge, providerEdge, returning, hot: flowInFocus(flow) }
    const selected = row.hot && state.inspect === 'record'
    const moving = isMoving(flow)
    const parts = (
      moving && !flow.fromHub ? [clientEdge, providerEdge] : [providerEdge || (!flow.provider && clientEdge)]
    ).filter(Boolean)
    for (const edge of parts) {
      const tag = returning ? 'return' : moving ? 'send' : 'hold'
      const groupId = (row.replay ? 'replay-' : 'live-') + edge.id + '-' + tag + (selected ? '-selected' : '')
      let group = bundles.get(groupId)
      if (!group) {
        group = {
          ...row,
          key: groupId,
          tag,
          rows: [],
          selected,
          entry: edge,
          exit: null,
          emphasis: 0,
          lanes: new Map(),
          hubRadius: hubSize / 2,
          portReach: Math.max(18, Math.abs(edge.centerOffset)),
          headPoint: { x: 0, y: 0 },
          trailPoint: { x: 0, y: 0 },
        }
        bundles.set(groupId, group)
      }
      group.rows.push(row)
      group.emphasis = Math.max(group.emphasis, row.hot ? 1 : 0.16)
    }
    return row
  })
  const directions = new Map()
  for (const group of bundles.values()) {
    const edge = group.entry
    if (!directions.has(edge)) directions.set(edge, new Set())
    directions.get(edge).add(group.tag)
  }
  for (const group of bundles.values()) {
    const edge = group.entry,
      both = directions.get(edge).has('send') && directions.get(edge).has('return')
    const offset = both ? Math.min(1.7, edge.width * 0.42) : 0
    group.lanes.set(edge, group.tag === 'hold' ? 0 : group.returning ? offset : -offset)
    // A provider lamp should influence the backdrop once, from its own side.
    group.providerEdge = edge.entry ? null : edge
    paintedFlows.push(group)
  }
}
function scheduleArrival() {
  if (updateStageFrame) return
  updateStageFrame = 1
  // Finish all arrivals in this pass before the browser presents the frame.
  queueMicrotask(() => {
    updateStageFrame = 0
    if (!pageVisible()) return
    render()
    drawWires()
  })
}
function tickRequest(row, dt, visualDt) {
  const { clock, clientEdge: client, providerEdge: provider } = row
  const first = row.fromHub ? 0 : client?.length || 0,
    second = provider?.length || 0
  const length = first + second
  clock.elapsed += dt
  row.rate = outputRate(row)
  // A hidden endpoint must not reset an in-flight attempt when opened from
  // the overflow. Use the previous path length, or a nominal trip if folded
  // from the start. These clocks never manufacture a visible trajectory.
  const folded = !length
  if (!folded) clock.length = length
  if (row.replay) {
    clock.fraction = row.phase === 'attempt_done' ? 1 : Math.min(1, clock.elapsed / replayStepMs)
  } else if (row.returning) {
    const speed = baseCurrentSpeed * (row.rate == null ? 0.55 : Math.min(1.9, Math.max(0.55, row.rate / 52)))
    const previous = clock.speed ?? speed,
      blend = -Math.expm1(-visualDt / 250)
    const travel = (visualDt / 1000) * speed + (previous - speed) * 0.25 * blend
    clock.speed = previous + (speed - previous) * blend
    clock.fraction = (clock.fraction + travel / (clock.length || 300)) % 1
    if (first) clock.first = first
    if (second) clock.second = second
    clock.entryPos = (clock.entryPos + travel / (clock.first || 150)) % 1
    clock.exitPos = (clock.exitPos + travel / (clock.second || 150)) % 1
  } else if (row.phase === 'attempt_done' || clock.arrived) clock.fraction = 1
  else {
    const canStart = row.fromHub ? provider?.traffic : client?.traffic
    if (canStart || folded || reducedMotion || (!client && provider?.traffic)) clock.visualElapsed += visualDt
    clock.duration ||= Math.min(4200, Math.max(1050, (clock.length || 300) / 0.14))
    clock.fraction = reducedMotion ? 1 : Math.min(1, clock.visualElapsed / clock.duration)
    if (clock.fraction >= 1 && ['attempt', 'started'].includes(row.phase)) {
      clock.arrived = true
      scheduleArrival()
    }
  }
  // Carry a marker on the known endpoint while the new side is assembling.
  // A timed-out or completed request never creates a deferred dispatch.
  const position = (row.returning ? 1 - clock.fraction : clock.fraction) * length
  row.entryDistance =
    !row.returning && provider && provider.traffic < 1 && first
      ? Math.min(position, Math.max(0, first - hubMotion.range * 57))
      : position
  row.exitDistance = position - first
}
function paintBundle(route) {
  const { entry: edge, rows, tag } = route
  const length = (route.length = edge.length)
  let best = null,
    score = -1,
    position = 0,
    measured = null
  for (const row of rows) {
    const edgeDistance = edge.entry ? row.entryDistance : row.exitDistance
    const train = route.returning && !row.replay
    const onEdge = train || tag === 'hold' || (edgeDistance >= 0 && edgeDistance <= length)
    const rank = (row.hot ? 4 : 0) + (onEdge ? 2 : 0) + (row.rate != null ? 1 : 0)
    if (row.rate != null && (row.hot || route.emphasis < 1)) measured = Math.max(measured || 0, row.rate)
    if (!onEdge || score >= rank) continue
    score = rank
    best = row
    position = train
      ? (edge.entry ? row.clock.entryPos : row.clock.exitPos) * length
      : tag === 'hold'
        ? length
        : edgeDistance
  }
  const visible = best && length && (best.hot || route.emphasis < 1)
  const connection = visible ? edge.traffic : 0
  const intensity = connection * (route.returning && measured == null && !route.replay ? 0.48 : 1)
  if (route.connection !== connection || route.intensity !== intensity) {
    route.connection = connection
    route.intensity = intensity
    for (const layer of [route.marker, route.lightLayer])
      layer.style.opacity = String(intensity * Number(layer.getAttribute('opacity')))
  }
  if (!connection) return
  if (route.marker.dataset.request !== best.id) route.marker.dataset.request = best.id
  route.clock = best.clock
  route.rate = measured
  if (route.returning && !route.replay && route.emphasis === 1) edge.liveTraffic = Math.max(edge.liveTraffic, intensity)
  if (route.returning && !route.replay) {
    paintTrain(route, length, position, measured)
    return
  }
  const distance = route.returning ? length - position : position
  const point = routePosition(route, length, distance, route.headPoint, true)
  route.marker.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${point.angle})`)
  route.pool.setAttribute('transform', `translate(${point.x} ${point.y})`)
  const hold = tag === 'hold' || best.clock.fraction === 1
  route.marker.classList.toggle('at-port', hold)
  route.lamp.x = point.x
  route.lamp.y = point.y
  route.lamp.strength = route.emphasis * (hold ? 0.24 : 0.82)
}
