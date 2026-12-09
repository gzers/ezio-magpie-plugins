"""Verify budget windows from the archived per-process rows; no browser required."""
import gzip
import json
import tempfile
import sys
from pathlib import Path
from reduce import ARMS, process


def verify(folder):
    expected=json.loads((folder/'windows.json').read_bytes()); previous_end=0
    with tempfile.TemporaryDirectory() as td:
        root=Path(td)
        for arm in ARMS:
            dest=root/arm;dest.mkdir()
            (dest/'stages.jsonl').write_bytes((folder/(arm+'-stages.jsonl')).read_bytes())
            (dest/'rss.jsonl').write_bytes(gzip.decompress((folder/(arm+'-rss.jsonl.gz')).read_bytes()))
            if arm.endswith('infra'):
                for raw in (folder/arm).glob('*.json.gz'):
                    (dest/raw.name).write_bytes(raw.read_bytes())
            actual=process(root,arm,root/'output'); assert actual==expected[arm] and actual['begin']>previous_end
            previous_end=actual['end']
            if arm.endswith('infra'):
                name=arm+'-allocators.json.gz';assert gzip.decompress((root/'output'/name).read_bytes())==gzip.decompress((folder/name).read_bytes())
    print('Verified four serial runs, all budget windows, PID identities and allocator extractions.')

if __name__=='__main__':verify(Path(sys.argv[1]))
