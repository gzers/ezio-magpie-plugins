import json
import math
import sys
from pathlib import Path


def read(folder, name):
    rows = [json.loads(line) for line in (folder / (name + '.jsonl')).read_text().splitlines()]
    assert rows[-1].get('completed'), name
    return rows


def rss(row, role):
    proc = max((item for item in row['memory'] if item['type'] == role), key=lambda item: item['mib'])
    return proc['mib']


def checkpoint(rows, second):
    row = min(rows, key=lambda item: abs(item['seconds'] - second))
    assert abs(row['seconds'] - second) < 5
    return [round(rss(row, role), 2) for role in ('renderer', 'GPU')]


def summarize(rows, frozen):
    opened = [row for row in rows if row.get('stage') == 'open']
    active = [row for row in opened if row['seconds'] > 10]
    recovery = [row for row in rows if row.get('stage') == 'recovery']
    steady = [row for row in recovery if row['seconds'] >= 600]
    assert recovery[-1]['seconds'] >= 900 and len(steady) >= 55
    for stage, expected in [(active, 12), (recovery[1:], 0)]:
        assert all(row['dom']['active'] == row['dom']['markers'] == expected and row['dom']['nodes'] == row['dom']['paths'] == 6 for row in stage)
        for key in ('node', 'orbit', 'wing') + (('marker',) if expected else ()):
            assert len({row['dom'].get(key) for row in stage}) > 2, key
    writes = recovery[-1]['dom']['writes'] - recovery[1]['dom']['writes']
    attempts = recovery[-1]['dom']['attempts'] - recovery[1]['dom']['attempts']
    assert attempts > 10000 and writes == (0 if frozen else attempts)
    pages = {max((item for item in row['memory'] if item['type']=='renderer'),key=lambda item:item['mib'])['pid'] for row in active+recovery}
    assert len(pages) == 1
    result = dict(pid=pages.pop(), openPeak=round(max(rss(row,'renderer') for row in opened),2), recoverySeconds=round(recovery[-1]['seconds'], 2), writes=writes, attempts=attempts)
    result['checkpoints'] = {str(second):checkpoint(recovery,second) for second in (60,300,900)}
    for role in ('renderer','GPU'):
        values = sorted(rss(row, role) for row in steady)
        result[role+'P95'] = round(values[math.ceil(.95*len(values))-1], 2)
        result[role+'Peak'] = round(max(rss(row,role) for row in opened+recovery),2)
    return result


def main(folder):
    summary = {}
    for group in ('control1','frozen1','frozen2','control2'):
        summary[group] = summarize(read(folder,group),group.startswith('frozen'))
    for group in ('trace-control-retry','trace-frozen'):
        windows = [row for row in read(folder,group) if 'paintWindow' in row]
        assert [row['checkpoint'] for row in windows] == [18,60,300,900]
        summary[group] = {str(row['checkpoint']):round(row['count']/row['elapsed'], 2) for row in windows}
    print(json.dumps(summary,indent=2))


if __name__ == '__main__':
    main(Path(sys.argv[1]))
