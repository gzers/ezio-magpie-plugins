"""Verify the report, measured payload and collaboration-package receipt. No browser needed."""
import gzip
import hashlib
import json
import math
import re
import subprocess
import sys
from pathlib import Path

folder = Path(__file__).resolve().parent
package = folder.parents[3]
report = next((package / '03-迭代资料/2026-12-09').glob('13-Vane-0.4.6-*.md'))
manifest = {row['path']: row for row in json.loads((package / 'manifest.json').read_bytes())['files']}
checks = [report, package / 'README.md', *(f for f in folder.rglob('*') if f.is_file())]
for path in checks:
    item = manifest[str(path.relative_to(package))]
    raw = path.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == item['sha256'] and len(raw) == item['size_bytes'], path
assert str(report.relative_to(package)) in (package / 'README.md').read_text()
for target in re.findall(r'\]\(([^)]+)\)', report.read_text()):
    assert (report.parent / target).exists(), target
computed = subprocess.check_output([sys.executable, str(folder / 'derive.py'), str(folder)])
assert computed == (folder / 'results.json').read_bytes()
results = json.loads(computed)
for run in ('os-base1', 'os-variant1', 'os-variant2', 'os-base2'):
    path = folder / run
    stages = [json.loads(x) for x in (path / 'stages.jsonl').read_bytes().splitlines()]
    start = next(row['ms'] for row in stages if row.get('stage') == 'ready')
    renderer = next(row['renderer'] for row in stages if row.get('identity') == 'product')
    series = []
    for raw in gzip.decompress((path / 'rss.jsonl.gz').read_bytes()).splitlines():
        row = json.loads(raw)
        if 65000 <= row['ms'] - start < 365000:
            series.extend(proc['rss'] for proc in row['processes'] if proc['pid'] == renderer)
    p95 = sorted(series)[math.ceil(len(series) * 0.95) - 1] / (1024 * 1024)
    assert round(p95, 2) == results[run]['recovery']['renderer']['p95']
    assert f'{p95:.2f}' in report.read_text()
print(f'{len(checks)} SHA-256 and size entries, report links, byte-identical recompute, four recovery P95 values OK')
