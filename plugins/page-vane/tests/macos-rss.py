"""Read resident bytes for the requested PIDs from Darwin's rusage_info_v0."""
import ctypes
import json
import sys


class ProcessUsage(ctypes.Structure):
    _fields_ = [("uuid", ctypes.c_uint8 * 16)] + [
        (name, ctypes.c_uint64) for name in (
            "user", "system", "package_wakeups", "interrupt_wakeups", "pageins",
            "wired", "resident", "physical_footprint", "start_time", "exit_time",
        )
    ]


libproc = ctypes.CDLL("/usr/lib/libproc.dylib", use_errno=True)
libproc.proc_pid_rusage.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_void_p]
libproc.proc_pid_rusage.restype = ctypes.c_int
for line in sys.stdin:
    resident = {}
    for pid in json.loads(line):
        usage = ProcessUsage()
        if libproc.proc_pid_rusage(pid, 0, ctypes.byref(usage)) == 0:
            resident[pid] = usage.resident / (1024 * 1024)
    print(json.dumps(resident), flush=True)
