from pathlib import Path
import json,sys
from PIL import Image,ImageChops
root=Path(sys.argv[1]);files=sorted(root.glob('*-before.png'));assert len(files)==8
for f in files:
 def stats(a,b):
  with Image.open(a) as x,Image.open(b) as y:
   assert x.size==y.size; d=ImageChops.difference(x.convert('RGB'),y.convert('RGB')); delta=ImageChops.lighter(ImageChops.lighter(d.getchannel(0),d.getchannel(1)),d.getchannel(2));h=delta.histogram();return {'pixels':delta.width*delta.height,'differing':sum(h[1:]),'above3':sum(h[4:]),'above16':sum(h[17:]),'max':max(i for i,n in enumerate(h) if n),'bbox':delta.getbbox()}
 name=f.name[:-len('-before.png')];print(json.dumps({'scene':name,**{variant:stats(f,root/(name+'-'+variant+'.png')) for variant in ['merged','isolate','buffer','nested','restored']}}))
