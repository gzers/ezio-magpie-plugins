from pathlib import Path
import sys

lens = Path(sys.argv[1]) / 'page/lens.js'
text = lens.read_text()
old = '    optics.size = size\n'
new = '''    if (optics.size !== size) {
      const r = size / 2
      optics.bands = [[1, 2.65], [.93, 2.06], [.86, 1.50], [.77, 1.1], [.66, .86]].map(([radius, reach]) => {
        const path = new Path2D()
        path.arc(r, r, r * radius, 0, Math.PI * 2)
        return { path, reach }
      })
    }
    optics.size = size
'''
assert text.count(old) == 1
text = text.replace(old, new)
old = '''    for (const [radius, reach] of [[1, 2.65], [.93, 2.06], [.86, 1.50], [.77, 1.1], [.66, .86]]) {
      const d = diameter * reach
      ctx.save()
      ctx.beginPath()
      ctx.arc(r, r, r * radius, 0, Math.PI * 2)
      ctx.clip()
'''
new = '''    for (const { path, reach } of port.bands) {
      const d = diameter * reach
      ctx.save()
      ctx.clip(path)
'''
assert text.count(old) == 1
lens.write_text(text.replace(old, new))
