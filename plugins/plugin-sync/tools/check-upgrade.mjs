// Run two released Magpie binaries with a private profile and no user accounts.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, readFile, writeFile, cp, readdir, symlink } from 'node:fs/promises';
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
const blocker = join(root,'hold');
await mkdir(blocker);
await writeFile(join(blocker,'package.json'), JSON.stringify({name:'handoff-test',version:'1.0.0',type:'module',main:'index.mjs'}));
await writeFile(join(blocker,'index.mjs'), `
  import { existsSync, writeFileSync } from 'node:fs';
  import { join } from 'node:path';
  export default { id:'handoff-test', server() { return {tool: { hold:{
    description:'Hold this isolated host until the test releases it',
    args:{type:'object',properties:{}},
    async execute(){
      writeFileSync(join(import.meta.dir,'entered'),String(process.pid));
      for (let i=0; i<1200 && !existsSync(join(import.meta.dir,'finish')); i++) await Bun.sleep(100);
      return {done:true};
    }
  }}}; }};
`);
const data = join(profile,'plugin-sync','device.json');
async function host(binary, spec) {
  const web = await available(), gateway = await available();
  const config = join(root,hosts.length ? 'next' : 'config');
  const env = { ...process.env, HOME: root, MAGPIE_NO_ACCOUNTS:'1', MAGPIE_WEB_KEY:key,
    XDG_CONFIG_HOME:config, XDG_CACHE_HOME:join(root,'cache'),
    XDG_DATA_HOME:join(root,'data'), XDG_STATE_HOME:join(root,'state'),
    MAGPIE_ADDR:'127.0.0.1:'+gateway, MAGPIE_BUN:process.env.BUN_EXE };
  await writeFile(join(config,'magpie','plugins.json'), JSON.stringify({plugins:[{spec:resolve(spec), options:{controlPort:port}},{spec:blocker}]}));
  const child = spawn(binary,['web','--gateway','--no-open','--addr','127.0.0.1:'+web],{cwd:root,env,stdio:'ignore'});
  hosts.push(child);
  return { child, web, env };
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
  await wait(1200);
  const tools = spawnSync(oldBinary,['tools'],{env:old.env,cwd:root,encoding:'utf8',timeout:20000});
  const tool = tools.stdout.match(/[a-zA-Z0-9_-]+_hold\b/)?.[0];
  if (!tool) throw Error('Isolated hold tool not registered');
  const hold = spawn(oldBinary,['tool',tool],{env:old.env,cwd:root,stdio:'ignore'});
  hosts.push(hold);
  let entered;
  for (let i=0;i<150 && !entered;i++) {
    try { entered=Number(await readFile(join(blocker,'entered'))); } catch { await wait(100); }
  }
  assert.equal(entered,JSON.parse(await readFile(lease)).pid,'the held tool must be on the old plugin host');
  console.log('In-flight tool and old service share a Bun process');
  const before = await readFile(data);
  // Isolate host registration so the old installation cannot hot-reload
  // new code. Both processes use the exact same physical plugin data and port.
  const target = join(root,'next','magpie');
  await mkdir(target,{recursive:true});
  await symlink(join(profile,'plugin-sync'),join(target,'plugin-sync'),process.platform==='win32'?'junction':'dir');
  const candidate = join(root,'candidate');
  await cp(resolve('plugins/plugin-sync'),candidate,{recursive:true,filter:src => !src.includes('.runtime')});
  const next = await host(currentBinary,candidate);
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
      'lease records',await readdir(join(profile,'plugin-sync')), 'signals',await readdir(join(candidate,'page','.runtime')).catch(()=>[]));
    throw error;
  }
  await wait(11000);
  assert.equal(old.child.exitCode,null);
  assert.equal(JSON.parse(await readFile(lease)).pid,entered);
  assert.equal(hold.exitCode,null);
  await writeFile(join(blocker,'finish'),'ok');
  for(let n=0;n<100 && hold.exitCode===null;n++) await wait(100);
  assert.equal(hold.exitCode,0);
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
  await frame.getByText('当前版本 · 0.7.6',{exact:true}).waitFor();
  assert.ok(before.equals(await readFile(data)));
  console.log('PASS two Magpie versions, two plugin versions, unchanged device and About');
} finally {
  await browser?.close();
  for(const child of hosts) if(child.exitCode===null && !child.signalCode) child.kill();
}
