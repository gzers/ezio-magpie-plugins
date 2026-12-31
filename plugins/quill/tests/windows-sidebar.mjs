// Runs only on an isolated Windows CI runner. Drive the real Magpie WebView2
// via its loopback debugging socket, with an empty profile and an occupied port.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(pathToFileURL(process.argv[3]).href);
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const temp = await mkdtemp(path.join(tmpdir(), 'kcs-sidebar-'));
const profile = path.join(temp, 'config', 'magpie');
await mkdir(profile, { recursive: true });
async function socket() {
  const server = createServer((conn) => {
    conn.on('error', () => {});
    conn.resume();
    conn.end('HTTP/1.1 200 OK\r\nContent-Length: 5\r\nConnection: close\r\n\r\nother', () => conn.destroy());
  });
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  return server;
}
const holder = await socket(),
  debug = await socket();
const port = holder.address().port,
  debugPort = debug.address().port;
await new Promise((done) => debug.close(done));
await writeFile(
  path.join(profile, 'plugins.json'),
  JSON.stringify({ plugins: [{ spec: path.resolve('plugins/quill'), options: { controlPort: port } }] }),
);
const desktop = spawn(process.argv[2], ['gui', 'plugin-magpie-quill'], {
  env: {
    ...process.env,
    XDG_CONFIG_HOME: path.dirname(profile),
    MAGPIE_BUN: process.env.BUN_EXE,
    WEBVIEW2_USER_DATA_FOLDER: path.join(temp, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort}`,
  },
  stdio: 'ignore',
});
let browser;
try {
  console.log('Magpie desktop launched', desktop.pid);
  for (let i = 0; i < 90 && !browser; i++) {
    await new Promise((done) => setTimeout(done, 600));
    if (desktop.exitCode !== null) throw Error('Magpie exited during startup');
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`, { timeout: 700 });
    } catch {}
  }
  if (!browser) throw Error('Magpie WebView2 did not open');
  console.log('Connected to Windows WebView2');
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    for (const tab of browser.contexts().flatMap((context) => context.pages())) {
      if (await tab.locator('button[data-plugin-page]').filter({ hasText: 'Quill' }).count()) page = tab;
    }
    if (!page) await new Promise((done) => setTimeout(done, 500));
  }
  if (!page) throw Error('Missing Quill sidebar entry');
  page.setDefaultTimeout(15000);
  console.log('Plugin sidebar entry found');
  await page.locator('button[data-plugin-page]').filter({ hasText: 'Quill' }).first().click();
  const frame = page.frameLocator('iframe.plugin-frame:visible').first();
  await frame.locator('#startupMark img').waitFor();
  await frame.locator('#startupMark img').evaluate((img) => img.decode());
  try {
    await frame.getByText(/本机端口 .*已被占用/).waitFor({ timeout: 25000 });
  } catch (error) {
    console.log('Startup status', await frame.locator('#status').textContent({ timeout: 2000 }));
    console.log('Lease files', await readdir(path.join(profile, 'kcs')).catch(() => []));
    console.log('Page signals', await readdir(path.resolve('plugins/quill/page/.runtime')).catch(() => []));
    throw error;
  }
  if (await frame.locator('#startupMark img').evaluate((el) => getComputedStyle(el).animationName !== 'none'))
    throw Error('Loading logo still active');
  console.log('Occupied port error visible');
  await frame.getByRole('button', { name: '重新检查' }).press('Enter');
  await frame.getByText(/已重新检查/).waitFor();
  await page.waitForTimeout(11000);
  await new Promise((done) => holder.close(done));
  await frame.locator('#open-settings').waitFor({ timeout: 35000 });
  await frame.locator('#open-settings').click();
  await frame.locator('#tab-gateway').click();
  if (await frame.locator('#gateway-enabled').isChecked()) throw Error('Unconfigured gateway started');
  await frame.locator('#tab-about').click();
  await frame.locator('#about-version').filter({ hasText: version }).waitFor();
  console.log('Windows desktop: recovery, gateway off and Quill version verified');
} finally {
  if (holder.listening) holder.close();
  if (browser) await browser.close().catch(() => {});
  desktop.kill();
}
