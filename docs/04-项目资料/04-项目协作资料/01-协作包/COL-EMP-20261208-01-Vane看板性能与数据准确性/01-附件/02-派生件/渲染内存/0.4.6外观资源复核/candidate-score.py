from pathlib import Path
import sys,json,math,gzip,runpy
p=Path(sys.argv[1]);h=runpy.run_path(str(p/'score-windows.py'));rows=h['rows'];window=h['window'];cur=p/('本机候选' if (p/'本机候选').exists() else 'current');result={'switch':[],'cold':[]}
for i in (1,2):
    sub=cur/f'cold-{i}';st=rows(sub/'stages.jsonl');rr=rows(sub/'rss.jsonl');assert st[-1]['completed'];pid=next(s for s in st if s.get('identity')=='product');nav=next(s['ms'] for s in st if s.get('stage')=='navigation');end=next(s['ms'] for s in st if s.get('stage')=='end');assert 59500<=end-nav<62500
    report={}
    for role in ['renderer','gpu']:
        series=[(r['ms'],g['rss']/2**20) for r in rr if nav<=r['ms']<end for g in r['processes'] if g['pid']==pid[role]];values=sorted(v for _,v in series);ts=[nav,*[t for t,_ in series],end];gap=max(b-a for a,b in zip(ts,ts[1:]));assert len(ts)-2>=54 and gap<5000;report[role]={'pid':pid[role],'p95':values[math.ceil(.95*len(values))-1],'peak':values[-1],'n':len(values),'gapMs':gap}
    result['cold'].append(report)
    r=json.loads((cur/f'switch-{i}.json').read_text());s=rows(cur/f'switch-{i}.rss.jsonl');assert r['completed'] and r['arm']=='switch' and r['checkpoints'][-1]['theme']=='dark' and r['checkpoints'][-1]['look']=='default';assert len(r['checkpoints'])==16 and all(c['canvases']==8 and not c['previewCount'] for c in r['checkpoints']);item={}
    for role in ['renderer','gpu','servicePid']:
        pid=s[0][role];assert all(row[role]==pid for row in s);a,b=[window(s,z['start'],z['end'],pid) for z in r['phases']];item[role]={'before':a,'after':b,'delta':round(b['p95']-a['p95'],2)}
    result['switch'].append(item)
print(json.dumps(result,indent=2))
