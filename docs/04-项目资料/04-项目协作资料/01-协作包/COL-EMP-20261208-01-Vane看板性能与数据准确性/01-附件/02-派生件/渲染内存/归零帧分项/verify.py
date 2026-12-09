"""Run inside the evidence directory. Hashes cover the report, data, scripts and index."""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

root=Path(__file__).resolve().parent
pkg=root.parents[3]
report=next((pkg/'03-迭代资料/2026-12-09').glob('14-Vane-0.4.6-*.md'))
index=pkg/'README.md'
entries={r['path']:r for r in json.loads((pkg/'manifest.json').read_text())['files']}
files=[report,index,*[f for f in root.rglob('*') if f.is_file() and '__pycache__' not in f.parts]]
for f in files:
    raw=f.read_bytes();info=entries[str(f.relative_to(pkg))]
    assert len(raw)==info['size_bytes'] and hashlib.sha256(raw).hexdigest()==info['sha256'],f
assert str(report.relative_to(pkg)) in index.read_text()
for target in re.findall(r'\]\(([^)]+)\)',report.read_text()):assert (report.parent/target).exists(),target
actual=subprocess.check_output([sys.executable,str(root/'reduce.py'),str(root)])
assert actual==(root/'results.json').read_bytes()
summary=json.loads(actual)
for k,v in summary.items():
    if 'windows' in v:
        for window,stat in [('recovery','p95'),('observed','peak')]:
            value=v['windows'][window]['renderer'][stat]
            assert f'{value:.2f}' in report.read_text(),(k,window,stat)
    else:
        for t in ('zero','plus10','plus60'):
            assert f"{v['snapshots'][t]['blinkCapacity']:.2f}" in report.read_text(),(k,t)
pixels=[json.loads(line) for line in (root/'pixels.jsonl').read_bytes().splitlines()]
assert len(pixels)==8 and {(r['engine'],r['theme'],r['scene']) for r in pixels}=={(a,b,c) for a in ('webkit','chromium') for b in ('light','dark') for c in ('idle','active')}
assert all(p['matchingRgba'] and p['canvases']==9 and p['matchingSvgElements']>0 for p in pixels)
print(f'{len(files)} size/hash checks, links, 16 reproduced runs and 8 visual comparisons OK')
