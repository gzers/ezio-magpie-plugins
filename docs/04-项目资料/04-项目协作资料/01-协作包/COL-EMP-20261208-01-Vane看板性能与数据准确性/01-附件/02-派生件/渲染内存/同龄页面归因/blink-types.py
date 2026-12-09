"""Classify Oilpan object samples by named type. Capacity is measured separately."""
import gzip,json,re,sys
from pathlib import Path
from summarize import CHECKS, RUNS, read_lines
root=Path(sys.argv[1]);data={};prefix='blink_objects/blink_gc/main/'
for run in RUNS[4:]:
    folder=root/run;pid=next(x['renderer'] for x in read_lines(folder/'stages.jsonl') if x.get('identity')=='product');data[run]={}
    for label in CHECKS:
        classes={}
        for entry in json.loads(gzip.decompress((folder/(label+'.json.gz')).read_bytes())):
            if entry['pid']!=pid:continue
            for key,value in entry['dumps'].get('allocators',{}).items():
                if not key.startswith(prefix) or key.count('/')!=3:continue
                size=value.get('attrs',{}).get('size',{});
                if size.get('units')!='bytes':continue
                name=re.sub(r' \(0x[0-9a-fA-F]+\)$','',key[len(prefix):]);classes[name]=classes.get(name,0)+int(size['value'],16)
        assert classes,(run,label);data[run][label]=dict(sorted(classes.items(),key=lambda item:-item[1]))
print(json.dumps(data,indent=2))
