// Exercise the released host's native WebView2 against an independently bound port.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.argv[3]).href);
const source = fileURLToPath(new URL('..', import.meta.url));
const temp = await mkdtemp(path.join(tmpdir(), 'vane-sidebar-'));
const profile = path.join(temp, 'config', 'magpie');
const plugin = path.join(temp, 'magpie-vane');
await mkdir(profile, { recursive: true });
await cp(source, plugin, { recursive: true });
async function socket() {
  const server = createServer(conn => {
    conn.on('error', () => {});
    conn.once('data', () => conn.end('HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nother'));
  });
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  return server;
}
const holder = await socket(), debug = await socket(), gateway = await socket();
const port = holder.address().port, debugPort = debug.address().port, gatewayPort = gateway.address().port;
await Promise.all([debug, gateway].map(server => new Promise(done => server.close(done))));
const manifest = JSON.parse(await readFile(path.join(plugin, 'package.json'), 'utf8'));
manifest.magpie.page.service.port = port;
await writeFile(path.join(plugin, 'package.json'), JSON.stringify(manifest));
const boot = path.join(plugin, 'page', 'boot.js');
await writeFile(boot, (await readFile(boot, 'utf8')).replace('127.0.0.1:43691', `127.0.0.1:${port}`));
await writeFile(path.join(profile, 'plugins.json'), JSON.stringify({ plugins: [{ spec: plugin }] }));
const desktop = spawn(process.argv[2], ['gui', 'plugin-magpie-vane'], {
  env: { ...process.env, XDG_CONFIG_HOME: path.dirname(profile), MAGPIE_BUN: process.env.BUN_EXE,
    MAGPIE_NO_ACCOUNTS: '1', MAGPIE_ADDR: `127.0.0.1:${gatewayPort}`,
    WEBVIEW2_USER_DATA_FOLDER: path.join(temp, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}` }, stdio: 'ignore',
});
let browser;
try {
  for (let i = 0; i < 80 && !browser; i++) {
    if (desktop.exitCode !== null) throw Error('Magpie exited during startup');
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`, { timeout: 700 }); } catch {}
    if (!browser) await new Promise(done => setTimeout(done, 450));
  }
  assert(browser, 'Magpie WebView2 did not open');
  let page, sidebar;
  for (let i = 0; i < 60 && !page; i++) {
    for (const tab of browser.contexts().flatMap(context => context.pages())) {
      sidebar = tab.locator('button[data-plugin-page]').filter({ hasText: 'Vane' }).first();
      if (await sidebar.count()) { page = tab; break; }
    }
    if (!page) await new Promise(done => setTimeout(done, 450));
  }
  assert(page, 'Missing Vane sidebar entry');
  await sidebar.click();
  const frame = page.frameLocator('iframe.plugin-frame:visible').first();
  await frame.getByText(`Vane 服务端口 ${port} 仍被占用。请在端口释放后重试。`).waitFor({ timeout: 25000 });
  assert(!(await frame.locator('.startup-mark').isVisible()));
  await new Promise(done => holder.close(done));
  await frame.getByRole('link', { name: '重试' }).click();
  await frame.locator(`meta[name=vane-version][content="${manifest.version}"]`).waitFor({ state: 'attached' });
  await frame.locator('#vane-settings-button').waitFor({ timeout: 25000 });
  console.log('Windows WebView2: port conflict, original port release, in-place retry and sidebar board passed');
} finally {
  if (holder.listening) holder.close();
  await browser?.close().catch(() => {});
  desktop.kill();
}
