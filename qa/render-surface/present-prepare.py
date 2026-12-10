from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/lens.js';s=p.read_text();old="const field = stage.getContext('2d')";assert old in s;s=s.replace(old,"const field = stage.getContext('2d', { desynchronized: true })");old="optics = { ctx: canvas.getContext('2d'), x:";assert old in s;s=s.replace(old,"optics = { ctx: canvas.getContext('2d', { desynchronized: true }), x:");p.write_text(s)
