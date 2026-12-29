import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// A pid is negative evidence only. Never authorize reuse of an HTTP service.
export function priorOwner(directory, port) {
  try {
    for (const name of readdirSync(directory)) {
      const match = /^page-owner-(\d+)\.json$/.exec(name);
      if (!match) continue;
      const { pid, parent, id } = JSON.parse(readFileSync(join(directory, name), 'utf8'));
      if (!(Number.isSafeInteger(pid) && pid > 0 && Number.isSafeInteger(parent) && parent > 0 &&
          /^[0-9a-f-]{36}$/.test(id))) return 'ownerBusy';
      if (pid === process.pid && Number(match[1]) === port) continue;
      try { process.kill(pid, 0); }
      catch (error) { if (error.code !== 'ESRCH') return 'ownerBusy'; else continue; }
      return Number(match[1]) === port ? 'previous' : 'ownerBusy';
    }
  } catch (error) { if (error.code !== 'ENOENT') return 'ownerBusy'; }
}

// Both command-line and resident hosts can receive moved ports. Never store
// or log parent arguments. An unrecognized command cannot take scheduling rights.
export async function resident(parent = process.ppid) {
  if (!Number.isSafeInteger(parent) || parent <= 1) return false;
  try {
    const command = process.platform === 'win32' ? [join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), '-NoProfile', '-NonInteractive', '-Command',
      '[Console]::Write((Get-CimInstance Win32_Process -Filter "ProcessId=' + parent + '").CommandLine)'] :
      ['/bin/ps', '-ww', '-p', String(parent), '-o', 'command='];
    const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
    const timeout = setTimeout(() => child.kill(), 12000);
    try {
      const line = (await new Response(child.stdout).text()).trim();
      if (await child.exited !== 0 || !line) return false;
      const args = line.replace(/^"[^"]*"|^.*?[\\/]magpie[^\/\\\s]*?(?=\s|$)|^\S+/i, '').trim();
      return !args || /^(?:"?(?:gui|serve|web|tray|tui|app|desktop)"?(?:\s|$)|-psn_)/i.test(args);
    } finally { clearTimeout(timeout); }
  } catch { return false; }
}
