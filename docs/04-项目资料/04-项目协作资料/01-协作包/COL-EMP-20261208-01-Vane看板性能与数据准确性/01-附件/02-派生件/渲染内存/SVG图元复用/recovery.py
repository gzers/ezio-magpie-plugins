"""Inspect time dependence in the five-minute window. Does not add process RSS together."""
import gzip,json,math,sys
from pathlib import Path
root=Path(sys.argv[1]); summary={}
for run in sorted(root.glob('mem-*')):
    stages=[json.loads(s) for s in (run/'stages.jsonl').read_text().splitlines()];pid=next(s['renderer'] for s in stages if s.get('identity')=='product');start=next(s['ms'] for s in stages if s.get('stage')=='recovery');raw=run/'rss.jsonl';text=raw.read_text() if raw.is_file() else gzip.decompress((run/'rss.jsonl.gz').read_bytes()).decode();samples=[json.loads(s) for s in text.splitlines()];minutes=[]
    for minute in range(5):
        readings=[p for s in samples if minute*60000<=s['ms']-start<(minute+1)*60000 for p in s['processes'] if p['pid']==pid];assert len(readings)>=54
        row={'minute':minute+1,'samples':len(readings)}
        for field in ['rss','footprint']:
            values=sorted(p[field] for p in readings);row[field+'P95MiB']=round(values[math.ceil(.95*len(values))-1]/2**20,2)
        minutes.append(row)
    summary[run.name]=minutes
print(json.dumps(summary,indent=2))
