"""Passive macOS process observations. Only sample the three PIDs mapped by the running harness."""
import ctypes as C, os,time,sys,json
from pathlib import Path
lab=Path(sys.argv[1]);parent=int(sys.argv[2]);lib=C.CDLL('/usr/lib/libproc.dylib',use_errno=True)
class Usage(C.Structure):
 _fields_=[('uuid',C.c_ubyte*16)]+[(k,C.c_uint64) for k in ['user','system','wake','interrupt','pageins','wired','rss','footprint','start','exit']]
lib.proc_pid_rusage.argtypes=[C.c_int,C.c_int,C.c_void_p];lib.proc_pid_rusage.restype=C.c_int

def lastrow(p):
 with p.open('rb') as f:
  f.seek(0,2);size=f.tell();f.seek(max(0,size-16384));lines=f.read().splitlines(keepends=True)
 return next((json.loads(l) for l in reversed(lines) if l.endswith(b'\n') and l.startswith(b'{')),None)

with (lab/'long/native-footprint.jsonl').open('x') as out:
 while True:
  try:os.kill(parent,0)
  except ProcessLookupError:break
  now=time.time_ns()//1000000
  for p in (lab/'long').glob('*.rss.jsonl'):
   sample=lastrow(p)
   if not sample or abs(now-sample['time'])>2000:continue
   measured={};stage=lastrow(p.with_name(p.name.replace('.rss.jsonl','.jsonl')))
   if not stage or 'phase' not in stage:continue
   for key in ['renderer','gpu','servicePid']:
    v=Usage();pid=sample[key]
    if lib.proc_pid_rusage(pid,0,C.byref(v))==0:measured[key]={'pid':pid,'residentBytes':v.rss,'physicalFootprintBytes':v.footprint,'processStartAbsTime':v.start}
   if len(measured)==3:print(json.dumps({'time':now,'nearestEarlierRssSampleTime':sample['time'],'latestObservedPhase':stage['phase'],'phaseStart':stage['phaseStart'],'effect':stage['appearance'],'pids':measured}),file=out,flush=True)
  time.sleep(30)
