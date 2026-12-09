"""Generate the shared light-field snapshot experiment from the integrated product."""
from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/lens.js';s=p.read_text()
def edit(a,b):
 global s
 assert s.count(a)==1,a;s=s.replace(a,b)
edit("  const field = stage.getContext('2d')", """  const scratch = typeof OffscreenCanvas === 'function' && typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function'
    ? new OffscreenCanvas(stage.width, stage.height) : null
  const offscreen = scratch?.getContext('2d')
  const presenter = offscreen && stage.getContext('bitmaprenderer')
  const field = presenter ? offscreen : stage.getContext('2d')
  let fieldImage = stage""")
edit('    scaleX = w / width', '''    if (presenter) {
      if (scratch.width !== w) scratch.width = w
      if (scratch.height !== h) scratch.height = h
    }
    scaleX = w / width''')
edit('ctx.drawImage(stage, sourceX','ctx.drawImage(fieldImage, sourceX')
a=s.index('    for (const edge of edges) {\n      paintLens(');b=s.index('\n  }\n  return { layout',a);block=s[a:b];s=s[:a]+'''    // All lenses read the same immutable frame before its ownership passes to the display.
    if (presenter) fieldImage = scratch.transferToImageBitmap()
    try {
'''+''.join('  '+line+'\n' for line in block.splitlines())+'''      if (presenter) presenter.transferFromImageBitmap(fieldImage)
    } finally {
      if (presenter) {
        fieldImage.close()
        fieldImage = stage
      }
    }'''+s[b:];p.write_text(s)
