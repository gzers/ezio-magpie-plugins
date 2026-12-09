"""Recompute the report from system samples, allocator snapshots and DOM records."""
import gzip
import json
import math
import sys
from collections import Counter
from pathlib import Path

root = Path(sys.argv[1])
result = {}
labels = ['before', 'all12', 'left11', 'left6', 'left3', 'left1', 'left0', 'plus2', 'plus10', 'plus30', 'plus60']
fields = {'capacity': ('blink_gc', 'size'), 'objects': ('blink_gc/main/allocated_objects', 'size'),
          'tiles': ('cc/tile_memory', 'effective_size')}


def lines(path):
    raw = path.read_bytes() if path.exists() else gzip.decompress(Path(str(path) + '.gz').read_bytes())
    return list(map(json.loads, raw.splitlines()))


def find(rows, field, value):
    return next(row for row in rows if row.get(field) == value)


def checked_stages(directory):
    rows = lines(directory / 'stages.jsonl')
    assert rows[-1].get('completed'), directory
    assert all(row['actualStart'] - row['seconds'] < 1.2 for row in rows if 'checkpoint' in row), directory
    for row in rows:
        if 'inspect' in row:
            assert (row['width'], row['height'], row['dpr']) == (800, 1237, 2)
            assert row['visibility'] == 'visible' and row['nodes'] == 6
    idle = find(rows, 'stage', 'ready')
    burst = next(row['scenario'] for row in rows if 'scenario' in row) == 'burst'
    for i in range(1, 13):
        for tag, count in [('added-', i), ('ended-', 12 - i)]:
            sample = find(rows, 'inspect', tag + str(i))
            assert sample['active'] == sample['markers'] == (count if burst else 0)
            assert sample['ms'] >= idle['ms']
    return rows, find(rows, 'identity', 'product')


for name in ['a-burst', 'b-idle', 'c-burst', 'probe-1-hold', 'probe-2-run', 'probe-3-hold']:
    directory = root / name
    events, identity = checked_stages(directory)
    out = result[name] = {}
    for label in labels:
        view = find(events, 'inspect', label)
        mark = find(events, 'checkpoint', label)
        active = 12 if label == 'all12' else int(label[4:]) if label.startswith('left') else 0
        assert view['markers'] == view['active'] == (0 if name == 'b-idle' else active)
        dumps = json.loads(gzip.decompress((directory / (label + '.json.gz')).read_bytes()))
        alloc = {}
        for row in dumps:
            if row['pid'] == identity['renderer']:
                alloc.update(row['dumps'].get('allocators', {}))
        values = {key: round(int(alloc[k]['attrs'][a]['value'], 16) / 2**20, 3) for key, (k, a) in fields.items()}
        out[label] = dict(values, svg=view['svgElements'], nodes=view['documentElements'],
                          actualStart=mark['actualStart'], actualEnd=mark['actualEnd'])
    if name.startswith('probe-'):
        control = next(row['intervention'] for row in events if 'intervention' in row)
        end = find(events, 'inspect', 'plus60')
        assert (abs(end['angle'] - control['angle']) < 1e-9) == control['held']
        out['intervention'] = control


for name in ['os-base1', 'os-variant1', 'os-variant2', 'os-base2']:
    directory = root / name
    events, identity = checked_stages(directory)
    start = find(events, 'stage', 'ready')['ms']
    rss = lines(directory / 'rss.jsonl')
    out = result[name] = {}
    for label, lo, hi in [('pre', 5, 24), ('busy', 37, 51), ('recovery', 65, 365), ('all', 0, 365)]:
        lower, upper = start + lo * 1000, start + hi * 1000
        selected = [row for row in rss if lower <= row['ms'] < upper]
        out[label] = {}
        for role in ['renderer', 'gpu']:
            samples = [(row['ms'], proc['rss'] / 2**20) for row in selected
                       for proc in row['processes'] if proc['pid'] == identity[role]]
            times = [lower] + [t for t, _ in samples] + [upper]
            assert len(samples) >= .9 * (hi-lo) - 1 and max(b-a for a, b in zip(times, times[1:])) < 5000, (name, label)
            values = sorted(v for _, v in samples)
            out[label][role] = dict(n=len(values), p95=round(values[math.ceil(.95*len(values))-1], 2), peak=round(values[-1], 2))


for variant, filename in [('baseline', 'calls.jsonl'), ('variant', 'variant-calls.jsonl')]:
    for run in lines(root / filename):
        serial = run['mode'] == 'serial'
        assert abs(run['elapsed'] - (48000 if serial else 37000)) < 1500, (filename, run['elapsed'])
        out = result[variant+'-'+run['mode']] = {}
        for phase, (lo, hi) in {'enter': (3, 15), 'exit': (22, 34 if serial else 23),
                                'zero2to10': (35, 43) if serial else (24, 32)}.items():
            calls = [c for c in run['calls'] if lo*1000 <= c['at'] < hi*1000]
            html = [c for c in run['html'] if lo*1000 <= c['at'] < hi*1000]
            by_frame = Counter(c['frame'] for c in calls if c['name'] == 'render')
            writes = {k: {'n': sum(x['root'] == k for x in html), 'same': sum(x['root'] == k and x['same'] for x in html)}
                      for k in ['archive-metrics', 'mobile-map', 'motion', 'wires', 'current-overlay']}
            out[phase] = dict(calls=dict(Counter(c['name'] for c in calls)), maxRenderPerFrame=max(by_frame.values(), default=0), htmlWrites=writes)
    for run in lines(root / (variant+'-scopes.jsonl')):
        assert abs(run['elapsed'] - 48000) < 1500
        out = result[variant+'-scopes'] = {}
        for call in run['scoped']:
            if 22000 <= call['at'] < 34000:
                totals = out.setdefault(call['name'], Counter())
                totals.update({k: call[k] for k in ['attributes', 'attached', 'detached', 'text']})
                totals['calls'] += 1

pixels = lines(root / 'pixels.jsonl')
assert {(p['engine'], p['theme'], p['scene']) for p in pixels} == {
    (engine, theme, scene) for engine in ('webkit', 'chromium') for theme in ('dark', 'light') for scene in ('idle','active')}
assert len(pixels) == 8 and all(p['matchingRgba'] and p['canvases'] == 9 and p['matchingSvgElements'] > 0 for p in pixels)
panels = lines(root / 'panels.jsonl')
assert len(panels) == 2 and {p['engine'] for p in panels} == {'webkit', 'chromium'}
assert all(all(p[k] for k in ('pause','popover','pathFocus','activity','ledgerChange')) for p in panels)
print(json.dumps(result, indent=2))
