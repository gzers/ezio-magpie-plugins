"""Recompute per-process memory windows and SVG identity deltas from local fixture data."""
import json, gzip, sys, math
from pathlib import Path
base=Path(sys.argv[1]);result={}
def read(path):
    if path.exists(): return [json.loads(line) for line in path.read_text().splitlines()]
    with gzip.open(str(path)+'.gz','rt') as stream: return [json.loads(line) for line in stream]
for folder in sorted(base.glob('mem-*')):
    steps=read(folder/'stages.jsonl');assert steps[-1].get('completed');t={x['stage']:x['ms'] for x in steps if 'stage'in x};pid=next(x for x in steps if x.get('identity')=='product');rss=read(folder/'rss.jsonl');out={}
    assert t['end']-t['recovery']>=300000
    for label,start,end in [('idle',t['idle'],t['growing']),('busy',t['busy'],t['shrinking']),('recovery',t['recovery'],t['end']),('all',t['navigation'],t['end'])]:
        out[label]={}
        for role in ['renderer','gpu']:
            values=sorted(p['rss']/2**20 for s in rss if start<=s['ms']<end for p in s['processes'] if p['pid']==pid[role]);assert len(values)>=(end-start)/1000*.90
            out[label][role]=dict(n=len(values),p95=round(values[math.ceil(.95*len(values))-1],2),peak=round(max(values),2))
    result[folder.name]=out
if (base/'churn.jsonl').exists():
    data=read(base/'churn.jsonl');assert len(data)==100
    for engine in ['chromium','webkit']:
        for label in ['add','end']:
            for mode in ['baseline','candidate']:
                rows=[r for r in data if r['engine']==engine and r['mode']==mode and r['label'].startswith(label)];assert len(rows)==12
                result['-'.join((engine,mode,label))]={k:sum(r[k] for r in rows) for k in ['added','removed','created','detached','reattached']}
        for a in [r for r in data if r['engine']==engine and r['mode']=='baseline']:
            b=next(r for r in data if r['engine']==engine and r['mode']=='candidate' and r['label']==a['label']);assert [(x[0],x[1]) for x in a['front']]==[(x[0],x[1]) for x in b['front']]
print(json.dumps(result,indent=2))
