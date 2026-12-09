"""Reconstruct PID-specific OS windows, allocator samples and intervention checks."""
import gzip
import json
import math
import sys
from pathlib import Path

FIELDS = {'blinkCapacity': ('blink_gc', 'size'), 'blinkObjects': ('blink_gc/main/allocated_objects', 'size'),
          'tilesEffective': ('cc/tile_memory', 'effective_size')}
SINKS = ('nodes', 'paths', 'optics')
LABELS = ('before','all12','zero','plus2','plus10','plus60')
WINDOWS = {'before':(5,24), 'active':(37,51), 'recovery':(65,365), 'finalMinute':(305,365), 'observed':(0,365)}


def records(path):
    raw = path.read_bytes() if path.exists() else gzip.decompress(Path(str(path)+'.gz').read_bytes())
    return [json.loads(line) for line in raw.splitlines()]


def item(rows, key, value):
    matches = [r for r in rows if r.get(key)==value]
    assert len(matches)==1, (key, value, len(matches))
    return matches[0]


def validate(directory, arm, mode):
    events = records(directory/'stages.jsonl')
    assert events[-1].get('completed') and events[0]['arm']==arm and events[0]['mode']==mode
    pid = item(events, 'identity','product')
    assert pid['renderer'] > 0 and pid['gpu'] > 0 and pid['renderer'] != pid['gpu']
    start = item(events, 'stage','ready')['ms']
    for i in range(1,13):
        for prefix,n,deadline in [('added-',i,24+i),('ended-',12-i,50+i)]:
            s = item(events,'inspect',f'{prefix}{i}')
            assert s['active']==s['markers']==n and abs(s['ms']-start-1000*deadline) < 1200, (directory,s)
    end = 'endRecovery' if arm=='os' else 'plus60'
    pre = item(events,'counter','before')
    zero = item(events,'counter','zero')
    assert pre['mode']=='control' and zero['mode']==mode and abs(zero['ms']-start-62000)<1200
    previous=zero
    for label in ['plus2','plus10','plus60']+(['endRecovery'] if arm=='os' else []):
        current=item(events,'counter',label)
        assert current['mode']==mode and current['angle']>previous['angle'] and current['elapsed']>previous['elapsed']
        for key in SINKS:
            delta=current[key]-previous[key]
            assert (delta==0 if key==mode else delta>0), (directory,label,key,delta)
        previous=current
    for row in events:
        if 'inspect' in row:
            assert (row['width'],row['height'],row['dpr'],row['visibility'],row['theme'],row['nodes'])==(800,1237,2,'visible','dark',6)
        if 'checkpoint' in row: assert abs(row['actualStart']-row['seconds'])<1.2, (directory,row)
    for label in ('plus2','plus10','plus60',end):
        reading=item(events,'inspect',label)
        assert reading['active']==reading['markers']==0 and reading['svgElements']==93
    assert all(zero[k]>pre[k]>0 for k in SINKS)
    return {'browser':events[0]['browser'], 'angleAdvance':round(previous['angle']-zero['angle'],4),
            'operationCounts':{k:previous[k]-zero[k] for k in SINKS}}, start, pid


def measurement(directory):
    arm,seq,mode=directory.name.split('-')
    out,start,pids=validate(directory,arm,mode)
    if arm=='infra':
        data={}
        for label in LABELS:
            records_=json.loads(gzip.decompress((directory/(label+'.json.gz')).read_bytes()))
            alloc={}
            for record in records_:
                if record['pid']==pids['renderer']:alloc.update(record['dumps'].get('allocators',{}))
            data[label]={k: round(int(alloc[name]['attrs'][attr]['value'],16)/2**20,4) for k,(name,attr) in FIELDS.items()}
        out['snapshots']=data
    else:
        assert not list(directory.glob('plus*.json.gz'))
        rows=records(directory/'rss.jsonl');out['windows']={}
        for label,(lo,hi) in WINDOWS.items():
            lower,upper=start+lo*1000,start+hi*1000
            selected=[row for row in rows if lower<=row['ms']<upper]; window=out['windows'][label]={}
            for role in ('renderer','gpu'):
                samples=[(row['ms'],p['rss']/2**20) for row in selected for p in row['processes'] if p['pid']==pids[role]]
                times=[lower]+[t for t,v in samples]+[upper];gap=max(b-a for a,b in zip(times,times[1:]))
                assert len(samples)>=math.floor(.9*(hi-lo)) and gap<5000,(directory,label,role,len(samples),gap)
                vals=sorted(v for _,v in samples)
                window[role]={'n':len(vals),'maxGapMs':gap,'p95':round(vals[math.ceil(.95*len(vals))-1],3),'peak':round(vals[-1],3)}
    return out


def main():
    root=Path(sys.argv[1]); runs={}
    for arm,first in [('infra',['control','nodes','paths','optics']),('os',['control','optics','paths','nodes'])]:
        for i,mode in enumerate(first+first[::-1],1):
            name=f'{arm}-{i}-{mode}';runs[name]=measurement(root/name)
    print(json.dumps(runs,indent=2))

if __name__=='__main__':main()
