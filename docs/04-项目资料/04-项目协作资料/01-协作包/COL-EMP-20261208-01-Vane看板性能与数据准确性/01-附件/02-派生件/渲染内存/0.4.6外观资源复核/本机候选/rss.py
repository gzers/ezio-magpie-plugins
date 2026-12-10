"""Read only the dedicated Edge instance's direct renderer/GPU children, in bytes."""
import ctypes as c
import json
import os
import sys
import time

proc = c.CDLL('/usr/lib/libproc.dylib', use_errno=True)
class Usage(c.Structure):
    _fields_ = [('uuid', c.c_ubyte * 16)] + [(key, c.c_uint64) for key in
        ('user','system','wake','interrupt','pageins','wired','rss','footprint','start','exit')]

parent = int(sys.argv[1])
while os.getppid() != 1:
    pids = (c.c_int * 1024)()
    proc.proc_listchildpids(parent, c.byref(pids), c.sizeof(pids))
    processes = []
    for pid in [p for p in pids if p > 0]:
        buf = c.create_string_buffer(4096)
        if proc.proc_pidpath(pid,buf,len(buf)) <= 0: continue
        name = os.path.basename(os.fsdecode(buf.value))
        role = 'renderer' if 'Renderer)' in name else 'helper'
        u = Usage()
        if proc.proc_pid_rusage(pid,0,c.byref(u)) == 0:
            processes.append(dict(pid=pid,role=role,rss=u.rss,footprint=u.footprint))
    print(json.dumps(dict(ms=time.time_ns()//1000000,processes=processes)),flush=True)
    time.sleep(1)
