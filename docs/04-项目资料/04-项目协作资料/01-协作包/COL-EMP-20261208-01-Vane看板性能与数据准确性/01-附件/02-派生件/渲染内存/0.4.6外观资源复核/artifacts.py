from pathlib import Path
import hashlib,json,sys,tarfile,zipfile
root=Path(sys.argv[1]);h=lambda data:hashlib.sha256(data).hexdigest()
archives=sorted(root.glob('*.tgz'))+sorted(root.glob('*.zip'));assert len(archives)==2
sets=[]
for p in archives:
 if p.suffix=='.zip':
  with zipfile.ZipFile(p) as a: entries={i.filename:a.read(i) for i in a.infolist() if not i.is_dir()}
 else:
  with tarfile.open(p) as a:entries={m.name:a.extractfile(m).read() for m in a.getmembers() if m.isfile()}
 paths={str(Path(k).relative_to('vane' if p.suffix=='.zip' else 'package')):h(v) for k,v in entries.items()};assert len(paths)==len(entries) and all('..' not in Path(k).parts for k in paths);sets.append(paths)
assert sets[0]==sets[1] and len(paths)==133
print(json.dumps({'source':'720ab65af8094ee7a72c415f4c0a29860da5ed2e','files':len(paths),'payload':dict(sorted(paths.items())),'sha256':{p.name:h(p.read_bytes()) for p in archives}},indent=2))
