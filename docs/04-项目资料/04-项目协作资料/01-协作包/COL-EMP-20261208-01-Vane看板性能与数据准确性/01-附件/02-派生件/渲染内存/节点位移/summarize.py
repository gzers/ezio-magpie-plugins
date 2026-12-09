"""Run with the evidence directory as argument; all memory quantities in MiB."""
import gzip, json, math, statistics, sys
from pathlib import Path
base = Path(sys.argv[1])
def read(file):
    if not file.exists():
        with gzip.open(str(file)+'.gz', 'rt') as f: return [json.loads(line) for line in f]
    return [json.loads(line) for line in file.read_text().splitlines()]

def p95(v): return sorted(v)[math.ceil(len(v)*0.95)-1]
rows=[]
for run in sorted(base.glob('run-*')):
    stages=read(run/'stages.jsonl')
    assert stages[-1].get('completed')
    clock={i['stage']:i['ms'] for i in stages if 'stage' in i}
    who=next(i for i in stages if i.get('identity')=='product')
    raw=[r for r in read(run/'rss.jsonl') if clock['sample']<=r['ms']<clock['sample-end']]
    def samples(pid):return [next(p['rss'] for p in r['processes'] if p['pid']==pid)/2**20 for r in raw]
    rss=samples(who['renderer']);gpu=samples(who['gpu'])
    assert len(rss)>=28
    m=next(i for i in stages if 'startMetrics' in i)
    delta=lambda k:m['finishMetrics'][k]-m['startMetrics'][k]
    rows.append(dict(run=run.name,n=len(rss),rssMedian=round(statistics.median(rss),2),rssP95=round(p95(rss),2),rssPeak=round(max(rss),2),gpuP95=round(p95(gpu),2),styleMsPerSec=round(1000*delta('RecalcStyleDuration')/delta('Timestamp'),3),recalcPerSec=round(delta('RecalcStyleCount')/delta('Timestamp'),2)))
print(json.dumps(rows,indent=2))
