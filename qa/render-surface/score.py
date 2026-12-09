"""Score complete 0 → 12 → 0 single-page runs using the traced page PID and OS RSS."""
from pathlib import Path
import gzip,json,math,sys

def read(directory,name):
    file=directory/name
    text=file.read_bytes() if file.exists() else gzip.decompress(Path(str(file)+'.gz').read_bytes())
    return [json.loads(row) for row in text.splitlines()]

def score(directory):
    stages=read(directory,'stages.jsonl');rss=read(directory,'rss.jsonl')
    assert stages[-1].get('completed'), directory
    pid=next(row for row in stages if row.get('identity')=='product')
    at=lambda name:next(row['ms'] for row in stages if row.get('stage')==name)
    ready=at('ready');end=at('end')
    before=next(row for row in stages if row.get('inspect')=='before');after=next(row for row in stages if row.get('inspect')=='after300')
    assert after['angle']>before['angle'] and all(r['visibility']=='visible' and r['dpr']==2 and (r['width'],r['height'])==(800,1237) and r['nodes']==6 for r in stages if 'inspect' in r)
    for i in range(1,13):
        for kind,count in [('added',i),('ended',12-i)]:
            snap=next(row for row in stages if row.get('inspect')==f'{kind}-{i}')
            assert snap['active']==snap['markers']==count
    def window(role,start,stop):
        series=[(row['ms'],proc) for row in rss if start<=row['ms']<stop for proc in row['processes'] if proc['pid']==pid[role]]
        times=[start]+[t for t,_ in series]+[stop];span=(stop-start)/1000;maxgap=round(max(b-a for a,b in zip(times,times[1:]))/1000,3)
        assert len(series)>=.9*span-1 and maxgap<5,(directory,role,span,len(series),maxgap)
        vals=sorted(proc['rss']/2**20 for _,proc in series)
        footprints=sorted(proc['footprint']/2**20 for _,proc in series)
        return dict(n=len(vals),p95=round(vals[math.ceil(len(vals)*.95)-1],2),peak=round(vals[-1],2),footprintP95=round(footprints[math.ceil(len(vals)*.95)-1],2),maxGapSeconds=maxgap)
    return {role:{label:window(role,start,stop) for label,start,stop in [('pre',ready+5000,ready+24000),('active',ready+37000,ready+51000),('recovery',end-300000,end),('all',at('navigation'),end)]} for role in ['renderer','gpu']}

if __name__=='__main__':print(json.dumps({Path(p).name:score(Path(p)) for p in sys.argv[1:]},ensure_ascii=False,indent=2))
