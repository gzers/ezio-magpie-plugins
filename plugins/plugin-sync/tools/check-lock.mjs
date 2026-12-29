// Offline probe. Run with Bun and an explicit Plugin Sync source directory.
import { strict as assert } from 'node:assert';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtemp, mkdir, writeFile, symlink, rm, readFile, stat } from 'node:fs/promises';
const [source, role, folder, report] = process.argv.slice(2);
if (!source) throw Error('Pass the Plugin Sync source directory');
const load = name => import(pathToFileURL(join(resolve(source), name)).href);
const { withHostLock } = await load('sync/host-lock.mjs');
if (role) {
  if (!['hold','once'].includes(role) || !folder || !report) throw Error('Invalid worker arguments');
  await writeFile(report + '.attempt', 'attempt');
  await withHostLock(join(folder, 'owner'), false, async () => {
    await writeFile(report, 'entered');
    if (role === 'hold') await Bun.sleep(15000);
  });
  process.exit(0);
}
const root = await mkdtemp(join(tmpdir(), 'magpie-lock-'));
const dir = join(root, '工作 目录'), alias = join(root, '别名'), other = join(root, '其他配置');
const children = [];
const exists = file => stat(file).then(() => true, err => { if(err.code==='ENOENT')return false;throw err; });
async function until(file) {
  for(let i=0;i<160;i++){ if(await exists(file))return; await Bun.sleep(25); }
  throw Error('Timed out waiting for '+file);
}
function spawn(mode, target, name) {
  const path = join(root, name);
  const child = Bun.spawn([process.execPath, import.meta.path,resolve(source),mode,target,path],{stdout:'ignore',stderr:'inherit'});
  children.push(child);return {child,path};
}
try {
  await mkdir(dir); await mkdir(other);
  await symlink(dir,alias,process.platform==='win32'?'junction':'dir');
  for(const [name,target] of [['same',dir],['alias',alias]]){
    const owner=spawn('hold',dir,name+'-one');await until(owner.path);
    const free=spawn('once',other,name+'-other');assert.equal(await free.child.exited,0);assert(await exists(free.path));
    const waiter=spawn('once',target,name+'-two');await until(waiter.path+'.attempt');await Bun.sleep(300);
    assert.equal(await exists(waiter.path),false);assert.equal(waiter.child.exitCode,null);
    owner.child.kill();await owner.child.exited;
    assert.equal(await waiter.child.exited,0);assert.equal(await readFile(waiter.path,'utf8'),'entered');
    console.log('PASS',name,'exclusion / independent profile / exit recovery');
  }
  const {magpieProfilePath,resolveDevicePath}=await load('paths.mjs');
  const target={platform:'windows',home:'D:/用户/李 四'};
  const win=s=>s.replaceAll('/',String.fromCharCode(92));
  const cases=[['~/A B',win('D:/用户/李 四/A B')],['%USERPROFILE%/插件',win('D:/用户/李 四/插件')],['//nas/share/配置',win('//nas/share/配置')],['c:/用户/李 四',win('C:/用户/李 四')],['C:temp',''],['C:/X/../Y',''],['C:/NUL.txt',''],['//nas',''],['C:/bad.',''],['C:/A:alt','']];
  for (const [value,want] of cases)assert.equal(resolveDevicePath(value,target),want,value);
  assert.equal(magpieProfilePath({...target,profileDirectory:'E:/配置',xdgConfigHome:'C:/其他'}),win('E:/配置'));
  assert.equal(magpieProfilePath({...target,xdgConfigHome:'E:/配置'}),win('E:/配置/magpie'));
  console.log('PASS 12 Windows path rules on',process.platform,'Bun',Bun.version);
} finally {
  for(const c of children)if(c.exitCode===null && c.signalCode==null)c.kill();
  await Promise.all(children.map(c=>c.exited));await rm(root,{force:true,recursive:true});
}
