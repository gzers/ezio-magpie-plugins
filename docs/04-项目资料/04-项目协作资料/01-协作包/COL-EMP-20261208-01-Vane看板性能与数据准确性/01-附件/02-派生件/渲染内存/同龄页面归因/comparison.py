"""Report burst minus idle in matched pairs, plus pre-exposure adjusted deltas."""
import json,sys
from pathlib import Path
rs=json.loads(Path(sys.argv[1]).read_text());pairs=[('1-os-idle','2-os-burst'),('4-os-idle','3-os-burst'),('6-infra-idle','5-infra-burst'),('7-infra-idle','8-infra-burst')]
def pair(a,b,pre_a,pre_b):return dict(idle=a,burst=b,delta=round(b-a,3),shiftFromPre=round((b-pre_b)-(a-pre_a),3))
output={}
for idle,burst in pairs:
    a,b=rs[idle],rs[burst];cells={};output[idle+' vs '+burst]=cells
    for role in ['renderer','gpu']:
        for field in ['rss','footprint']:
            for win in ['busy','matched','lastMinute']:
                def n(run,stage):return run['windows'][stage][role][field]['95']
                cells[f'{role}-{field}-P95-{win}']=pair(n(a,win),n(b,win),n(a,'pre'),n(b,'pre'))
    if 'infra' not in a:continue
    for role in ['renderer','gpu']:
        for metric in a['infra']['before'][role]:
            for label in ['active','after60','after300']:
                def n(run,stage):return run['infra'][stage][role][metric]
                vals=[n(a,label),n(b,label),n(a,'before'),n(b,'before')];cells[f'{role}-{metric}-{label}']=pair(*vals) if all(v is not None for v in vals) else None
print(json.dumps(output,indent=2))
