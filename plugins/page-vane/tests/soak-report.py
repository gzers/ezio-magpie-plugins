"""Summarize a full two-hour Edge run from soak.cjs on a dedicated browser per page."""
import argparse
import json
import math
from pathlib import Path


def p95(values):
    return sorted(values)[math.ceil(len(values) * 0.95) - 1]


def summarize(path):
    with path.open() as source:
        rows = [json.loads(line) for line in source if line.strip()]
    if not rows or rows[-1].get('completed') is not True:
        raise ValueError(f'{path} has no completion record')
    completed = rows.pop()
    if completed['elapsedSeconds'] < 7200:
        raise ValueError(f'{path} covers less than two hours')
    result = {'appearance': rows[0]['appearance'], 'dpi': rows[0]['dpi'], 'os': rows[0]['os'],
              'browser': rows[0]['surfaces'][0]['browser'], **completed, 'phases': {}}
    ids = set()
    for phase, expected in [('idle', 0), ('busy', 12), ('recovery', 0)]:
        samples = [row for row in rows if row['phase'] == phase]
        elapsed = [row['elapsedSeconds'] for row in samples]
        if not elapsed or elapsed[-1] - elapsed[0] < 2390 or any(b - a > 65 for a, b in zip(elapsed, elapsed[1:])):
            raise ValueError(f'{path} has incomplete {phase} coverage')
        if any(row['streams'] != 2 for row in samples):
            raise ValueError(f'{path} lost a subscription during {phase}')
        stage = result['phases'][phase] = {'samples': len(samples), 'durationSeconds': round(elapsed[-1] - elapsed[0], 2),
                                          'serviceRssRangeMiB': [min(r['service']['rssMiB'] for r in samples), max(r['service']['rssMiB'] for r in samples)]}
        for scope in ['embedded', 'standalone']:
            pages = [next(p for p in row['surfaces'] if p['scope'] == scope) for row in samples]
            if any(p['active'] != expected or p['markers'] != expected or p['nodes'] != 6 for p in pages):
                raise ValueError(f'{path} inconsistent route in {phase}/{scope}')
            # Ambient motion starts after the opening bird and bubble, even if the ledger is ready.
            stationary = [row['sample'] for row, page in zip(samples, pages) if not page['fieldAdvancing']]
            if stationary and not (phase == 'idle' and stationary == [0]):
                raise ValueError(f'{path} stationary clock in {phase}/{scope} at samples {stationary}')
            main = [max(p['rendererMemory'].values()) for p in pages]
            if scope == 'standalone':
                ids.update(max(p['rendererMemory'], key=p['rendererMemory'].get) for p in pages)
            tail = [v for v, t in zip(main, elapsed) if t >= elapsed[-1] - 300]
            stage[scope] = {'tailSamples': len(tail), 'tailP95MiB': p95(tail), 'tailRangeMiB': [min(tail), max(tail)],
                            'stationaryClockSamples': stationary,
                            'startMiB': main[0], 'endMiB': main[-1],
                            'peakMiB': max(main), 'groupPeakMiB': max(p['rendererRssMiB'] for p in pages),
                            'gpuPeakMiB': max(sum(p['gpuMemory'].values()) for p in pages),
                            'endCollectedHeapMiB': pages[-1]['jsHeapMiB'] if pages[-1]['collected'] else None,
                            'endDomNodes': pages[-1]['domNodes'], 'frameWindowP95MedianMs': sorted(p['frameP95Ms'] for p in pages)[len(pages)//2],
                            'frameWindowP95MaxMs': max(p['frameP95Ms'] for p in pages),
                            'groupCorePercent': round(100 * (pages[-1]['rendererCpuSeconds'] - pages[0]['rendererCpuSeconds']) / (elapsed[-1] - elapsed[0]), 1)}
    if len(ids) != 1:
        raise ValueError(f'{path} changed the dominant standalone renderer PID')
    result['standalonePid'] = next(iter(ids))
    result['budget'] = {'idleP95': result['phases']['idle']['standalone']['tailP95MiB'] <= 200,
                        'recoveryP95': result['phases']['recovery']['standalone']['tailP95MiB'] <= 200,
                        'sampledPeak': max(p['standalone']['peakMiB'] for p in result['phases'].values()) <= 300}
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('logs', nargs='+', type=Path)
    args = parser.parse_args()
    results = [summarize(path) for path in args.logs]
    print(json.dumps(results, ensure_ascii=False, indent=2))
    raise SystemExit(0 if all(all(r['budget'].values()) for r in results) else 1)
