"""Read back the frozen build, runtime evidence, and release target before publishing."""
from pathlib import Path
import json
import runpy
import subprocess
import sys
import tempfile

root, lab = map(Path, sys.argv[1:3]); source = '720ab65af8094ee7a72c415f4c0a29860da5ed2e'
assert subprocess.check_output(['git','-C',root/'code','rev-parse',source],text=True).strip() == source
results = json.loads(subprocess.check_output([sys.executable,lab/'artifacts.py',lab/'product/dist']))
assert results == json.loads((lab/'payload.json').read_bytes()) and results['source'] == source
functional = [json.loads(row) for row in (lab/'functional.jsonl').read_bytes().splitlines()]
assert len(functional) == len(set(r['name'] for r in functional)) == 16 and all(r['exit'] == 0 for r in functional)
observed = json.loads((lab/'matrix/worker/variants-results/results.json').read_bytes()); assert len(observed) == 9 and all(o['completed'] and o['exit'] == 0 for o in observed)
windows = json.loads((lab/'windows/run.json').read_bytes()); assert windows['conclusion'] == 'success'
raw = lab/'long-gate'; gates = json.loads((raw/'gates.json').read_bytes()); looks = ('default','builtin-stars','fixture-filter'); assert set(gates) == set(looks)
verify = runpy.run_path(str(lab/'verify-scenes.py'))['verify']; rows=[]
for name in looks:
    log = raw/(name+'.jsonl'); args=[sys.executable,lab/'product/plugins/page-vane/tests/soak-report.py','--natural',log]; res=subprocess.run(args,capture_output=True)
    assert res.returncode in (0,1) and not res.stderr, res.stderr
    row, = json.loads(res.stdout); assert row['budget']==gates[name] and row['archived']==253 and row['elapsedSeconds']>=7200
    assert row == json.loads((raw/(name+'.score.json')).read_bytes())[0]
    with log.open() as scenes: observations=verify(scenes,name)
    stages=row['phases']; measured=lambda ph:stages[ph]['sampledAt1Hz']['renderer']; assert {x['scope'] for x in row['response']}=={'embedded','standalone'}
    rows.append(dict(appearance=name,observations=observations,archived=row['archived'],seconds=row['elapsedSeconds'],idleP95=measured('idle')['lastFiveMinutes']['p95MiB'],recoveryP95=measured('recovery')['lastFiveMinutes']['p95MiB'],peak=row['sampledPeakMiB'],reference=row['budget']))
print(json.dumps(dict(source=source,soaks=rows,files=results['files'],sha256=results['sha256'],functionalPassed=len(functional),windows=windows['url']),indent=2))
