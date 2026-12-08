// macOS process energy counter, in nanojoules. Build with clang on the test Mac.
#include <inttypes.h>
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>

int main(int argc, char **argv) {
    for (int i = 1; i < argc; i++) {
        int pid = atoi(argv[i]);
        struct rusage_info_v6 usage = {0};
        if (pid <= 0 || proc_pid_rusage(pid, RUSAGE_INFO_V6, (rusage_info_t *)&usage) < 0) {
            fprintf(stderr, "No energy reading for PID %s\n", argv[i]);
            return 1;
        }
        printf("%d %" PRIu64 "\n", pid, usage.ri_energy_nj);
    }
    return 0;
}
