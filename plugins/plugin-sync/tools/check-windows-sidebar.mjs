// Runs only on an isolated Windows CI runner. Drive the real Magpie WebView2
// via its loopback debugging socket, with an empty profile and an occupied port.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.argv[3]).href);
const temp = await mkdtemp(path.join(tmpdir(), 'ps-sidebar-'));
const profile = path.join(temp, 'config', 'magpie');
await mkdir(profile, { recursive: true });
async function socket() {
  const server = createServer(conn => conn.end('HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nother'));
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  return server;
}
const holder = await socket(), debug = await socket();
const port = holder.address().port, debugPort = debug.address().port;
await new Promise(done => debug.close(done));
await writeFile(path.join(profile, 'plugins.json'), JSON.stringify({ plugins: [
  { spec: path.resolve('plugins/plugin-sync'), options: { controlPort: port } },
] }));
const desktop = spawn(process.argv[2], ['gui', 'plugin-magpie-plugin-sync'], {
  env: { ...process.env, XDG_CONFIG_HOME: path.dirname(profile), MAGPIE_BUN: process.env.BUN_EXE,
    WEBVIEW2_USER_DATA_FOLDER: path.join(temp, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}` }, stdio: 'ignore',
});
try {
  let browser;
  for (let i = 0; i < 90 && !browser; i++) {
    await new Promise(done => setTimeout(done, 600));
    if (desktop.exitCode !== null) throw Error('Magpie exited during startup');
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`, { timeout: 700 }); } catch {}
  }
  if (!browser) throw Error('Magpie WebView2 did not open');
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    for (const tab of browser.contexts().flatMap(context => context.pages())) {
      if (await tab.locator('button[data-plugin-page]').filter({hasText:'Plugin Sync'}).count()) page = tab;
    }
    if (!page) await new Promise(done => setTimeout(done, 500));
  }
  if (!page) throw Error('Missing Plugin Sync sidebar entry');
  await page.locator('button[data-plugin-page]').filter({hasText:'Plugin Sync'}).first().click();
  const frame = page.frameLocator('iframe.plugin-frame:visible').first();
  await frame.getByText(/未确认就绪/).waitFor({timeout: 25000});
  await new Promise(done => holder.close(done));
  await frame.getByRole('button', {name:'重试'}).click();
  await frame.locator('#rows .sync-card').first().waitFor({timeout: 35000});
  await frame.locator('#connection').click();
  await frame.locator('#tab-about').click();
  await frame.getByText(/当前版本 · 0\.1\.1/).waitFor();
  console.log('Windows desktop: unrelated HTTP 200 rejected, original port recovered with one click, About verified');
} finally {
  if (holder.listening) holder.close();
  desktop.kill();
}
