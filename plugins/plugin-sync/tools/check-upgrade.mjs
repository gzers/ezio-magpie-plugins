// Run two released Magpie binaries with a private profile and no user accounts.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, readFile, writeFile, cp, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const [oldBinary, currentBinary, previous, playwright, executablePath] = process.argv.slice(2);
const { chromium } = await import(pathToFileURL(playwright).href);
const root = await mkdtemp(join(tmpdir(), 'ps-upgrade-'));
const profile = join(root, 'config', 'magpie');
await mkdir(profile, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
const available = async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
};
const port = await available(), key = randomUUID(), hosts = [];
const lease = join(profile,'plugin-sync','page-owner-' + port + '.json');
const data = join(profile,'plugin-sync','device.json');
async function host(binary, spec) {
  const web = await available(), gateway = await available();
  const env = { ...process.env, HOME: root, MAGPIE_NO_ACCOUNTS:'1', MAGPIE_WEB_KEY:key,
    XDG_CONFIG_HOME:join(root,'config'), XDG_CACHE_HOME:join(root,'cache'),
    XDG_DATA_HOME:join(root,'data'), XDG_STATE_HOME:join(root,'state'),
    MAGPIE_ADDR:'127.0.0.1:'+gateway, MAGPIE_BUN:process.env.BUN_EXE };
  if (!hosts.length) await writeFile(join(profile,'plugins.json'), JSON.stringify({plugins:[{spec:resolve(spec), options:{controlPort:port}}]}));
  const child = spawn(binary,['web','--gateway','--no-open','--addr','127.0.0.1:'+web],{cwd:root,env,stdio:'ignore'});
  hosts.push(child);
  return { child, web };
}
async function owner(pid) {
  for(let n=0;n<450;n++) {
    try { if(JSON.parse(await readFile(lease)).parent === pid) return; } catch {}
    await wait(100);
  }
  throw Error('Plugin service did not register its owner');
}
let browser;
try {
  const installed = join(root,'plugin-sync');
  await cp(previous,installed,{recursive:true,filter:src => !src.includes('.runtime')});
  const old = await host(oldBinary,installed);
  await owner(old.child.pid);
  const before = await readFile(data);
  // Replace package files at a stable path: changing plugins.json also
  // reloads the old host, which would destroy the intended overlap.
  await cp(resolve('plugins/plugin-sync'),installed,{recursive:true,filter:src => !src.includes('.runtime')});
  const next = await host(currentBinary,installed);
  browser = await chromium.launch({executablePath});
  const page = await browser.newPage();
  for(let i=0;i<90;i++) {
    try { await page.goto('http://127.0.0.1:'+next.web+'/?k='+key,{waitUntil:'domcontentloaded'});break; } catch { await wait(200); }
  }
  await page.locator('button[data-plugin-page]').filter({hasText:'Plugin Sync'}).first().click();
  const frame = page.frameLocator('iframe.plugin-frame:visible').first();
  try { await frame.getByText(/正在等待旧版/).waitFor(); }
  catch (error) {
    console.log('State',await frame.locator('#status').textContent({timeout:500}).catch(()=> 'no startup page'),
      'lease records',await readdir(join(profile,'plugin-sync')), 'signals',await readdir(join(installed,'page','.runtime')).catch(()=>[]));
    throw error;
  }
  await wait(11000);
  assert.equal(old.child.exitCode,null);
  console.log('Old owner retirement requested',Date.now());
  old.child.kill();
  await owner(next.child.pid);
  console.log('New business owner ready',Date.now());
  await frame.locator('#rows .sync-card').first().waitFor();
  console.log('Automatic page recovery',Date.now());
  const close = page.getByRole('button',{name:'关闭',exact:true}).last();
  if(await close.isVisible()) await close.click();
  await frame.locator('#connection').click();
  await frame.locator('#tab-about').click();
  await frame.getByText('当前版本 · 0.7.3',{exact:true}).waitFor();
  assert.ok(before.equals(await readFile(data)));
  console.log('PASS two Magpie versions, two plugin versions, unchanged device and About');
} finally {
  await browser?.close();
  for(const child of hosts) if(child.exitCode===null && !child.signalCode) child.kill();
}
