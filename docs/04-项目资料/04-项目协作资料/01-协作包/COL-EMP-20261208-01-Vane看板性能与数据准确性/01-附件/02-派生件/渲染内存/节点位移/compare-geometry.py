import json,sys
from pathlib import Path
runs=[json.loads(line) for line in Path(sys.argv[1]).read_text().splitlines()]
assert len(runs)==12
for a in [r for r in runs if r['mode']=='baseline']:
    b=next(r for r in runs if r['mode']=='group' and [r[k] for k in ('engine','width')]==[a[k] for k in ('engine','width')]);err={}; slots=[]; missing=[]; drift=[]
    def dist(x,y):return max(abs(m-n) for m,n in zip(x,y))
    for x in a['rows']:
        y=next(i for i in b['rows'] if i['id']==x['id'] and i['t']==x['t']);slots.append(dist(x['slot'],y['slot']))
        for part in set(x['visuals']) | set(y['visuals']):
            if part not in x['visuals'] or part not in y['visuals']:missing.append(part);continue
            err[part]=max(err.get(part,0),dist(x['visuals'][part],y['visuals'][part]))
        if x['t']==7:
            p=next(i for i in b['rows'] if i['id']==x['id'] and i['t']==2)
            drift.append(dist(y['slot'],p['slot']))
    print(json.dumps(dict(engine=a['engine'],width=a['width'],buttonDelta=max(slots),movingButton=max(drift),maxPartDelta=err,missing=missing,rimBaseline=max(i['rimError'] for i in a['rows'] if i['rimError'] is not None),rimGroup=max(i['rimError'] for i in b['rows'] if i['rimError'] is not None))))
