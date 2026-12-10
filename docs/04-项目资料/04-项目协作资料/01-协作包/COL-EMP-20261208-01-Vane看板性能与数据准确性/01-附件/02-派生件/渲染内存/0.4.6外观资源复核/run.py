from pathlib import Path
import json,sys,subprocess,datetime
root,lab,out=map(Path,sys.argv[1:]);src=lab/'product/plugins/page-vane';print(src,flush=True)
for i,arm in enumerate(['idle','settings','switch','switch','settings','idle'],1):
 stem=f'{i}-{arm}';print(datetime.datetime.now().isoformat(),'start',stem,flush=True)
 with (out/(stem+'.json')).open('x') as f,(out/(stem+'.err')).open('x') as e:subprocess.run(['node',out/'trial.cjs',src,out/(stem+'.rss.jsonl'),arm],cwd=root/'code',stdout=f,stderr=e,timeout=760,check=True)
 x=json.loads((out/(stem+'.json')).read_text());print(stem,[(p['name'],round(p['p95MiB'],2)) for p in x['phases']],flush=True)
