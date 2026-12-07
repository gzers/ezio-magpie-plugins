// Material study. The backdrop and the lenses sample the same painted light field.
const lensStudy = new URLSearchParams(location.search).get('design') === 'classic' ? null : createLensStudy()

function createLensStudy() {
  document.documentElement.dataset.design = 'lens'
  const stage = document.createElement('canvas')
  stage.className = 'glass-field'
  const field = stage.getContext('2d')
  stage.setAttribute('aria-hidden', 'true')
  document.body.prepend(stage)
  const plumage = createPlumage(document.querySelector('.flight-bird'))
  let surfaces = new Map()
  let width, height, scaleX, scaleY, plotLeft, plotTop, span
  const washes = new Map()
  let opticalElapsed = 0
  const pool = { x: 0, y: 0, level: 0, tint: null, strength: null }
  const backdrop = document.getElementById('vane-effect-backdrop')
  const fieldMoods = {
    empty: [[96, 139, 178], .62], idle: [[93, 151, 166], .73],
    sending: [[177, 147, 111], .89], responding: [[96, 192, 176], 1],
    history: [[123, 128, 175], .56], offline: [[115, 128, 151], .44],
    replay: [[195, 150, 106], .84],
  }
  const glassState = new WeakMap()
  function surface(element, diameter) {
    let canvas = element.querySelector('.glass-sample')
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvas.className = 'glass-sample'
      canvas.setAttribute('aria-hidden', 'true')
      element.prepend(canvas)
    }
    const size = Math.max(8, Math.ceil(diameter * Math.min(1.5, devicePixelRatio)))
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size
      canvas.height = size
    }
    let optics = glassState.get(canvas)
    if (!optics) {
      optics = { ctx: canvas.getContext('2d'), x: 0, y: 0, warm: 0 }
      glassState.set(canvas, optics)
    }
    optics.size = size
    optics.diameter = diameter
    return optics
  }

  function layout(plot, bounds, bird, cards, rects) {
    // The optics use plot coordinates; the light field also runs under the type and controls.
    const viewport = stage.getBoundingClientRect()
    width = viewport.width
    height = viewport.height
    plotLeft = bounds.left - viewport.left
    plotTop = bounds.top - viewport.top
    span = Math.min(bounds.width * .98, bounds.height * 1.68)
    const fieldScale = Math.min(1, 900 / Math.max(width, height))
    const w = Math.ceil(width * fieldScale), h = Math.ceil(height * fieldScale)
    if (stage.width !== w) stage.width = w
    if (stage.height !== h) stage.height = h
    scaleX = w / width
    scaleY = h / height
    surfaces = new Map(cards.map((card, i) => [card.dataset.node, surface(card.querySelector('.node-symbol'), rects[i].width)]))
    surfaces.set('gateway', surface(plot.querySelector('.hub-lens'), bird.width))
  }

  // Cache the broad, quiet colour behind the interface; only the routing light moves.
  function ambientWash(light) {
    if (washes.has(light)) return washes.get(light)
    const tile = document.createElement('canvas')
    tile.width = tile.height = 256
    const ctx = tile.getContext('2d')
    const pigments = light ? ['119,108,176', '77,151,151', '179,131,106'] : ['91,87,166', '55,133,135', '152,104,133']
    const pools = light
      ? [[.08, .11, .67, .12], [.97, .40, .73, .13], [.34, .97, .61, .075]]
      : [[.09, .12, .61, .06], [.92, .38, .7, .065], [.40, .96, .53, .035]]
    pools.forEach(([x, y, radius, opacity], i) => {
      const glow = ctx.createRadialGradient(x * 256, y * 256, 0, x * 256, y * 256, radius * 256)
      glow.addColorStop(0, `rgba(${pigments[i]},${opacity})`)
      glow.addColorStop(.52, `rgba(${pigments[i]},${opacity * .45})`)
      glow.addColorStop(1, `rgba(${pigments[i]},0)`)
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, 256, 256)
    })
    washes.set(light, tile)
    return tile
  }

  let effectKind = ''
  // Each lobe keeps its own phase for the lifetime of the board.
  const seeds = Array.from({length: 8}, () => Math.random() * 2 * Math.PI)
  function tide(phase, i) {
    return .62 * Math.sin(phase * (1.13 + i*.043) + seeds[i]) + .38 * Math.sin(phase*.71 + seeds[(i+3)%8])
  }
  function paintClouds(x, y, angle, light) {
    for (let i=0; i<3; i++) {
      const tile = vaneCloudArt.texture(i,light)
      if (!tile) continue
      const turn = angle + i * Math.PI * 2/3
      const size = span * (.92 + .20*tide(angle,i))
      field.save()
      field.translate(x + Math.cos(turn)*span*.20, y + Math.sin(turn)*span*.14)
      field.rotate(turn * [1.4,-.91,1.72][i])
      field.globalAlpha *= light ? .53 : .72
      field.drawImage(tile,-size/2,-size/2,size,size)
      field.restore()
    }
  }

  const halos = new Map()
  function haloTexture(light) {
    if (halos.has(light)) return halos.get(light)
    const tile = document.createElement('canvas')
    tile.width = tile.height = 512
    const ctx = tile.getContext('2d')
    const ring = ctx.createRadialGradient(256,256,0,256,256,256)
    const stops = light
      ? [[0,0],[.68,0],[.80,.09],[.86,.32],[.89,.57],[.902,.82],[.918,.52],[.955,.13],[1,0]]
      : [[0,0],[.70,0],[.82,.07],[.875,.29],[.90,.91],[.92,.40],[.956,.11],[1,0]]
    for (const [offset,alpha] of stops) {
      const color = light ? (offset === .902 ? '245,250,251' : offset < .90 ? '97,135,156' : '126,141,174') : '178,207,225'
      ring.addColorStop(offset,`rgba(${color},${alpha})`)
    }
    ctx.fillStyle = ring;ctx.fillRect(0,0,512,512)
    ctx.globalCompositeOperation = 'destination-in'
    const shade = ctx.createLinearGradient(45,45,467,467)
    for (const [offset,alpha] of [[0,1],[.48,.68],[.77,.19],[1,.46]]) shade.addColorStop(offset,`rgba(0,0,0,${alpha})`)
    ctx.fillStyle = shade;ctx.fillRect(0,0,512,512)
    halos.set(light,tile)
    return tile
  }

  function paintField(angle, hub, focus, light, mix) {
    // Lighting follows the actual responding channel. Inactive scenes return to ambient light.
    const targetX = focus ? (focus.x - hub.x) * .52 : 0
    const targetY = focus ? (focus.y - hub.y) * .52 : 0
    pool.x += (targetX - pool.x) * mix
    pool.y += (targetY - pool.y) * mix
    pool.level += (Number(Boolean(focus)) - pool.level) * mix
    const x = hub.x + plotLeft, y = hub.y + plotTop
    field.setTransform(scaleX, 0, 0, scaleY, 0, 0)
    field.clearRect(0, 0, width, height)
    const [moodTint, strength] = fieldMoods[document.getElementById('chart').dataset.mood] || fieldMoods.idle
    pool.tint ??= [...moodTint]
    pool.strength ??= strength
    pool.strength += (strength - pool.strength) * mix
    for (let i = 0; i < 3; i++) pool.tint[i] += (moodTint[i] - pool.tint[i]) * mix
    if (effectKind) {
      field.save()
      field.globalAlpha = pool.strength
      field.drawImage(ambientWash(light),0,0,width,height)
      if (effectKind === 'reflection') paintClouds(x,y,angle,light)
      if (effectKind === 'halo') {
        const r=span*.30
        field.save()
        field.globalAlpha *= .72+.22*Math.cos(angle)
        field.drawImage(haloTexture(light),x-r,y-r,2*r,2*r)
        field.restore()
      }
      field.restore()
      return
    }
    // In light mode the broad atmosphere sits behind the moving highlights.
    if (light) paintAtmosphere(x, y, angle, light)
    field.save()
    field.translate(x, y)
    field.scale(1, .82)
    field.globalAlpha = pool.strength * (light ? .72 + .24 * pool.level : 1)
    vaneTide.paint(field,span,angle,light)
    field.restore()
    if (!light) paintAtmosphere(x, y, angle, light)
  }

  function paintAtmosphere(x, y, angle, light) {
    const cx = x + pool.x, cy = y + pool.y
    const shade = field.createRadialGradient(cx, cy, 0, cx, cy, span * .49)
    if (light) {
      shade.addColorStop(0, `rgba(242,249,247,${.36 + .1 * pool.level})`)
      shade.addColorStop(.57, 'rgba(242,249,247,.16)')
      shade.addColorStop(1, 'rgba(242,249,247,0)')
    } else {
      shade.addColorStop(0, `rgba(0,0,0,${.78 - .47 * pool.level})`)
      shade.addColorStop(.57, `rgba(0,0,0,${.8 - .22 * pool.level})`)
      shade.addColorStop(1, `rgba(0,0,0,.85)`)
    }
    // Attenuate the light itself so the surface beneath remains visible.
    if (!light) field.globalCompositeOperation = 'destination-out'
    field.fillStyle = shade
    field.fillRect(0, 0, width, height)
    field.globalCompositeOperation = 'source-over'
    field.drawImage(ambientWash(light), 0, 0, width, height)
    // A much wider reflection shares the orbit and fades through the header and ledger.
    const reach = Math.max(width, height) * .75
    const spillX = cx + Math.cos(angle) * span * .14, spillY = cy + Math.sin(angle) * span * .14
    const spill = field.createRadialGradient(spillX, spillY, 0, spillX, spillY, reach)
    const tint = pool.tint.map(value => Math.round(value)).join(',')
    spill.addColorStop(0, `rgba(${tint},${light ? .02 + pool.level * .036 : .028 + pool.level * .065})`)
    spill.addColorStop(1, `rgba(${tint},0)`)
    field.fillStyle = spill
    field.fillRect(0, 0, width, height)
  }

  function paintLens(port, x, y, lights, mix, projection, light) {
    if (!port || !port.diameter) return
    const { ctx, size, diameter } = port
    const r = size / 2
    let vectorX = 0, vectorY = 0, totalLight = 0, warmLight = 0
    for (const point of lights) {
      const dx = point.x - x, dy = point.y - y
      const distance = Math.hypot(dx, dy)
      // Soften the direction through the optical centre; normalizing a zero-length
      // vector would flip a full-strength glint from one side to the other.
      const intensity = point.strength * Math.exp(-distance / (diameter * .54))
      totalLight += intensity
      if (point.warm) warmLight += intensity
      const divisor = Math.max(distance, diameter * .35)
      vectorX += intensity * dx / divisor
      vectorY += intensity * dy / divisor
    }
    const ceiling = Math.max(1, Math.hypot(vectorX, vectorY))
    port.x += (vectorX / ceiling - port.x) * mix
    port.y += (vectorY / ceiling - port.y) * mix
    port.warm += (warmLight / Math.max(.015, totalLight) - port.warm) * mix
    const tint = `${Math.round(125 + 121 * port.warm)},${Math.round(250 - 48 * port.warm)},${Math.round(221 - 93 * port.warm)}`
    const near = Math.hypot(port.x, port.y)
    const incidence = Math.atan2(port.y, port.x)
    const pressureX = port.x * diameter * .08, pressureY = port.y * diameter * .08
    if (projection) {
      projection.style.setProperty('--cast-color', `rgb(${tint})`)
      projection.style.opacity = Math.min(light ? .44 : .8, near * (light ? .9 : 1.6)).toFixed(3)
      const offset = diameter * .53
      projection.style.transform = `translate(-50%, -50%) rotate(${incidence}rad) translateX(${offset}px)`
    }
    ctx.clearRect(0, 0, size, size)
    // Shrinking samples towards the centre emulate a convex section. The rim gathers a wider field.
    for (const [radius, reach] of [[1, 2.65], [.93, 2.06], [.86, 1.50], [.77, 1.1], [.66, .86]]) {
      const d = diameter * reach
      ctx.save()
      ctx.beginPath()
      ctx.arc(r, r, r * radius, 0, Math.PI * 2)
      ctx.clip()
      const sourceX = x + plotLeft - d / 2 + pressureX * reach, sourceY = y + plotTop - d / 2 + pressureY * reach
      ctx.drawImage(stage, sourceX * scaleX, sourceY * scaleY, d * scaleX, d * scaleY, 0, 0, size, size)
      ctx.restore()
    }
    const incidenceX = r * (1 + .84 * Math.cos(incidence)), incidenceY = r * (1 + .84 * Math.sin(incidence))
    const cast = ctx.createRadialGradient(incidenceX, incidenceY, 0, incidenceX, incidenceY, r * (light ? .72 : 1.17))
    cast.addColorStop(0, `rgba(${tint},${near * .98})`)
    cast.addColorStop(1, `rgba(${tint},0)`)
    ctx.fillStyle = cast
    ctx.fillRect(0, 0, size, size)
    // The opposite side concentrates a narrower, secondary reflection.
    if (near > .01) {
      ctx.save()
      ctx.translate(r, r)
      ctx.rotate(incidence + Math.PI)
      ctx.beginPath()
      ctx.ellipse(0, 0, r * .89, r * .84, 0, -.46, .46)
      ctx.strokeStyle = `rgba(192,251,251,${Math.min(.9, near * 1.5)})`
      ctx.lineWidth = r * (.025 + near * .05)
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.restore()
    }
  }

  function paint(angle, hub, edges, routes, theme, elapsedMs, staticPose) {
    if (!stage.width || !stage.height) return
    // The route clock stops during pause and while hidden. The material never
    // has to catch up with wall time, even on a high-refresh secondary display.
    // Keep the paths and light points on the main frame clock. The softer
    // optical layer needs at most one paint per 30 ms, even on a 120 Hz screen.
    opticalElapsed += elapsedMs
    if (!staticPose && elapsedMs > 0 && opticalElapsed < 32) return
    elapsedMs = opticalElapsed
    opticalElapsed = 0
    const mix = staticPose ? 1 : -Math.expm1(-elapsedMs / 115)
    const lights = []
    let weight = 0, x = 0, y = 0
    for (const route of routes) {
      if (route.connection < 1) continue
      for (const cluster of route.clusters || []) if (cluster.visible && cluster.light) lights.push(cluster.light)
      if (route.lamp) lights.push(route.lamp)
      if (!route.replay && route.providerEdge && route.phase !== 'attempt_done') {
        const w = route.emphasis * (route.returning ? 1 : .32)
        x += route.providerEdge.port.x * w
        y += route.providerEdge.port.y * w
        weight += w
      }
    }
    const light = theme === 'light'
    paintField(angle, hub.point, weight ? { x: x / weight, y: y / weight } : null, light, mix)
    if (backgroundMotion.paint) {
      const gain = pool.strength.toFixed(3)
      if (backdrop.style.getPropertyValue('--background-state-gain') !== gain) backdrop.style.setProperty('--background-state-gain',gain)
    } else if (backdrop.style.getPropertyValue('--background-state-gain')) backdrop.style.removeProperty('--background-state-gain')
    const brightness = state.effectBrightness ?? 100
    if (brightness < 100) {
      field.globalCompositeOperation = 'destination-out'
      field.fillStyle = `rgba(0,0,0,${1-brightness/100})`
      field.fillRect(0,0,width,height)
      field.globalCompositeOperation = 'source-over'
    }
    for (const edge of edges) {
      paintLens(surfaces.get(edge.id), edge.port.x + edge.centerOffset, edge.port.y, lights, mix, edge.light.firstElementChild, light)
    }
    const glass = surfaces.get('gateway')
    const incident = plumage.paint(hub.point, glass.diameter / 2, lights, routes.some(route => route.replay), elapsedMs, staticPose, flightBlend.current[0])
    paintLens(glass, hub.point.x, hub.point.y, incident, mix, hub.light.firstElementChild, light)
  }
  return { layout, paint, signal: plumage.signal,
    setEffect(kind,light) {
      if (kind === effectKind && (kind !== 'reflection' || vaneCloudArt.texture(0,light))) return
      effectKind = kind
      if (kind === 'reflection') vaneCloudArt.prepare(light).then(() => {
        if (effectKind === kind && !flowFrame) requestAnimationFrame(drawWires)
      })
    } }
}
