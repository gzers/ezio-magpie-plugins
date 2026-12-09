from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/settings/appearance-gallery.js'
s=p.read_text();a=s.index('  let posters');b=s.index('    if (playing) {\n      const v',a)
s=s[:a]+'''  const previews = new WeakMap()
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
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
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
'''+s[b:];s=s.replace('    stop();observer.disconnect();grid.replaceChildren()', '    stop()');a=s.index('    for (const v of rows)');b=s.index("    root.querySelector('[data-look-empty]')",a)
s=s[:a]+'''    const shown = rows.filter(v => filter === 'all' || filter === options.group(v))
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
'''+s[b:];a=s.index('    if (visible) {\n      posters');b=s.index('\n  }',a);s=s[:a]+'''    if (visible) return
    stop()
    close(false)
    observer.disconnect()
    for (const card of [...grid.children]) removeCard(card)'''+s[b:];p.write_text(s)
s=p.read_text().replace('  const previews = new WeakMap()', '  const previews = new WeakMap()\n  let raster')
a=s.index("      const ctx = canvas.getContext('2d')");b=s.index('      preview.image = null',a)
s=s[:a]+'''      // Keep the same two raster steps for SVG masks on both engines. Only the visible cards retain pixels.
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
'''+s[b:];s=s.replace('    for (const card of [...grid.children]) removeCard(card)', '''    for (const card of [...grid.children]) removeCard(card)
    if (raster) raster.width = 0
    raster = null''');p.write_text(s)
