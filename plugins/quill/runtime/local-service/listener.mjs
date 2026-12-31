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
export async function resident() {
  for (const delay of [0, 400, 1500]) {
    if (delay) await Bun.sleep(delay);
    try { return await parentRole(); } catch { /* transient system query failure */ }
  }
  throw Error('hostRole');
}
async function parentRole() {
  const win = process.platform === 'win32';
  const pid = process.ppid;
  if (!win && pid <= 1) return null;
  try {
    // Bun for Windows can report a placeholder ppid. Ask CIM for the real
    // parent and classify its role in PowerShell, without exporting arguments.
    const script = '$ErrorActionPreference="Stop"; $p=(Get-CimInstance Win32_Process -Filter "ProcessId=' + process.pid +
      '").ParentProcessId; $line=(Get-CimInstance Win32_Process -Filter "ProcessId=$p").CommandLine; ' +
      '$tail=($line -replace \'^("[^"]*"|\\S+)\\s*\',\'\'); ' +
      'if (!$line) {exit 2}; if ($tail -and $tail -notmatch \'^"?(gui|serve|web|tray|tui|app|desktop)"?(\\s|$)\') {exit 3}; [Console]::Write($p)';
    const command = win ? [join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      '-NoProfile', '-NonInteractive', '-Command', script] :
      ['/bin/ps', '-ww', '-p', String(pid), '-o', 'command='];
    const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'ignore', stdin: 'ignore' });
    const timeout = setTimeout(() => { try { child.kill(); } catch {} }, 6000);
    try {
      const line = (await new Response(child.stdout).text()).trim();
      const code = await child.exited;
      if (code === 3) return null;
      if (code !== 0 || !line) throw Error('hostRole');
      if (win) {
        if (!Number.isSafeInteger(+line) || +line <= 1) throw Error('hostRole');
        return +line;
      }
      const args = line.replace(/^"[^"]*"|^.*?[\\/]magpie[^\/\\\s]*?(?=\s|$)|^\S+/i, '').trim();
      return !args || /^(?:(gui|serve|web|tray|tui|app|desktop)(\s|$)|-psn_)/i.test(args) ? pid : null;
    } finally { clearTimeout(timeout); }
  } catch { throw Error('hostRole'); }
}
