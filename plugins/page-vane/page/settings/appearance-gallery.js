'use strict'

function vaneSilkArtwork(light = false) {
  // Keep the original Bézier centerline and rotate the strands around it in cross-section.
  const points = [
    [12, 157, 10, .78], [98, 174, -20, .91], [128, 40, 40, .84],
    [232, 93, 20, .73], [363, 190, -75, .89], [468, 80, 14, .79],
  ]
  const bundleWidth = 1.82
  const contour = (width, depth) => {
    const [start, first, second, bend, third, end] = points.map(([x, y, spread, profile]) =>
      `${x} ${(y + spread * (.5 + bundleWidth * (width - .5 + profile * depth))).toFixed(3)}`)
    return `M${start} C${first} ${second} ${bend} S${third} ${end}`
  }
  const rollDuration = '16s'
  const poses = Array.from({ length: 12 }, (_, step) => {
    const angle = step * Math.PI / 6
    return { cos: Math.cos(angle), sin: Math.sin(angle) }
  })
  const layers = [.98, -.66, -.94, .62]
  const strandCount = 55
  const threads = Array.from({ length: strandCount }, (_, i) => {
    const t = i / (strandCount - 1)
    const width = t - .5
    const depth = Math.sqrt(.25 - width * width) * layers[i % layers.length]
    const face = contour(t, 0)
    const roll = [face, ...poses.slice(1).map(({ cos, sin }) => contour(.5 + width * cos, depth * sin))]
    const interleaved = i % 3 !== 0
    const opacity = (.18 + .55 * Math.sin(Math.PI * t)) * (interleaved ? .61 : 1)
    const weight = interleaved ? .7 : i % 12 === 0 ? 1.8 : 1
    // The same rotation that moves a strand across the bundle also brings it toward or away from the viewer.
    const front = poses.map(({ cos, sin }) => depth * cos - width * sin)
    const light = front.map(z => (opacity * (.72 + .94 * z)).toFixed(2))
    const thickness = front.map(z => (weight * (.94 + .36 * z)).toFixed(2))
    const timing = `dur="${rollDuration}" repeatCount="indefinite"`
    return `<path id="silk-thread-${i}" d="${face}" opacity="${opacity.toFixed(2)}" stroke-width="${weight}">
      <animate attributeName="d" values="${[...roll, roll[0]].join(';')}" ${timing}/>
      <animate attributeName="opacity" values="${[...light, light[0]].join(';')}" ${timing}/>
      <animate attributeName="stroke-width" values="${[...thickness, thickness[0]].join(';')}" ${timing}/>
    </path>`
  })
  const glints = [15, 27, 39].map((thread, i) => {
    const shimmer = `dur="${9 + 2 * i}s" begin="-${2 + 2 * i}s" repeatCount="indefinite"`
    const gradient = `<linearGradient id="silk-sheen-${i}" gradientUnits="userSpaceOnUse" x1="-48" x2="48">
      <stop stop-color="#ffd1ae" stop-opacity="0"/><stop offset=".5" stop-color="#fff0dc"/><stop offset="1" stop-color="#ecc3e2" stop-opacity="0"/>
      <animateTransform attributeName="gradientTransform" type="translate" values="55 0;425 0;425 0" keyTimes="0;.6;1" ${shimmer}/>
    </linearGradient>`
    const sheen = `<use href="#silk-thread-${thread}" stroke="url(#silk-sheen-${i})" opacity="0">
      <animate attributeName="opacity" values="0;.02;.78;.1;0;0" keyTimes="0;.12;.34;.5;.6;1" ${shimmer}/>
    </use>`
    return { gradient, sheen }
  })
  const inks = light ? ['#b65d54','#c07160','#aa586e','#835994','#776098'] : ['#f2ab92','#f5b197','#e2a1ac','#ba95c9','#9b88c1']
  return `<defs>
    <linearGradient id="silk" gradientUnits="userSpaceOnUse" x1="15" x2="465">
      <stop stop-color="${inks[0]}" stop-opacity="0"/><stop offset=".24" stop-color="${inks[1]}" stop-opacity=".42"/>
      <stop offset=".47" stop-color="${inks[2]}" stop-opacity=".74"/><stop offset=".72" stop-color="${inks[3]}" stop-opacity=".48"/>
      <stop offset="1" stop-color="${inks[4]}" stop-opacity="0"/>
    </linearGradient>${glints.map(glint => glint.gradient).join('')}
  </defs><g fill="none" stroke="url(#silk)">
    ${threads.join('')}${glints.map(glint => glint.sheen).join('')}
    <animateTransform attributeName="transform" type="translate" values="0 0;0 5;0 0" dur="${rollDuration}" repeatCount="indefinite"/>
  </g>`
}

// SVG artwork doubles as a portable version of each preset and a gallery preview.
function vaneAppearancePresets(base, light = false) {
  const svg = (content, attributes = '') => `<svg${attributes} xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">${content}</svg>`
  const wave = svg(vaneSilkArtwork(light))
  const ringStops = light
    ? '<stop offset=".68" stop-color="#61879c" stop-opacity="0"/><stop offset=".86" stop-color="#61879c" stop-opacity=".32"/><stop offset=".89" stop-color="#61879c" stop-opacity=".57"/><stop offset=".902" stop-color="#f5fafb" stop-opacity=".82"/><stop offset=".918" stop-color="#7e8dae" stop-opacity=".52"/><stop offset="1" stop-color="#7e8dae" stop-opacity="0"/>'
    : '<stop offset=".68" stop-color="#789aae" stop-opacity="0"/><stop offset=".83" stop-color="#85b6c8" stop-opacity=".17"/><stop offset=".89" stop-color="#d5e2ef" stop-opacity=".76"/><stop offset=".92" stop-color="#b3bdde" stop-opacity=".46"/><stop offset="1" stop-color="#8ba4b9" stop-opacity="0"/>'
  const halo = svg(`<defs><radialGradient id="ring">${ringStops}</radialGradient><linearGradient id="direction" x1="0" y1="0" x2="1" y2=".8" gradientUnits="objectBoundingBox"><stop stop-color="white"/><stop offset=".42" stop-color="#b6b6b6"/><stop offset=".75" stop-color="#424242"/><stop offset="1" stop-color="#777"/></linearGradient><mask id="shade"><circle cx="240" cy="120" r="96" fill="url(#direction)"/></mask></defs><circle cx="240" cy="120" r="96" fill="url(#ring)" mask="url(#shade)" opacity=".88"><animate attributeName="opacity" values=".88;.55;.88" dur="12s" repeatCount="indefinite"/></circle>`)
  const clouds = [0,1,2].map(i => `<g transform="rotate(${i*120}) translate(58 0)"><g>
    <animateTransform attributeName="transform" type="rotate" from="0" to="${i===1?-360:360}" dur="${9+i*2}s" repeatCount="indefinite"/>
    <g><animateTransform attributeName="transform" type="scale" values=".86;1.08;.79;.86" dur="${6+i*.8}s" begin="-${i*2}s" repeatCount="indefinite"/>${vaneCloudArt.cloud(i,light)}</g></g></g>`)
  const reflection = svg(`<g transform="translate(240 120)"><g><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="12s" repeatCount="indefinite"/>${clouds.join('')}</g></g>`)
  // Seeded samples keep the positions stable when the user reopens the gallery.
  let seed = 47018
  function random() { seed = (Math.imul(1664525,seed)+1013904223)>>>0; return seed/4294967296 }
  // Draw one colour temperature per star; pulsation only changes light and radius.
  const starColors = [
    {until:.55, core:'#f2f0e8', halo:'#c6d0d9'}, // soft white
    {until:.76, core:'#b6d8ff', halo:'#639ff2'}, // ice blue
    {until:.92, core:'#ffe1a3', halo:'#e9ad59'}, // gold
    {until:1,   core:'#ffbe99', halo:'#eb885d'}, // pale orange
  ]
  const daylightStars = [['#8494aa','#7a89a0'],['#638bb0','#608abe'],['#b58a51','#c5955f'],['#af7968','#bc8978']]
  if (light) starColors.forEach((star,i) => { [star.core,star.halo] = daylightStars[i] })
  const starPaints = starColors.flatMap(({core,halo},tint) => [.10,.23,.36].map((shoulder,focus) =>
    `<radialGradient id="star-${tint}-${focus}">${light && focus > 0 ? `<stop stop-color="#fffaf2"/><stop offset="${shoulder * .63}" stop-color="${core}" stop-opacity=".92"/>` : `<stop stop-color="${core}"/>`}<stop offset="${shoulder}" stop-color="${core}" stop-opacity=".82"/><stop offset=".6" stop-color="${halo}" stop-opacity=".28"/><stop offset="1" stop-color="${halo}" stop-opacity="0"/></radialGradient>`)).join('')
  function starLayer(layer) {
    const stars = Array.from({length:[145,78,38][layer]},(_,i) => {
      const x = random()*520-20, y = i%3===0 ? 125+.18*(x-240)+(random()+random()-1)*85 : random()*272-16
      const radius = (.95+layer*.6) * (.8+random()*1.5)
      const temperature = random()
      const tint = starColors.findIndex(color => temperature < color.until)
      const focus = Math.floor(random()*3)
      const resting = .27+random()*.41
      let glow = ''
      if (random() < [.17,.36,.62][layer]) {
        const period = 4.8+random()*4.2, phase = random()*period
        const dim = .06+random()*.10
        const levels = [dim, .90+random()*.10, .26+random()*.12, .41+random()*.16, dim]
        const times = [0,.17+random()*.07,.45+random()*.10,.67+random()*.08,1]
        const timing = `keyTimes="${times.map(n=>n.toFixed(3)).join(';')}" calcMode="spline" keySplines="${Array(4).fill('.42 0 .58 1').join(';')}" begin="-${phase.toFixed(2)}s" dur="${period.toFixed(2)}s" repeatCount="indefinite"`
        glow = `<animate attributeName="opacity" values="${levels.map(n=>n.toFixed(2)).join(';')}" ${timing}/>`
        if (layer > 0) {
          const radii = [.84,1.55,1,1.13,.84].map(scale=>(radius*scale).toFixed(2))
          glow += `<animate attributeName="r" values="${radii.join(';')}" ${timing}/>`
        }
      }
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${radius.toFixed(2)}" opacity="${resting.toFixed(2)}" fill="url(#star-${tint}-${focus})">${glow}</circle>`
    }).join('')
    const rx = 4+layer*2, ry = 2+layer
    return `<g><animateMotion path="M0 0 a${rx} ${ry} -16 1 0 ${2*rx} 0 a${rx} ${ry} -16 1 0 -${2*rx} 0Z" dur="${96-layer*18}s" repeatCount="indefinite"/>${stars}</g>`
  }
  const stars = svg(`<defs>${starPaints}<radialGradient id="dust"><stop stop-color="#879dbb" stop-opacity=".14"/><stop offset="1" stop-color="#847caa" stop-opacity="0"/></radialGradient></defs><ellipse cx="225" cy="128" rx="238" ry="32" transform="rotate(10 225 128)" fill="url(#dust)"/>${[0,1,2].map(starLayer).join('')}`, ' data-vane-effect="starfield"')
  return [{...base,id:'default',revision:1}, ...[['reflection','流岚',reflection],['wave','霞纹',wave],['halo','月晕',halo],['stars','星空',stars]].map(([id,name,source])=>({...base,id:`builtin-${id}`,profileId:`builtin-${id}`,revision:1,name,effect:{name:`${name}.svg`,svg:source}}))]
}

function setEffectPreviewMotion(image, response, speed) {
  image.dataset.movement = response?.movement || ''
  if (response) image.style.setProperty('--preview-period', `${(response.movement === 'orbit' ? 12 : 24) / Math.min(response.maxSpeed,speed)}s`)
}

function mountAppearanceGallery(root, options) {
  const filters = root.querySelector('[data-look-nav]'), grid = root.querySelector('[data-look-grid]'), scroll = root.querySelector('.look-body')
  const drawer=root.querySelector('.look-drawer'), scrim=root.querySelector('.look-scrim')
  const compact=matchMedia('(max-width: 799px)'), status=root.querySelector('[data-look-status]')
  let restoreId, previousScroll=0, restoreTimer
  let filter = 'all', playing, visible = false
  const cards = new WeakMap()
  const previews = new WeakMap()
  let raster
  function stop() {
    if (!playing) return
    playing.removeAttribute('src')
    playing.remove()
    playing = null
  }
  function discardPreview(card) {
    const preview = previews.get(card)
    if (preview?.image) {
      preview.image.onload = preview.image.onerror = null
      preview.image.removeAttribute('src')
    }
    previews.delete(card)
  }
  function removeCard(card) {
    observer.unobserve(card)
    discardPreview(card)
    card.remove()
    card.querySelector('canvas').width = 0
  }
  function paint(card) {
    const v = cards.get(card)
    if (!v || !visible || !grid.contains(card) || v.settings.ambient === 'off') return
    const theme = document.documentElement.dataset.theme
    const previous = previews.get(card)
    if (previous && previous.theme === theme && previous.svg === v.effect?.svg && previous.lightSvg === v.effect?.lightSvg) return
    discardPreview(card)
    const image = new Image()
    const preview = { theme, svg: v.effect?.svg, lightSvg: v.effect?.lightSvg, image }
    previews.set(card, preview)
    image.onload = () => {
      if (previews.get(card) !== preview) return
      const canvas = card.querySelector('canvas')
      const scale = Math.max(canvas.width / (image.naturalWidth || 360), canvas.height / (image.naturalHeight || 165))
      const width = image.naturalWidth * scale, height = image.naturalHeight * scale
      // Keep the same two raster steps for SVG masks on both engines. Only the visible cards retain pixels.
      if (!raster) {
        raster = document.createElement('canvas')
        raster.width = canvas.width
        raster.height = canvas.height
      }
      const frame = raster.getContext('2d')
      frame.clearRect(0, 0, raster.width, raster.height)
      frame.drawImage(image, (raster.width - width) / 2, (raster.height - height) / 2, width, height)
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(raster, 0, 0)
      preview.image = null
      image.onload = image.onerror = null
    }
    image.onerror = () => discardPreview(card)
    image.src = options.imageUrl(options.artwork(v.effect), true)
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      paint(entry.target)
      observer.unobserve(entry.target)
    }
  }, { root: scroll })
  function refreshPalette() {
    for (const card of grid.children) if (cards.get(card).settings.ambient !== 'off') observer.observe(card)
    if (playing) {
      const v = cards.get(playing.closest('.look-card'))
      playing.src = options.imageUrl(options.artwork(v.effect),!!v.effect?.response,v.settings.motionScale)
    }
  }
  function render() {
    stop()
    const latest = new Map(options.versions().map(v=>[v.profileId,v])), current=options.active()
    latest.set(current.profileId,current)
    const rows = [...latest.values()]
    for (const button of filters.querySelectorAll('button')) {
      const category = button.dataset.lookFilter
      button.setAttribute('aria-pressed',String(category===filter))
      button.querySelector('small').textContent = rows.filter(v=>category==='all'||category===options.group(v)).length
    }
    const shown = rows.filter(v => filter === 'all' || filter === options.group(v))
    const ids = new Set(shown.map(v => v.id))
    const existing = new Map()
    for (const card of [...grid.children]) {
      if (ids.has(card.dataset.lookId)) existing.set(card.dataset.lookId, card)
      else removeCard(card)
    }
    for (const [i, v] of shown.entries()) {
      let card = existing.get(v.id)
      if (!card) {
        card = document.createElement('button')
        card.type = 'button'
        card.className = 'look-card'
        card.dataset.lookId = v.id
        card.innerHTML = '<span class="look-art"><canvas width="360" height="165" aria-hidden="true"></canvas></span><span class="look-caption"><strong></strong><small></small></span>'
        card.setAttribute('aria-controls', 'look-detail-pane')
        card.onclick = () => {
          const origin = scroll.scrollTop
          options.activate(card.dataset.lookId)
          edit(origin)
        }
      }
      cards.set(card, v)
      if (card !== grid.children[i]) grid.insertBefore(card, grid.children[i] || null)
      card.style.setProperty('--effect-gain', (v.settings.effectBrightness ?? 100) / 100)
      card.title = card.querySelector('strong').textContent = v.name
      card.querySelector('small').textContent = `v${v.revision}`
      card.setAttribute('aria-pressed', String(v.id === current.id))
      card.setAttribute('aria-expanded', String(root.dataset.drawer === 'editor' && v.id === current.id))
      if (v.settings.ambient === 'off') {
        if (card.dataset.ambient !== 'off') {
          discardPreview(card)
          observer.unobserve(card)
          const canvas = card.querySelector('canvas')
          canvas.width = canvas.width
        }
      } else observer.observe(card)
      card.dataset.ambient = v.settings.ambient
    }
    root.querySelector('[data-look-empty]').hidden=!!grid.childElementCount
  }
  grid.addEventListener('pointerover', e => {
    const card=e.target.closest('.look-card');if(!card || card.contains(e.relatedTarget))return
    stop()
    if(!visible || document.hidden || e.pointerType!=='mouse' || !matchMedia('(any-hover:hover)').matches || !options.canAnimate())return
    const v=cards.get(card)
    if (!v.settings.motion || v.settings.ambient==='off') return
    playing=document.createElement('img');playing.className='look-play';playing.setAttribute('aria-hidden','true')
    playing.alt='';playing.src=options.imageUrl(options.artwork(v.effect),!!v.effect?.response,v.settings.motionScale)
    setEffectPreviewMotion(playing,v.effect?.response,v.settings.motionScale)
    card.querySelector('.look-art').append(playing)
  })
  grid.addEventListener('pointerout', e=>{if(!e.target.closest('.look-card')?.contains(e.relatedTarget))stop()})
  function syncLayout() {
    const open = !!root.dataset.drawer
    drawer.inert = !open
    scrim.hidden = !(open && compact.matches)
    filters.inert = scroll.inert = !scrim.hidden
    for (const card of grid.children) card.setAttribute('aria-expanded',String(root.dataset.drawer==='editor' && card.dataset.lookId===options.active().id))
  }
  drawer.id='look-detail-pane'
  compact.addEventListener('change',syncLayout)
  filters.onclick=e=>{
    const btn=e.target.closest('[data-look-filter]')
    if(btn){ if(root.dataset.drawer==='editor')options.save();show(btn.dataset.lookFilter) }
  }
  function dismiss() {
    if(!root.dataset.drawer)return false
    if(root.dataset.drawer==='editor')options.save()
    close(true)
    return true
  }
  function close(restoreFocus) {
    clearTimeout(restoreTimer)
    if(!root.dataset.drawer)return
    delete root.dataset.drawer
    syncLayout();scroll.append(status);status.textContent=''
    const restorePosition=()=>{scroll.scrollTop=previousScroll}
    restorePosition()
    if(restoreFocus){
      // Reflow during the column transition can temporarily clamp scrollTop.
      restoreTimer=setTimeout(restorePosition,245)
      const origin=restoreId && grid.querySelector(`[data-look-id="${CSS.escape(restoreId)}"]`)
      ;(origin || root.querySelector('[data-look="new"]')).focus({preventScroll:true})
    }
    options.editorChanged()
  }
  function show(category=filter) {
    clearTimeout(restoreTimer)
    const changed=category!==filter
    close(false);filter=category;render()
    if(changed)scroll.scrollTop=0
  }
  function page(name,origin) {
    clearTimeout(restoreTimer)
    stop()
    if(!root.dataset.drawer)previousScroll=origin ?? scroll.scrollTop
    restoreId=name==='editor'?options.active().id:null
    root.dataset.drawer=name
    const view=root.querySelector(`[data-look-${name}]`)
    for(const other of drawer.querySelectorAll(':scope > section')) other.hidden=other!==view
    view.querySelector('.look-header').after(status)
    syncLayout();drawer.scrollTop=0
    view.querySelector('h3').focus({preventScroll:true});options.editorChanged()
  }
  function edit(origin){page('editor',origin)}
  scrim.onclick=dismiss
  document.addEventListener('visibilitychange',stop);scroll.addEventListener('scroll',stop,{passive:true});motionPreference.addEventListener('change',stop)
  function setVisible(value) {
    visible = value
    if (visible) return
    stop()
    close(false)
    observer.disconnect()
    for (const card of [...grid.children]) removeCard(card)
    if (raster) raster.width = 0
    raster = null
  }
  return {show,edit,dismiss,newForm(){if(root.dataset.drawer==='editor')options.save();page('new')},render,refreshPalette,stop,setVisible}
}
