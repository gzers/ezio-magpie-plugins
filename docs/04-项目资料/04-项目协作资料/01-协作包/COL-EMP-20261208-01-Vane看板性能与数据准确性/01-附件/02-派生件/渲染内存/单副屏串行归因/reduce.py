"""Reduce dedicated Edge samples. OS units are bytes; CDP fields keep their units."""
import argparse
import gzip
import json
import math
import re
from pathlib import Path

ARMS = ['a-os', 'b-infra', 'c-infra', 'd-os']
CHECKS = ['blank', 'idle', 'busy', 'r1', 'r5', 'r14', 'r15', 'gc', 'pressure']
KEYS = set('''iosurface ioaccelerator gpu/angle gpu/viz_buffer_queue gpu/dawn skia/gpu_resources cc cc/tile_memory skia skia/sk_glyph_cache skia/sk_resource_cache canvas gpu gpu/command_buffer_memory gpu/mapped_memory gpu/transfer_buffer_memory gpu/transfer_cache gpu/shared_images gpu/gl/textures discardable shared_memory v8 v8/main/heap v8/main/malloc blink_gc blink_objects blink_gc/main/allocated_objects blink_gc/main/heap/allocated_objects blink_objects/Node blink_objects/LayoutObject blink_objects/Resource blink_objects/ArrayBufferContents malloc malloc/partitions/allocator partition_alloc partition_alloc/partitions/array_buffer partition_alloc/partitions/buffer'''.split())


def lines(path):
    return [json.loads(line) for line in path.read_text().splitlines()]


def compress(path, value):
    path.write_bytes(gzip.compress(value.encode(), mtime=0))


def percentile(numbers, percent):
    return sorted(numbers)[math.ceil(len(numbers) * percent / 100) - 1]


def os_window(samples, start, end, pid):
    readings = [(s['ms'], p) for s in samples if start <= s['ms'] <= end for p in s['processes'] if p['pid'] == pid]
    assert len(readings) > (end - start) / 1000 * .8, (pid, start, end, len(readings))
    result = {'n': len(readings), 'maxGapSeconds': round(max((b[0] - a[0]) for a,b in zip(readings,readings[1:])) / 1000, 2)}
    for key in ['rss', 'footprint']:
        values = [p[key] / 1048576 for _,p in readings]; assert min(values) > 0
        result[key] = {f'p{pct}': round(percentile(values, pct), 2) for pct in (50,95,100)}
    return result


def fields(dumps, pid):
    allocators, totals, types, tiles = {}, {}, {}, []
    for row in dumps:
        if row['pid'] != pid: continue
        for key, alloc in row['dumps'].get('allocators', {}).items():
            if re.fullmatch(r'cc/tile_manager_[^/]+/tile_[^/]+',key):
                attrs=alloc.get('attrs',{}); scalar=lambda k:int(attrs[k]['value'],16) if k in attrs else None
                tiles.append({'w':scalar('width'),'h':scalar('height'),'gpuBytes':scalar('gpu_memory'),'priority':attrs.get('priority',{}).get('value')})
            prefix = 'blink_objects/blink_gc/main/'
            if key.startswith(prefix) and key.count('/') == 3:
                kind = re.sub(r' \(0x[0-9A-Fa-f]+\)$','',key[len(prefix):]); size = alloc.get('attrs',{}).get('size',{})
                if size.get('units')=='bytes': types[kind] = types.get(kind,0) + int(size['value'],16)
            if key in KEYS:
                allocators[key] = {k:{'unit':v['units'], 'value':int(v['value'],16)} for k,v in alloc.get('attrs',{}).items() if v.get('type') == 'scalar'}
        totals.update(row['dumps'].get('process_totals',{}))
    assert allocators and totals, pid
    return {'processTotals':totals, 'allocators':allocators, 'tiles':tiles,'largestBlinkTypesBytes':dict(sorted(types.items(),key=lambda kv:-kv[1])[:12])}


def process(root, name, dest):
    folder = root/name; dest.mkdir(exist_ok=True,parents=True); rows = lines(folder/'stages.jsonl')
    assert rows[-1].get('completed') and rows[0]['short'] is False and rows[0]['package'] == '0.4.6'
    st = {r['stage']:r['ms'] for r in rows if 'stage' in r}; checks = {r['checkpoint']:r['ms'] for r in rows if 'checkpoint' in r}
    assert all(t <= (checks[k]-st['recovery'])/1000 <= t+3 for k,t in zip(['r1','r5','r14','r15'],[60,300,840,900]))
    assert 29000 <= st['recovery']-st['busy'] < 36000 and st['busy']-st['idle'] >= 120000
    assert st['navigation']-st['blank']>=60000 and st['pressure']-st['gc']>=15000 and st['end']-st['pressure']>=30000
    views = {r['inspect']:r for r in rows if 'inspect' in r}
    for label, active in [('idle-start',0),('busy-start',12),('recovered-start',0),('before-probes',0),('after-probes',0)]:
        r=views[label];assert (r['active'],r['markers'],r['nodes'],r['theme'],r['version'],r['width'],r['height'],r['dpr'],r['visibility']) == (active,active,6,'dark','0.4.6',800,1237,2,'visible')
    assert len({v['angle'] for v in views.values() if v['angle'] is not None})>=5
    ids = {r['identity']:r for r in rows if 'identity' in r}; assert ids['blank']['gpu']==ids['product']['gpu']
    samples = lines(folder/'rss.jsonl'); bounds = {
        'blank': (st['navigation']-30000,st['navigation']), 'idle': (st['idle']+90000,st['idle']+120000),
        'busy': (st['busy'],st['busy']+30000), **{k:(at-30000,at) for k,at in checks.items()},
        'gc':(st['pressure']-10000,st['pressure']), 'pressure':(st['end']-15000,st['end']),
        'budgetTail':(checks['r15']-300000,checks['r15']), 'budgetRun':(st['navigation'],checks['r15'])}
    windows={}; allpids={v[k] for v in ids.values() for k in ['gpu','renderer']}
    for k,(start,end) in bounds.items():
        p=ids['blank' if k=='blank' else 'product'];windows[k]={role:os_window(samples,start,end,p[role]) for role in ['gpu','renderer']}
    target_samples=[dict(ms=s['ms'],processes=[p for p in s['processes'] if p['pid'] in allpids]) for s in samples]
    compress(dest/(name+'-rss.jsonl.gz'), ''.join(json.dumps(s,separators=(',',':'))+'\n' for s in target_samples)); (dest/(name+'-stages.jsonl')).write_bytes((folder/'stages.jsonl').read_bytes())
    snap={}
    if rows[0]['arm']=='infra':
        for k in CHECKS:
            raw=json.loads(gzip.decompress((folder/(k+'.json.gz')).read_bytes()));p=ids['blank' if k=='blank' else 'product'];snap[k]={role:fields(raw,p[role]) for role in ['gpu','renderer']}
            # Store only the two identified processes. Omit fetch/cache URL keys and address graphs.
            # All scalar fields used in the report and class-level Blink entries remain replayable.
            trimmed=[]
            for row in raw:
                if row['pid'] not in [p['gpu'],p['renderer']]: continue
                d=row['dumps'];keep={'process_totals':d['process_totals']} if 'process_totals' in d else {'allocators':{key:v for key,v in d['allocators'].items() if key in KEYS or re.fullmatch(r'cc/tile_manager_[^/]+/tile_[^/]+',key) or (key.startswith('blink_objects/blink_gc/main/') and key.count('/')==3)}}
                trimmed.append({'pid':row['pid'],'role':row['role'],'dumps':keep})
            (dest/name).mkdir(exist_ok=True);compress(dest/name/(k+'.json.gz'),json.dumps(trimmed,separators=(',',':')))
        compress(dest/(name+'-allocators.json.gz'),json.dumps(snap,separators=(',',':')))
    return {'begin':st['blank'],'end':st['end'],'windows':windows}


def main():
    parser=argparse.ArgumentParser();parser.add_argument('root',type=Path);parser.add_argument('destination',type=Path);parser.add_argument('arms',nargs='*',default=ARMS);args=parser.parse_args()
    result={arm:process(args.root,arm,args.destination) for arm in args.arms}; runs=list(result.values()); assert all(x['end']<y['begin'] for x,y in zip(runs,runs[1:]));(args.destination/'windows.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')

if __name__=='__main__':main()
