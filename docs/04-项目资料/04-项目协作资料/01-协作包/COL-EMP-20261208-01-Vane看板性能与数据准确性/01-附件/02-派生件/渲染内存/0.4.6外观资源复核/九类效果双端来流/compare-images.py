from pathlib import Path
import sys,json
from PIL import Image
import numpy as np
ref,actual=map(Path,sys.argv[1:]);left={i.name for i in ref.glob('*.png')};right={i.name for i in actual.glob('*.png')};assert left==right and len(left)==36
for name in sorted(left):
 a=np.asarray(Image.open(ref/name).convert('RGB')).astype(np.int16);b=np.asarray(Image.open(actual/name).convert('RGB')).astype(np.int16);assert a.shape==b.shape
 delta=np.absolute(a-b).max(axis=2);print(json.dumps(dict(file=name,width=a.shape[1],height=a.shape[0],different=int((delta>0).sum()),over3=int((delta>3).sum()),over16=int((delta>16).sum()),meanMaxChannelError=float(delta.mean()))))
