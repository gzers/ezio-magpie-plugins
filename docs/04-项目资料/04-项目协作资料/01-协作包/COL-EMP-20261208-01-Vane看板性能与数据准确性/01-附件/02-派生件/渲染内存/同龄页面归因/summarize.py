"""Recompute matched-age OS windows and natural MemoryInfra snapshots from archived data."""
import gzip
import json
import math
import sys
from pathlib import Path

RUNS = ['1-os-idle','2-os-burst','3-os-burst','4-os-idle','5-infra-burst','6-infra-idle','7-infra-idle','8-infra-burst']
CHECKS = {'before': 15, 'active': 44, 'after60': 125, 'after300': 365}
# Fields describe different ownership views. Never add them to estimate RSS.
FIELDS = {
    'blinkCapacity': ('blink_gc','size'), 'blinkObjects': ('blink_gc/main/allocated_objects','size'),
    'tiles': ('cc/tile_memory','effective_size'), 'compositor': ('cc','effective_size'),
    'canvas': ('canvas','effective_size'), 'skia': ('skia','size'), 'sharedMemory': ('shared_memory','effective_size'),
    'transferBuffers': ('gpu/transfer_buffer_memory','effective_size'), 'v8Heap': ('v8/main/heap','size'),
    'mallocObjects': ('malloc','allocated_objects_size'), 'paAllocated': ('malloc/partitions/allocator','allocated_size'),
    'paCommitted': ('malloc/partitions/allocator','virtual_committed_size'),
    'paObjects': ('malloc/partitions/allocator','allocated_objects_size'),
    'paDecommittable': ('malloc/partitions/allocator','decommittable_size'),
    'iosurface': ('iosurface','effective_size'), 'skiaGpu': ('skia/gpu_resources','effective_size'), 'discardable': ('discardable','effective_size'), 'sharedImages': ('gpu/shared_images','size'),
}

def read_lines(path):
    if path.is_file(): text=path.read_text()
    else: text=gzip.decompress(Path(str(path)+'.gz').read_bytes()).decode()
    return [json.loads(s) for s in text.splitlines()]

def mib(n): return round(n / 1048576, 3)

def snapshots(path,pid):
    rows=json.loads(gzip.decompress(path.read_bytes())); alloc={}
    for row in rows:
        if row['pid']==pid: alloc.update(row['dumps'].get('allocators',{}))
    assert alloc, (path,pid)
    info={}
    for name,(key,attr) in FIELDS.items():
        entry=alloc.get(key,{}).get('attrs',{}).get(attr)
        info[name]=mib(int(entry['value'],16)) if entry and entry['units']=='bytes' else None
    return info

def window(samples,pid,start,end):
    pts=[(r['ms'],p) for r in samples if start<=r['ms']<end for p in r['processes'] if p['pid']==pid]
    duration=(end-start)/1000
    assert len(pts)>=math.floor(.9*duration) and len(pts)>0, (pid,duration,len(pts))
    result={'n':len(pts),'maxGapSec':round(max([pts[0][0]-start,end-pts[-1][0]]+[b[0]-a[0] for a,b in zip(pts,pts[1:])])/1000,2)}
    assert result['maxGapSec'] < 5, (pid,start,end,result)
    for k in ['rss','footprint']:
        values=sorted(p[k] for _,p in pts);assert min(values)>0
        result[k]={str(q):mib(values[math.ceil(len(values)*q/100)-1]) for q in [50,95,100]}
    return result

def process(root,name):
    folder=root/name;logs=read_lines(folder/'stages.jsonl');step={r['stage']:r['ms'] for r in logs if 'stage'in r};flags={r['inspect']:r for r in logs if 'inspect'in r};checks={r['checkpoint']:r for r in logs if 'checkpoint'in r};pid=next(r for r in logs if r.get('identity')=='product');samples=read_lines(folder/'rss.jsonl');origin=step['ready'];arm=logs[0]['arm'];burst=logs[0]['scenario']=='burst'
    assert logs[-1].get('completed') and logs[0]['package']=='0.4.6' and logs[0]['version']=='Edg/158.0.4370.61'
    assert name.endswith(logs[0]['scenario']) and ('-'+arm+'-') in name
    assert set(checks)==set(CHECKS) and all(abs(checks[k]['actualStart']-sec)<1 for k,sec in CHECKS.items())
    for label,view in flags.items():
        count=0
        if burst:
            if label.startswith('added-'):count=int(label.split('-')[1])
            if label.startswith('ended-'):count=12-int(label.split('-')[1])
            if label=='active':count=12
        assert (view['active'],view['markers'],view['nodes'],view['visibility'],view['width'],view['height'],view['dpr'],view['theme'])==(count,count,6,'visible',800,1237,2,'dark'),(name,label)
    assert len([k for k in flags if k.startswith('added-')])==12 and len([k for k in flags if k.startswith('ended-')])==12
    assert len({flags[k]['angle'] for k in CHECKS})==4
    assert len({str(flags[k]['canvases']) for k in CHECKS})==1
    windows={}
    for label,(a,b) in {'pre':(5,24),'busy':(37,51),'matched':(65,365),'lastMinute':(305,365),'observed':(0,365)}.items():
        windows[label]={role:window(samples,pid[role],origin+a*1000,origin+b*1000) for role in ['renderer','gpu']}
    result={'start':step['navigation'],'end':step['end'],'windows':windows,'views':{k:{f:flags[k][f] for f in ['documentElements','svgElements','angle']} for k in CHECKS}}
    if arm=='infra':
        result['infra']={}
        for label in CHECKS:
            mem=next(r for r in logs if r.get('dump')==label); data={role:snapshots(folder/(label+'.json.gz'),pid[role]) for role in ['renderer','gpu']};data['dom']=mem['dom'];data['usedJs']=mib(mem['heap']['usedSize']);result['infra'][label]=data
    return result

if __name__=='__main__':
    folder=Path(sys.argv[1]);runs=sys.argv[2:] or RUNS;data={name:process(folder,name) for name in runs}
    values=sorted(data.values(),key=lambda r:r['start']);assert all(a['end']<b['start'] for a,b in zip(values,values[1:]));print(json.dumps(data,indent=2))
