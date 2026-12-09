"""Serial mirror order, unique browser + service per run. Invoke from the code worktree."""
from pathlib import Path
import subprocess
import sys
lab, source, output = map(Path, sys.argv[1:])
orders = {'infra':['control','nodes','paths','optics','optics','paths','nodes','control'],
          'os':['control','optics','paths','nodes','nodes','paths','optics','control']}
for arm, order in orders.items():
    for i, mode in enumerate(order,1):
        dest=output/f'{arm}-{i}-{mode}'
        if (dest/'stages.jsonl').exists():
            import json
            last=json.loads((dest/'stages.jsonl').read_bytes().splitlines()[-1])
            if last.get('completed'):continue
            raise ValueError(f'Incomplete run at {dest}; inspect and set it aside before retry')
        print(dest.name,flush=True)
        subprocess.run(['node',str(lab/'measure.cjs'),arm,str(source),str(dest),mode],check=True)
