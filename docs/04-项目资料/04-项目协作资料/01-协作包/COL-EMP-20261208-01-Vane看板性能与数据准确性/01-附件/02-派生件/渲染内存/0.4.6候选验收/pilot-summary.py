"""Summarize the complete short runs. Do not use short windows as natural recovery scores."""
import gzip,json,math,sys
from pathlib import Path
root=Path(sys.argv[1]); output=[]
for listing in ['pilot.jsonl','pilot-extra.jsonl']:
 for line in (root/listing).read_text().splitlines():
  item=json.loads(line); source=root/item['name']; data=source.read_bytes() if source.exists() else gzip.decompress(Path(str(source)+'.gz').read_bytes()); rows=[json.loads(row) for row in data.splitlines()]; times=[r['time'] for r in rows]; assert len(rows)>=36 and max(b-a for a,b in zip(times,times[1:]))<5000
  for role in ['renderer','gpu','servicePid']:
   assert len({r[role] for r in rows})==1
  def peak(role):return round(max(r['memory'][str(r[role])] for r in rows),2)
  output.append(dict(source=item['source'],case=item['caseId'],samples=len(rows),seconds=round((times[-1]-times[0])/1000,2),rendererPeak=peak('renderer'),gpuPeak=peak('gpu'),servicePeak=peak('servicePid'),coordinateError=item['maxDisplacementError']))
assert len(output)==15;print(json.dumps(output,indent=2))
