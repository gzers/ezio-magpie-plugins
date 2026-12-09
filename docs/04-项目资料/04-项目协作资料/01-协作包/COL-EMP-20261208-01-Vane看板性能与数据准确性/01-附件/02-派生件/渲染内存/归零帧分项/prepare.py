"""Create an instrumented *copy*. Every measurement uses the same instrumented files."""
import hashlib
from pathlib import Path
import shutil
import sys

source, target = map(Path, sys.argv[1:])
required = {
    'page/board.js': '7c93e6e78503ab1dabb91da7545e0c94b097a5cfc1c6b5473c5da47987d28050',
    'page/lens.js': '0d72c0d2f32ad65de472fc4774427796c0cca716a5ae7a18bcf227baf1489f8a',
    'page/topology/ports.js': 'ec8bc7d7bc73aaca0b9b4331e73d4af399d4f479a051843f9c12293c99b710d5',
}
for name, digest in required.items():
    assert hashlib.sha256((source / name).read_bytes()).hexdigest() == digest, name
shutil.copytree(source, target)

def edit(name, changes):
    file = target / 'page' / name
    text = file.read_text()
    for old, new in changes:
        assert text.count(old) == 1, (name, old)
        text = text.replace(old, new)
    file.write_text(text)

# Keep coordinates, curve construction, orbit time, and optical cadence running in every arm.
edit('board.js', [
    ('function paintOrbit(', '''const frameProbe = { mode: 'control', nodes: 0, paths: 0, optics: 0 }
function paintOrbit('''),
    ('for (const part of hubMotion.parts) part.style.translate = style', '''if (frameProbe.mode !== 'nodes') {
      for (const part of hubMotion.parts) part.style.translate = style
      frameProbe.nodes++
    }'''),
])
edit('topology/ports.js', [
    ('for (const part of edge.driftingParts) part.style.transform = transform', '''if (frameProbe.mode !== 'nodes') {
      for (const part of edge.driftingParts) part.style.transform = transform
      frameProbe.nodes++
    }'''),
    ("edge.wire.setAttribute('d', d)", "if (frameProbe.mode === 'paths') return\n    frameProbe.paths++\n    edge.wire.setAttribute('d', d)"),
])
edit('lens.js', [('    opticalElapsed = 0\n    const mix', '''    opticalElapsed = 0
    if (frameProbe.mode === 'optics') return
    frameProbe.optics++
    const mix''')])
