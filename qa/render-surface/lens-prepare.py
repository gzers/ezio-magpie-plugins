from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/lens.js';s=p.read_text();key='  const glassState = new WeakMap()';s=s.replace(key,key+'''
  const lensRasters = new Map()
  function lensRaster(size) {
    if (!lensRasters.has(size)) {
      const canvas = typeof OffscreenCanvas === 'function' && typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function' ? new OffscreenCanvas(size, size) : null
      lensRasters.set(size, canvas?.getContext('2d') || null)
    }
    return lensRasters.get(size)
  }''');a=s.index('      optics = { ctx: canvas.getContext');b=s.index('    optics.size = size',a);s=s[:a]+'''      const presenter = lensRaster(size) && canvas.getContext('bitmaprenderer')
      optics = { presenter, ctx: presenter ? null : canvas.getContext('2d'), x: 0, y: 0, warm: 0 }
      glassState.set(canvas, optics)
    }
    if (optics.presenter) optics.ctx = lensRaster(size)
'''+s[b:];target="    surfaces.set('gateway', surface(plot.querySelector('.hub-lens'), bird.width))";s=s.replace(target,target+'''
    const sizes = new Set(Array.from(surfaces.values(), optics => optics.size))
    for (const size of lensRasters.keys()) if (!sizes.has(size)) lensRasters.delete(size)''');a=s.index('\n  }\n\n  function paint(angle, hub, edges, routes');s=s[:a]+'''
    if (port.presenter) {
      const bitmap = ctx.canvas.transferToImageBitmap()
      try { port.presenter.transferFromImageBitmap(bitmap) }
      finally { bitmap.close() }
    }'''+s[a:];p.write_text(s)
