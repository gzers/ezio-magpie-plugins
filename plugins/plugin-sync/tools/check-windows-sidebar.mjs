// Runs only on an isolated Windows CI runner. Drive the real Magpie WebView2
// via its loopback debugging socket, with an empty profile and an occupied port.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.argv[3]).href);
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const temp = await mkdtemp(path.join(tmpdir(), 'ps-sidebar-'));
const profile = path.join(temp, 'config', 'magpie');
await mkdir(profile, { recursive: true });
async function socket() {
  const server = createServer(conn => {
    conn.on('error', () => {});
    conn.resume();
    conn.end('HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nother', () => conn.destroy());
  });
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  return server;
}
const holder = await socket(), debug = await socket();
const port = holder.address().port, debugPort = debug.address().port;
await new Promise(done => debug.close(done));
await writeFile(path.join(profile, 'plugins.json'), JSON.stringify({ plugins: [
  { spec: path.resolve('plugins/plugin-sync'), options: { controlPort: port } },
] }));
// Record only the stage (no arguments, paths or command output) when a
// Windows runner cannot start the helper or resolve the real parent.
const diag = path.join(temp,'role.txt');
const listener = path.resolve('plugins/plugin-sync/runtime/local-service/listener.mjs');
const source = await readFile(listener,'utf8');
await writeFile(listener, "import {appendFileSync} from 'node:fs';const report=s=>appendFileSync("+JSON.stringify(diag)+",s+'\\n');\\n".replace('\\n','\\n').replace(/\\n$/, '\n') + source
  .replace('const child = Bun.spawn', "report('starting ' + process.pid); const child = Bun.spawn")
  .replace('const code = await child.exited;', "const code = await child.exited; report('exit '+code+' bytes '+line.length+' number '+Number.isInteger(Number(line)));")
  .replace("catch { throw Error('hostRole');", "catch (err) { report('failure '+err.name+' '+err.code); throw Error('hostRole');"));
const desktop = spawn(process.argv[2], ['gui', 'plugin-magpie-plugin-sync'], {
  env: { ...process.env, XDG_CONFIG_HOME: path.dirname(profile), MAGPIE_BUN: process.env.BUN_EXE,
    WEBVIEW2_USER_DATA_FOLDER: path.join(temp, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}` }, stdio: 'ignore',
});
let browser;
try {
  console.log('Magpie desktop launched', desktop.pid);
  for (let i = 0; i < 90 && !browser; i++) {
    await new Promise(done => setTimeout(done, 600));
    if (desktop.exitCode !== null) throw Error('Magpie exited during startup');
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`, { timeout: 700 }); } catch {}
  }
  if (!browser) throw Error('Magpie WebView2 did not open');
  console.log('Connected to Windows WebView2');
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    for (const tab of browser.contexts().flatMap(context => context.pages())) {
      if (await tab.locator('button[data-plugin-page]').filter({hasText:'Plugin Sync'}).count()) page = tab;
    }
    if (!page) await new Promise(done => setTimeout(done, 500));
  }
  if (!page) throw Error('Missing Plugin Sync sidebar entry');
  page.setDefaultTimeout(15000);
  console.log('Plugin sidebar entry found');
  await page.locator('button[data-plugin-page]').filter({hasText:'Plugin Sync'}).first().click();
  const frame = page.frameLocator('iframe.plugin-frame:visible').first();
  await frame.locator('#startupMark img').waitFor();
  await frame.locator('#startupMark img').evaluate(img => img.decode());
  try { await frame.getByText(/本机端口 .*已被占用/).waitFor({timeout: 25000}); }
  catch (error) {
    console.log('Role diagnostic', await readFile(diag,'utf8').catch(() => 'none'));
    console.log('Startup status', await frame.locator('#status').textContent({ timeout: 2000 }));
    console.log('Lease files', await readdir(path.join(profile, 'plugin-sync')).catch(() => []));
    console.log('Page signals', await readdir(path.resolve('plugins/plugin-sync/page/.runtime')).catch(() => []));
    throw error;
  }
  if (await frame.locator('#startupMark img').evaluate(el => getComputedStyle(el).animationName !== 'none')) throw Error('Loading logo still active');
  console.log('Occupied port error visible');
  await frame.getByRole('button', {name:'重新检查'}).press('Enter');
  await frame.getByText(/已重新检查/).waitFor();
  await page.waitForTimeout(11000);
  await new Promise(done => holder.close(done));
  await frame.locator('#rows .sync-card').first().waitFor({timeout: 35000});
  const widths = await frame.locator('.sync-list-buttons button').evaluateAll(buttons =>
    buttons.map(button => button.getBoundingClientRect().width));
  if (widths.length !== 2 || Math.abs(widths[0] - widths[1]) > 1 || widths[0] > 96)
    throw Error('Refresh and Add must be compact and equal-width');
  await frame.locator('#refreshItems').click();
  const notice = frame.locator('.ui-notification');
  await notice.filter({ hasText: '同步内容已刷新' }).waitFor();
  const centered = await notice.evaluate(async element => {
    await Promise.all(element.getAnimations().map(animation => animation.finished));
    const rect = element.getBoundingClientRect();
    return Math.abs(rect.top - 12) < 2 && Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2;
  });
  if (!centered) throw Error('Notification is not aligned to the current canvas');
  await notice.waitFor({ state: 'detached', timeout: 6500 });
  await frame.locator('#connection').click();
  // Settings reuses the dialog and hides the most recent action's content.
  const settingsWidth = () => frame.locator('#settingsHead').evaluate(el => el.getBoundingClientRect().width);
  const initialWidth = await settingsWidth();
  const [tabs, content] = await frame.locator('#panel').evaluate(panel =>
    ['[role=tablist]', '#settingsBody'].map(selector => panel.querySelector(selector).getBoundingClientRect().width));
  if (Math.abs(tabs - initialWidth) > 1 || Math.abs(content - Math.min(740, initialWidth)) > 1)
    throw Error('Settings tab or content width changed');
  await frame.locator('#content').evaluate(el => {
    const done = el.ownerDocument.createElement('button');
    done.id = 'done';
    el.append(done);
  });
  if (await settingsWidth() !== initialWidth) throw Error('Hidden sync result changed the settings width');
  await frame.locator('#tab-about').click();
  await frame.getByText(`当前版本 · ${version}`, { exact: true }).waitFor();
  await frame.locator('#settingsBack').click();
  // Simulate the local service returning the documented restart response once.
  await page.route('**/api/refresh', route => route.fulfill({ status: 403,
    headers: { 'Access-Control-Allow-Origin': '*' }, json: { code: 'page-expired' } }), { times: 1 });
  await frame.locator('#product').evaluate(el => el.setAttribute('data-old-document', ''));
  await frame.locator('#refreshItems').click();
  await frame.locator('#product:not([data-old-document]) .sync-card').first().waitFor();
  await frame.locator('#refreshItems').click();
  await notice.filter({ hasText: '同步内容已刷新' }).waitFor();
  console.log('Windows desktop: simulated service change and real page recovery passed');
  console.log('Windows desktop: occupied port recovery, compact toolbar, transient centered toast, Settings and About verified');
} finally {
  if (holder.listening) holder.close();
  if (browser) await browser.close().catch(() => {});
  desktop.kill();
  await writeFile(listener,source);
}
