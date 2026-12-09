from pathlib import Path
p=Path('candidate/page/board.js');s=p.read_text();start=s.index('const wireMarkup');end=s.index('function drawWires',start);s=s[:start]+'''const wireParts = new WeakMap()
function updateWireLayer(layer, parts) {
  const previous = wireParts.get(layer) || new Map()
  const current = new Map()
  const wanted = new Set(parts.map(part => typeof part === 'string' ? part : part.key))
  for (const [key, node] of previous) if (!wanted.has(key)) node.remove()
  let cursor = layer.firstElementChild
  for (const part of parts) {
    const markup = typeof part === 'string' ? part : part.markup
    const key = typeof part === 'string' ? markup : part.key
    let node = previous.get(key)
    if (!node || node.parentNode !== layer) {
      if (cursor) cursor.insertAdjacentHTML('beforebegin', markup)
      else layer.insertAdjacentHTML('beforeend', markup)
      node = cursor ? cursor.previousElementSibling : layer.lastElementChild
    } else if (node !== cursor) {
      layer.insertBefore(node, cursor)
    }
    if (typeof part !== 'string' && node.getAttribute('opacity') !== String(part.opacity)) {
      node.setAttribute('opacity', part.opacity)
    }
    current.set(key, node)
    cursor = node.nextElementSibling
  }
  while (cursor) {
    const next = cursor.nextElementSibling
    cursor.remove()
    cursor = next
  }
  wireParts.set(layer, current)
}
'''+s[end:];s=s.replace('seams.push(`<g class="current-marker','seams.push({key, opacity: emphasis, markup: `<g class="current-marker').replace("${train ? '' : arrowMark}</g>`)","${train ? '' : arrowMark}</g>`})");s=s.replace('travellingLights.push(`<g class="travelling-light"','travellingLights.push({key: `${key}-${compact}`, opacity: emphasis / Math.sqrt(flows.length), markup: `<g class="travelling-light"').replace("${train ? '' : poolMark(3.3, compact, true)}</g>`)","${train ? '' : poolMark(3.3, compact, true)}</g>`})");s=s.replace('updateWireLayer(svg, `<defs>','updateWireLayer(svg, [`<defs>').replace('${poolGradient}</defs><g class="river-reflections"','${poolGradient}</defs>`, `<g class="river-reflections"').replace("${branchLights.join('')}</g>${travellingLights.join('')}${edges.join('')}${overlays.join('')}`)","${branchLights.join('')}</g>`, ...travellingLights, ...edges, ...overlays])").replace("updateWireLayer(front, seams.join(''))","updateWireLayer(front, seams)");p.write_text(s)
