"""Rescore each fresh process, preserving OS absolute RSS, GPU and service separately."""
from pathlib import Path
import gzip,json,math,sys

def rows(path):
    data=path.read_bytes() if path.exists() else gzip.decompress(Path(str(path)+'.gz').read_bytes())
    return [json.loads(line) for line in data.splitlines()]

def window(samples,start,end,pid):
    run=[row for row in samples if start<=row['time']<end]; duration=(end-start)/1000
    values=sorted(row['memory'][str(pid)] for row in run); times=[start,*[r['time'] for r in run],end]
    gap=max(b-a for a,b in zip(times,times[1:]))
    assert len(values)>=.9*duration-1 and gap<5000,(len(values),duration,gap)
    return dict(samples=len(values),maxGapMs=gap,p95=round(values[math.ceil(len(values)*.95)-1],4),peak=values[-1])

def score(root):
    out=[]
    for i,arm in enumerate(('idle','settings','switch','switch','settings','idle'),1):
        prefix=f'{i}-{arm}'; trial=json.loads((root/(prefix+'.json')).read_text()); rss=rows(root/(prefix+'.rss.jsonl')); assert trial['completed'] and trial['arm']==arm
        points=trial['checkpoints'];assert len(points)==16 and [p['cycle'] for p in points]==[*range(15),'restored'];assert all(p['canvases']==8 and p['live']==0 and p['branches']==6 and p['previewCount']==0 for p in points)
        assert (points[-1]['look'],points[-1]['theme'],points[-1]['backdropImages'])==('default','dark',0)
        assert all(points[k]['ms']<=trial['actionStart']+2500*(k+1) for k in range(15));before,after=trial['phases']; assert 39990<=after['start']-trial['actionStart']<40700
        result={'i':i,'arm':arm}
        for role in ('renderer','gpu','servicePid'):
            pid=rss[0][role];assert all(r[role]==pid for r in rss); assert role!='renderer' or pid==trial['renderer']
            res={p['name']:window(rss,p['start'],p['end'],pid) for p in [before,after]};res['deltaP95']=round(res['after']['p95']-res['before']['p95'],2);res['action']=window(rss,trial['actionStart'],after['start'],pid);result[role]=res
        assert all(abs(result['renderer'][p['name']]['p95']-p['p95MiB'])<.0001 for p in trial['phases']);out.append(result)
    return out
if __name__=='__main__':print(json.dumps(score(Path(sys.argv[1])),indent=2,ensure_ascii=False))
