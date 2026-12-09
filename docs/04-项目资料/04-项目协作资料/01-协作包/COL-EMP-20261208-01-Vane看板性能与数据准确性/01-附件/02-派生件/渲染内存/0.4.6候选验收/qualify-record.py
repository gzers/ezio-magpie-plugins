"""Collect real status for each distinct functional check and its independent reruns."""
import json,sys
from pathlib import Path
lab=Path(sys.argv[1]); R=lab/'regressions'
read=lambda name:[json.loads(line) for line in (lab/name).read_text().splitlines()]
runs=read('regression-status.jsonl');retries=read('retry.jsonl');replacement={'board':'board-observed-repeat','native-chromium':'regrouped-chromium','native-webkit':'regrouped-webkit','install-tgz':'install-tgz-with-npm','upgrade-tgz-chromium':'upgrade-tgz-with-npm-chromium','upgrade-tgz-webkit':'upgrade-tgz-with-npm-webkit'};checks=[]
for row in runs:
 original=row['name'];name=replacement.get(original,original); status=next(r['exit'] for r in retries if r['name']==name) if name!=original else row['exit'];assert status==0,(name,status);checks.append({'check':original,'initialExit':row['exit'],'verifiedRun':name,'verifiedExit':status})
native={}
for engine in ['chromium','webkit']:
 d=json.loads((R/f'regrouped-{engine}/{engine}.json').read_text());assert len(d['checks'])==12 and all(c['passed'] for c in d['checks']);native[engine]={key:d[key] for key in ['browser','hostVersion','packageVersion','sourceSha256','checks']};native[engine]['requests']=[{'id':o['route']['id'],'scenario':o['scenario'],'phase':o['phase'],'from':o['observedFrom'],'through':o['observedTo'],'active':o['active']['count']} for o in d['observations']]
visual=read('visual-comparison.jsonl');assert len(visual)==36;assert len({r['file'] for r in visual})==36
pixels=read('regressions/render-pixels.log');assert len(pixels)==8 and all(r['matchingRgba'] and r['canvases']==9 for r in pixels)
print(json.dumps({'source':'a303d2c60f359a9872af0bc5f5a46feb8874e8f7','tests':'20eb1a4','checks':checks,'native':native,'exactScreenshots':sum(r['different']==0 for r in visual),'distinctScreenshots':len(visual),'maxPixelsAbove16':max(r['over16'] for r in visual),'maxMeanMaxChannelError':max(r['meanMaxChannelError'] for r in visual),'fixedPose':pixels},ensure_ascii=False,indent=2))
