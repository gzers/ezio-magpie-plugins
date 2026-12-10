"""Recalculate the three recorded release decisions from the archived 1 Hz samples."""
import gzip
import json
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile


def replay(folder, name, temporary):
    for suffix in ('.jsonl', '.rss.jsonl'):
        plain = temporary / (name + suffix)
        with gzip.open(folder / (plain.name + '.gz'), 'rb') as source, plain.open('wb') as dest:
            shutil.copyfileobj(source, dest)
    verify = runpy.run_path(str(folder / 'verify-scenes.py'))['verify']
    with (temporary / (name + '.jsonl')).open() as scenes:
        verify(scenes, name)
    result = subprocess.run(
        [sys.executable, folder / 'soak-report.py', '--natural', temporary / (name + '.jsonl')],
        check=False, capture_output=True, text=True,
    )
    if result.returncode not in (0, 1) or result.stderr:
        raise ValueError(f'{name}: {result.stderr or result.returncode}')
    calculated, = json.loads(result.stdout)
    saved, = json.loads((folder / (name + '.score.json')).read_text())
    if calculated != saved or calculated['archived'] != 253 or calculated['appearance'] != name:
        raise ValueError(f'{name}: release evidence mismatch')
    return calculated['budget']


def main():
    folder = Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory() as work:
        gates = {name: replay(folder, name, Path(work))
                 for name in ('default', 'builtin-stars', 'fixture-filter')}
    if gates != json.loads((folder / 'gates.json').read_text()):
        raise ValueError('Release decisions differ from the recorded decisions')
    print(json.dumps(gates, indent=2))


if __name__ == '__main__':
    main()
