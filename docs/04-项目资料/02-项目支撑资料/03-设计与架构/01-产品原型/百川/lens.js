// Material study. The backdrop and the lenses sample the same painted light field.
const lensStudy = new URLSearchParams(location.search).get('design') === 'lens' ? createLensStudy() : null

function createLensStudy() {
  document.documentElement.dataset.design = 'lens'
  const stage = document.createElement('canvas')
  stage.className = 'glass-field'
  const field = stage.getContext('2d', { alpha: false })
  document.querySelector('.stage-optics').prepend(stage)
  let surfaces = new Map()
  let width, height, fieldScale, previousAngle, lastPaint = 0
  const textures = new Map()

  // A folded band with a softer second reflection. Only the angle changes in playback.
  function waterTexture(light) {
    if (textures.has(light)) return textures.get(light)
    const tile = document.createElement('canvas')
    tile.width = tile.height = 384
    const ctx = tile.getContext('2d'), pixels = ctx.createImageData(tile.width, tile.height)
    for (let y = 0; y < tile.height; y++) {
      for (let x = 0; x < tile.width; x++) {
        const u = (x + .5) / 192 - 1, v = (y + .5) / 192 - 1
        const angle = Math.atan2(v, u), radius = Math.hypot(u, v)
        const bend = .49 + .11 * Math.cos(2 * angle + .7) + .075 * Math.sin(3 * angle - .5)
        const d = radius - bend
        const strand = Math.exp(-Math.abs(d) * 13) * (.55 + .45 * Math.cos(4 * angle + 2))
        const ripple = Math.cos(d * (62 + 28 * Math.cos(3 * angle)) + 1.2 * Math.sin(4 * angle) + 3 * Math.sin(2 * angle))
        const caustic = Math.max(0, ripple) ** 5 * strand
        const wash = Math.exp(-(d * d) * 30) * (.56 + .44 * Math.cos(3 * angle - 1))
        const alpha = Math.min(.80, wash * .41 + strand * .30 + caustic * .43)
        const warm = .5 + .5 * Math.sin(angle + .8), violet = .5 + .5 * Math.cos(2 * angle + .2)
        const i = (y * tile.width + x) * 4
        pixels.data[i] = (light ? 38 : 53) + 155 * warm + 32 * caustic
        pixels.data[i + 1] = 105 + 103 * (1 - warm) + 36 * caustic
        pixels.data[i + 2] = 135 + 81 * violet + 30 * caustic
        pixels.data[i + 3] = 255 * alpha
      }
    }
    ctx.putImageData(pixels, 0, 0)
    textures.set(light, tile)
    return tile
  }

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
    return { ctx: canvas.getContext('2d'), element, size, diameter }
  }

  function layout(plot, bounds, bird, cards, rects) {
    width = bounds.width
    height = bounds.height
    fieldScale = Math.min(1, 900 / Math.max(width, height))
    stage.width = Math.ceil(width * fieldScale)
    stage.height = Math.ceil(height * fieldScale)
    surfaces = new Map(cards.map((card, i) => [card.dataset.node, surface(card.querySelector('.node-symbol'), rects[i].width)]))
    surfaces.set('gateway', surface(plot.querySelector('.hub-visual'), bird.width))
    previousAngle = null
  }

  function paintField(angle, hub, light) {
    const span = Math.min(width * .92, height * 1.62)
    field.setTransform(fieldScale, 0, 0, fieldScale, 0, 0)
    field.fillStyle = light ? '#e8eded' : '#090e17'
    field.fillRect(0, 0, width, height)
    field.translate(hub.x, hub.y)
    field.scale(1, .82)
    field.rotate(angle)
    field.drawImage(waterTexture(light), -span / 2, -span / 2, span, span)
  }

  function paintLens(port, x, y, angle, lights) {
    if (!port || !port.diameter) return
    const { ctx, size, diameter, element } = port
    const r = size / 2, scale = fieldScale * diameter
    let near = 0, vectorX = 0, vectorY = 0
    for (const point of lights) {
      const dx = point.x - x, dy = point.y - y
      const distance = Math.max(.01, Math.hypot(dx, dy))
      const intensity = point.strength * Math.exp(-distance / (diameter * .78))
      near = Math.max(intensity, near)
      vectorX += intensity * dx / distance
      vectorY += intensity * dy / distance
    }
    const incidence = Math.atan2(vectorY, vectorX)
    near = Math.min(near, Math.hypot(vectorX, vectorY))
    const pressureX = near * scale * .10 * Math.cos(incidence)
    const pressureY = near * scale * .10 * Math.sin(incidence)
    ctx.clearRect(0, 0, size, size)
    // Shrinking samples towards the centre emulate a convex section. The rim gathers a wider field.
    for (const [radius, reach] of [[1, 2.65], [.93, 2.06], [.86, 1.50], [.77, 1.1], [.66, .86]]) {
      const d = scale * reach
      ctx.save()
      ctx.beginPath()
      ctx.arc(r, r, r * radius, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(stage, x * fieldScale - d / 2 + pressureX * reach, y * fieldScale - d / 2 + pressureY * reach, d, d, 0, 0, size, size)
      ctx.restore()
    }
    const incidenceX = r * (1 + .84 * Math.cos(incidence)), incidenceY = r * (1 + .84 * Math.sin(incidence))
    const cast = ctx.createRadialGradient(incidenceX, incidenceY, 0, incidenceX, incidenceY, r * 1.17)
    cast.addColorStop(0, `rgba(125,250,221,${near * .98})`)
    cast.addColorStop(1, 'rgba(125,250,221,0)')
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
    // A directed reflection crosses the meniscus as a front approaches its rim.
    element.style.setProperty('--glass-angle', `${(angle * .56 + .16 * Math.sin(angle) + .15).toFixed(4)}rad`)
  }

  function paint(angle, hub, edges, route, theme) {
    const now = performance.now()
    if (previousAngle !== null && now - lastPaint < 1000 / 30) return
    const light = theme === 'light'
    if (angle !== previousAngle) paintField(angle, hub, light)
    previousAngle = angle
    lastPaint = now
    const lights = (route?.clusters || []).filter(c => c.visible && c.light).map(c => c.light)
    for (const edge of edges) paintLens(surfaces.get(edge.id), edge.port.x + edge.centerOffset, edge.port.y, angle, lights)
    paintLens(surfaces.get('gateway'), hub.x, hub.y, angle, lights)
  }
  return { layout, paint }
}
