'use strict'

// The bird and its lens see the same light positions in plot coordinates.
function createPlumage(bird) {
  const near = bird.querySelector('.bird-near-wing'), far = bird.querySelector('.bird-far-wing')
  const hand = bird.querySelector('.bird-wingtip'), tail = bird.querySelector('.bird-tail')
  const body = bird.querySelector('.bird-lift'), face = bird.querySelector('.quill-face')
  const tailCatch = bird.querySelector('.tail-catch'), primary = bird.querySelector('.primary-catch')
  const shoulder = bird.querySelector('.shoulder-catch')
  const tailBand = bird.querySelector('#lens-tail-flash'), wingBand = bird.querySelector('#lens-wing-flash')
  let key, phase, limited = false, elapsed = 0, exposure = 0, angle = .38
  let tailLight = 0, wingLight = 0, tailX = 18, amber = 0

  function signal(next, identity) {
    if (identity === key) return
    key = identity
    phase = next.phase
    limited = Boolean(next.limited)
    elapsed = exposure = 0
  }

  // Two strokes and a short glide. The primaries and the tail follow the shoulder with a lag.
  function downstroke(a) {
    return (.5 - .5 * Math.cos(a * 2 + .32 * Math.sin(a))) * (.71 + .29 * Math.cos(a - 1.4))
  }

  function paint(hub, radius, lights, replay, dt, still, energy) {
    const settle = still || phase === 'offline' || phase === 'empty'
    const mix = settle ? 1 : -Math.expm1(-dt / 84)
    elapsed += dt
    if (!settle) angle = (angle + dt * (.00175 + .00135 * energy)) % (2 * Math.PI)
    const fold = downstroke(angle), tip = downstroke(angle - .30), spread = 1 - fold
    near.style.transform = `rotate(${9 - (32 + 38 * energy) * fold}deg) scaleY(${1 - .25 * fold})`
    far.style.transform = `rotate(${-7 + (26 + 27 * energy) * downstroke(angle + .16)}deg) scaleY(${1 - .48 * fold})`
    hand.style.transform = `rotate(${3 - (10 + 12 * energy) * tip}deg) scaleX(${1 - .09 * tip})`
    tail.style.transform = `rotate(${-2 + (4 + 3.5 * energy) * downstroke(angle - .47)}deg)`
    body.style.transform = `translate(${tip * 1.8}px,${1 - tip * (2.3 + 2.8 * energy)}px) rotate(${.8 - tip * 2.6}deg)`

    // An attempt illuminates the glass once. A replay supplies its own moving marker.
    // Sustained output uses the stream's fronts, including their actual speed and fade.
    let incident = lights
    if (phase === 'attempt' && !replay && !settle && elapsed < 840) {
      const t = elapsed / 840
      incident = [...lights, { x: hub.x + (2.4 * t - 1.2) * radius, y: hub.y + .08 * radius,
        strength: Math.sin(Math.PI * t) ** 2 }]
    }
    let onTail = 0, onWing = 0, position = 0
    for (const light of incident) {
      const u = (light.x - hub.x) / radius, v = (light.y - hub.y) / radius
      const t = light.strength * Math.exp(-3.7 * ((u + .43) ** 2 + (v - .17) ** 2))
      onTail += t
      onWing += light.strength * Math.exp(-4.2 * ((u - .10) ** 2 + (v + .03) ** 2))
      position += t * Math.max(0, Math.min(85, 83 * (u + .94)))
    }
    const gain = phase === 'responding' ? .28 + .72 * Math.exp(-exposure / 460) : 1
    exposure += dt * Math.min(1, onTail + onWing)
    tailLight += ((settle ? 0 : Math.min(1, onTail) * gain) - tailLight) * mix
    wingLight += ((settle ? 0 : Math.min(1, onWing) * gain) - wingLight) * mix
    if (onTail > .001) tailX += (position / onTail - tailX) * mix
    amber += (Number(limited) - amber) * (settle ? 1 : -Math.expm1(-dt / 245))

    // The broad colour shift comes from the angle. Only one feather carries the silver edge.
    face.style.stopColor = `rgb(${27 + 24 * spread},${66 + 88 * spread},${111 + 41 * spread})`
    tailCatch.style.opacity = tailLight.toFixed(3)
    primary.style.opacity = (.13 + .32 * spread + .48 * spread * wingLight).toFixed(3)
    shoulder.style.opacity = Math.min(1, .04 + .77 * wingLight + .70 * amber).toFixed(3)
    shoulder.style.stroke = `rgb(${175 + 74 * amber},${245 - 65 * amber},${222 - 111 * amber})`
    tailBand.setAttribute('gradientTransform', `translate(${tailX.toFixed(2)} 0)`)
    wingBand.setAttribute('gradientTransform', `translate(0 ${(8 + 37 * fold + 8 * wingLight).toFixed(2)}) scale(1 ${(.48 + .67 * spread).toFixed(3)})`)
    return incident
  }
  return { signal, paint }
}
