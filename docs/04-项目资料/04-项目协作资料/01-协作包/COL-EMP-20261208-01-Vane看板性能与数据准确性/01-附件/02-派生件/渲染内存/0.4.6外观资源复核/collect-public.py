from datetime import datetime,timezone
from urllib.request import urlopen
import json,subprocess
repo='gzers/ezio-magpie-plugins'
with urlopen('https://registry.npmjs.org/magpie-vane',timeout=20) as f: registry=json.load(f)
releases=json.loads(subprocess.check_output(['/opt/homebrew/bin/gh','release','list','-R',repo,'--limit','100','--json','tagName,isDraft,publishedAt']));vane=[r for r in releases if not r['isDraft'] and r['tagName'].startswith('vane-v')];tags=subprocess.check_output(['git','-C','code','ls-remote','--tags','origin','refs/tags/vane-v0.4.6','refs/tags/vane-v0.4.5'],text=True).splitlines();print(json.dumps(dict(utc=datetime.now(timezone.utc).isoformat(),registryLatest=registry['dist-tags']['latest'],registry046='0.4.6' in registry['versions'],latestRelease=vane[0],release046=any(r['tagName']=='vane-v0.4.6' for r in vane),tags=tags),indent=2))
