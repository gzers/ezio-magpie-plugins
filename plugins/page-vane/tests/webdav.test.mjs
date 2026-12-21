import { test, expect } from 'bun:test';
import { cp, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfiguration, hash } from '../configuration/data.mjs';
import { createToolController } from '../configuration/tools.mjs';
import { createWebDAV } from '../configuration/webdav.mjs';

const phrase = 'isolated test phrase';
const png = (await readFile(new URL('./fixtures/icon-colors/red.png', import.meta.url))).toString('base64');
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="6"/></svg>';
const portable = ({generation,...content}) => content;

async function fixture(run) {
  const folder = await mkdtemp(join(tmpdir(), 'vane-webdav-'));
  const key = join(folder, 'key.pem'), cert = join(folder, 'cert.pem');
  const command = Bun.spawnSync(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',key,'-out',cert], {stderr:'pipe'});
  if (!command.success) throw Error(command.stderr.toString());
  const ca = await readFile(cert);
  const resources = new Map();
  const controls = { puts: 0, probePuts: 0, omitETag: false, deny: false, directoryMissing: false, fileTime: null, conditionalFailure: '', readonly: false, breakUpload: false, writes: [] };
  const root = '/vane/';
  const file = root + 'vane-sync.v1';
  const etag = data => `"${hash(data)}"`;
  const tls = Bun.serve({ hostname:'localhost',port:0,tls:{key:Bun.file(key),cert:Bun.file(cert)}, idleTimeout:4, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (controls.deny || request.headers.get('Authorization') !== 'Basic Zml4dHVyZTphcHAtcGFzcw==') return new Response(null,{status:401});
    if (request.method === 'PROPFIND') return new Response(null,{status:path === root && !controls.directoryMissing ? 207 : 404});
    const incoming = request.method === 'PUT' ? Buffer.from(await request.arrayBuffer()) : null;
    const previous = resources.get(path);
    if (request.method === 'GET') return previous ? new Response(previous,{headers:{
      ...(controls.omitETag ? {} : {etag:etag(previous)}), ...(path===file && controls.fileTime ? {'Last-Modified':controls.fileTime} : {}),
    }}) : new Response(null,{status:404});
    if (controls.readonly) return new Response(null,{status:403});
    if (request.method === 'DELETE') { resources.delete(path); return new Response(null,{status:204}); }
    if (request.method !== 'PUT') return new Response(null,{status:405});
    const headers = request.headers;
    const create = headers.get('If-None-Match') === '*';
    const match = headers.get('If-Match');
    const stale = match && (!previous || match !== etag(previous));
    if (create && previous && controls.conditionalFailure !== 'create' || stale && controls.conditionalFailure !== 'stale') return new Response(null,{status:412});
    if (match && !stale && controls.conditionalFailure === 'write') return new Response(null,{status:405});
    if (path === file && controls.breakUpload) { controls.breakUpload = false; return new Response(null,{status:503}); }
    resources.set(path,incoming);
    if (path === file) { controls.puts++; controls.writes.push({create,match}); }
    else controls.probePuts++;
    return new Response(null,{status:previous?204:201});
  }});
  const peers=[];
  try {
    const fetcher = (url,init) => fetch(url,{...init,tls:{ca}});
    async function peer(name, interval=60_000) {
      const storage = createConfiguration(join(folder,name));
      const tool = createToolController({storage,directory:folder,gateway:'http://127.0.0.1:1'});
      const sync = await createWebDAV(storage,{fetcher,millisecondsPerMinute:interval}); peers.push(sync);
      return { storage, sync, call:(name,args)=>tool[name].execute(args,{}) };
    }
    await run({folder, cert, peer, controls, resources, file, config:{url:`https://localhost:${tls.port}${root}`,account:'fixture',password:'app-pass',phrase,minutes:0,mode:'both'}});
  } finally {
    for (const item of peers) item.stop();
    await tls.stop(true);
    await rm(folder,{recursive:true,force:true});
  }
}

async function open(peer, config) { await peer.sync.action('connect', config); }
async function confirm(peer, pending, direction) { return peer.sync.action('confirm',{token:pending.preview.token,direction}); }
async function upload(peer) { return confirm(peer,await peer.sync.action('now',{}),'push'); }
async function set(peer, scope, patch) { return peer.call('settings_update',{scope,patch}); }

test('two installed Vane profiles exchange all portable config, preserve conflicts, and undo locally', async()=>fixture(async({peer,config,controls,resources,file})=>{
  const a=await peer('A'), b=await peer('B');
  await a.call('icons_apply',{manifest:{format:'vane-icon-library',version:1,assets:[
    { id:'art',role:'provider',name:'Artwork',dataUrl:`data:image/png;base64,${png}` }, { id:'spare',role:'agent',name:'Unbound',dataUrl:`data:image/png;base64,${png}` },
  ]}});
  await a.call('binding_set',{role:'provider',node_id:'relay',patch:{iconId:'local:art',color:'#334455'}});
  await a.call('binding_set',{role:'agent',node_id:'codex',patch:{url:'https://example.invalid/img.png'}});
  await a.call('appearance_activate',{id:'builtin-battleworld',revision:1,scope:'embedded'});
  await a.call('appearance_save',{id:'fixture',patch:{effect:{name:'test.svg',svg,lightSvg:svg.replace('r="6"','r="4"')},settings:{motionScale:1.25}}});
  await a.call('appearance_save',{id:'fixture',base_revision:1,patch:{settings:{theme:'light'},bird:'spirit',nodes:'wing',backgroundTuning:{speed:.7,response:.8},poseBindings:{avengers:{success:'mutant',switchMode:'complete'},paper:{switchMode:'natural'},spirit:{success:'lotus',speed:1.2,frequency:'high',fullResult:true,busyActions:false,autonomy:true,idleActions:['plume','lotus']}},nodeMotion:{wing:{speed:1.15}}}});
  await a.call('appearance_activate',{id:'fixture',revision:2,scope:'standalone'});
  await set(a,'standalone',{window:'7d',backdrop:{enabled:false},nodeDisplay:{pins:{provider:['relay']}}});
  await open(a,config);
  const first=await a.sync.action('now',{});
  expect(first.preview.directions).toEqual(['push']); expect(controls.puts).toBe(0);
  await confirm(a,first,'push'); expect(controls.puts).toBe(1);
  const bytes=resources.get(file);
  expect(bytes.subarray(0,8).toString()).toBe('VANE-DAV');
  for (const data of [phrase,'app-pass','Artwork','config.json']) expect(bytes.includes(Buffer.from(data))).toBe(false);
  const saved=JSON.stringify(a.sync.status()); expect(saved).not.toContain(phrase); expect(saved).not.toContain('app-pass');
  expect((await stat(join(a.storage.folder,'sync/device.json'))).mode & 0o777).toBe(0o600);
  await open(b,config);
  const original=b.storage.read();
  const joinPlan=await b.sync.action('now',{});
  expect(joinPlan.preview).toMatchObject({directions:['pull'],localDefault:true});
  await expect(confirm(b,joinPlan,'push')).rejects.toThrow('确认前配置已变化');
  expect(b.storage.read()).toEqual(original);
  await confirm(b,joinPlan,'pull');
  expect(portable(b.storage.read())).toEqual(portable(a.storage.read()));
  for (const resource of a.storage.read().iconLibrary) expect(b.storage.blob(resource.digest)).toEqual(a.storage.blob(resource.digest));
  expect((await b.sync.action('now',{})).unchanged).toBe(true);
  expect(controls.puts).toBe(1);
  await set(a,'embedded',{window:'1'});
  await set(b,'embedded',{window:'6'});
  await upload(a);
  const conflict=await b.sync.action('now',{});
  expect(conflict.preview.conflict).toBe(true);
  await set(a,'standalone',{window:'all'});
  await upload(a);
  await expect(confirm(b,conflict,'push')).rejects.toThrow('确认前配置已变化');
  expect(b.storage.read().displays.embedded.general.window).toBe('6');
  const redo=await b.sync.action('preview',{});
  await confirm(b,redo,'pull');
  expect(portable(b.storage.read())).toEqual(portable(a.storage.read()));
  const reopened=await peer('B');
  expect(reopened.sync.status().undo).toBe(true);
  await reopened.sync.action('undo',{});
  expect(reopened.sync.status().enabled).toBe(false);
  expect(reopened.storage.read().displays.embedded.general.window).toBe('6');
  expect(a.storage.read().displays.embedded.general.window).toBe('1');
  expect(controls.puts).toBe(3);
}), 60_000);

test.skipIf(!process.env.PLAYWRIGHT_MODULE)('browser synchronizes between two isolated Vane services', async()=>fixture(async({folder,cert,config,controls})=>{
  const workers=[];
  try {
    controls.omitETag=true;
    const origins=[];
    for (const name of ['A','B']) {
      const socket=createServer().listen(0,'127.0.0.1');
      await new Promise((resolve,reject)=>socket.once('listening',resolve).once('error',reject));
      const {port}=socket.address();
      await new Promise(resolve=>socket.close(resolve));
      const origin=`http://127.0.0.1:${port}`;
      const copy=join(folder,name);
      const source=fileURLToPath(new URL('../',import.meta.url));
      await cp(source,copy,{recursive:true,filter:path=>path!==join(source,'tests')});
      const manifest=join(copy,'package.json');
      const contents=JSON.parse(await readFile(manifest,'utf8'));
      contents.magpie.page.service.port=port;
      await writeFile(manifest,JSON.stringify(contents));
      const worker=Bun.spawn([process.execPath,join(copy,'index.mjs')],{cwd:copy,env:{
        PATH:process.env.PATH,HOME:copy,XDG_CONFIG_HOME:copy,VANE_CONFIG_FILE:join(copy,'standalone.json'),
        NODE_EXTRA_CA_CERTS:cert,MAGPIE_ADDR:'127.0.0.1:1',
      },stdout:'ignore',stderr:'inherit'});
      workers.push(worker);
      for (let attempt=0;;attempt++) {
        try { if ((await fetch(origin)).ok) break; } catch { /* Poll only the isolated service. */ }
        if (attempt===100 || worker.exitCode!==null) throw Error('Vane fixture could not start');
        await Bun.sleep(50);
      }
      origins.push(origin);
    }
    const browser=Bun.spawn(['node',fileURLToPath(new URL('./webdav-browser.cjs',import.meta.url))],{env:{...process.env,
      VANE_SYNC_FIXTURE:JSON.stringify({origins,config:{...config,phrase:'p7'}}),
    },stdout:'inherit',stderr:'inherit'});
    workers.push(browser);
    expect(await browser.exited).toBe(0);
    expect(controls.puts).toBe(1);
  } finally {
    for (const worker of workers) if (worker.exitCode===null) worker.kill();
    await Promise.all(workers.map(worker=>worker.exited));
  }
}), 90_000);

test('concurrent first writers cannot replace each other, and cancellation writes nothing', async()=>fixture(async({peer,config,controls})=>{
  const a=await peer('A'), b=await peer('B');
  await set(a,'embedded',{window:'1'});
  await set(b,'embedded',{window:'6'});
  await Promise.all([open(a,config),open(b,config)]);
  const canceled=await a.sync.action('preview',{});
  await a.sync.action('cancel',{});
  await expect(confirm(a,canceled,'push')).rejects.toThrow('确认前配置已变化');
  expect(controls.puts).toBe(0);
  const [first,second]=await Promise.all([a.sync.action('now',{}),b.sync.action('now',{})]);
  const results=await Promise.allSettled([confirm(a,first,'push'),confirm(b,second,'push')]);
  expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
  expect(controls.puts).toBe(1);
  expect(a.storage.read().displays.embedded.general.window).toBe('1');
  expect(b.storage.read().displays.embedded.general.window).toBe('6');
}), 60_000);

test('read-only following, scheduling, transport failure and corrupt or missing snapshots preserve data', async()=>fixture(async({peer,config,controls,resources,file})=>{
  const a=await peer('A'), b=await peer('B',60);
  controls.readonly=true;
  await expect(open(b,{...config,mode:'follow'})).rejects.toThrow('没有 Vane 同步快照');
  await expect(open(a,config)).rejects.toThrow('拒绝');
  controls.readonly=false;
  await open(a,config);
  expect(await a.sync.action('now',{})).toEqual({empty:true});
  await set(a,'embedded',{window:'1'});
  const first=await a.sync.action('preview',{});
  controls.breakUpload=true;
  await expect(confirm(a,first,'push')).rejects.toThrow('HTTP 503');
  expect(resources.has(file)).toBe(false);
  await upload(a);
  controls.readonly=true;
  await expect(open(b,{...config,mode:'follow',phrase:'incorrect phrase'})).rejects.toThrow('解密');
  await open(b,{...config,mode:'follow',minutes:3});
  const firstPull=await b.sync.action('now',{});
  expect(firstPull.preview.directions).toEqual(['pull']);
  await confirm(b,firstPull,'pull');
  controls.readonly=false;
  await set(a,'embedded',{window:'7d'});
  await upload(a);
  controls.readonly=true;
  const deadline = Date.now() + 10_000;
  const settled = () => b.storage.read().displays.embedded.general.window === '7d' && !b.sync.status().running;
  while (!settled() && Date.now() < deadline) await Bun.sleep(20);
  expect(b.storage.read().displays.embedded.general.window).toBe('7d');
  expect(b.sync.status().running).toBe(false);
  expect(b.sync.status().next).not.toBeNull();
  expect(controls.puts).toBe(2);
  controls.deny = true;
  const errorDeadline = Date.now() + 5000;
  while (!b.sync.status().backgroundFailure && Date.now() < errorDeadline) await Bun.sleep(20);
  expect(b.sync.status().backgroundFailure?.at).toBeGreaterThan(0);
  expect(b.sync.status().backgroundFailure?.message).toBeTruthy();
  expect(b.storage.read().displays.embedded.general.window).toBe('7d');
  controls.deny = false;
  await b.sync.action('pause',{});
  expect(b.sync.status().next).toBeNull();
  const good=resources.get(file);
  await open(b,{...config,mode:'follow'});
  const baseline=b.storage.read();
  resources.set(file,Buffer.from('damaged or unrelated'));
  await expect(b.sync.action('now',{})).rejects.toThrow('有效');
  expect(b.storage.read()).toEqual(baseline);
  resources.delete(file);
  await expect(b.sync.action('restore',{})).rejects.toThrow('没有 Vane 同步快照');
  controls.directoryMissing=true;
  await expect(b.sync.action('restore',{})).rejects.toThrow('目录不存在');
  controls.directoryMissing=false;
  expect(b.storage.read()).toEqual(baseline);
  resources.set(file,good);
  expect((await b.sync.action('now',{})).unchanged).toBe(true);
}), 60_000);

test('ordinary read-write directories allow manual sync and retain the replaced snapshot', async()=>fixture(async({peer,config,controls,resources,file})=>{
  const a=await peer('A',20), b=await peer('B',20);
  const short={...config,phrase:'短 词',minutes:3};
  await expect(open(a,{...short,phrase:''})).rejects.toThrow('请输入同步口令');
  await expect(open(a,{...short,phrase:config.password})).rejects.toThrow('不同的同步口令');
  await expect(open(a,{...short,url:config.url+'missing/'})).rejects.toThrow('目录不存在');
  controls.deny=true;
  await expect(open(a,short)).rejects.toThrow('拒绝访问');
  controls.deny=false;
  const cases=[['create','重复创建'],['stale','过期版本'],['write','当前版本'],['etag','强 ETag']];
  for (const [reason,note] of cases) {
    controls.conditionalFailure=reason;
    controls.omitETag=reason==='etag';
    await open(a,short);
    expect(a.sync.status()).toMatchObject({enabled:true,canSchedule:false,minutes:0,next:null});
    expect(a.sync.status().capabilityNote).toContain(note);
    expect(resources.size).toBe(0);
  }
  await expect(a.sync.action('policy',{minutes:3,mode:'both'})).rejects.toThrow('仅支持手动');
  await set(a,'embedded',{window:'1'});
  const first=await a.sync.action('now',{});
  expect(first.preview).toMatchObject({manual:true,directions:['push'],remote:null});
  await set(a,'embedded',{window:'6'});
  await expect(confirm(a,first,'push')).rejects.toThrow('确认前配置已变化');
  expect(controls.puts).toBe(0);
  await confirm(a,await a.sync.action('now',{}),'push');
  const previous=resources.get(file);
  await open(a,{...short,password:'',phrase:''});
  await expect(open(b,{...short,phrase:'短词'})).rejects.toThrow('解密');
  await open(b,short);
  await confirm(b,await b.sync.action('restore',{}),'pull');
  expect(b.storage.read().displays.embedded.general.window).toBe('6');
  await set(b,'embedded',{window:'1'});
  const stale=await b.sync.action('now',{});
  expect(stale.preview).toMatchObject({manual:true,directions:['push'],localChanged:true,remoteChanged:false});
  await set(a,'embedded',{window:'7d'});
  const second=await a.sync.action('now',{});
  expect(controls.puts).toBe(1);
  await confirm(a,second,'push');
  expect(await readFile(join(a.storage.folder,'sync/replaced-remote.v1'))).toEqual(previous);
  await expect(confirm(b,stale,'push')).rejects.toThrow('确认前配置已变化');
  expect(controls.writes).toEqual([{create:false,match:null},{create:false,match:null}]);
  const beforeFollow=controls.probePuts;
  controls.readonly=true;
  await b.sync.action('policy',{minutes:3,mode:'follow'});
  expect(b.sync.status()).toMatchObject({mode:'follow',canSchedule:true,minutes:3});
  const deadline=Date.now()+5000;
  while (!b.sync.status().pending && Date.now()<deadline) await Bun.sleep(20);
  const pending=b.sync.status().pending;
  expect(pending).toMatchObject({directions:['pull'],conflict:true});
  await confirm(b,{preview:pending},'pull');
  expect(b.storage.read().displays.embedded.general.window).toBe('7d');
  expect(controls.probePuts).toBe(beforeFollow);
  expect(controls.puts).toBe(2);
}), 60_000);

test('first sync protects migrated settings, and common history takes priority over clocks', async()=>fixture(async({peer,config,controls})=>{
  controls.omitETag=true;
  controls.fileTime='Thu, 01 Jan 2099 00:00:00 GMT';
  const a=await peer('A'), b=await peer('B'), migrated=await peer('migrated');
  await set(a,'embedded',{window:'7d'});
  await open(a,config);
  await upload(a);
  await Bun.write(join(migrated.storage.folder,'config.json'), JSON.stringify({ ...a.storage.read(), generation:0 }));
  await set(a,'embedded',{window:'6'});
  await upload(a);
  await open(migrated,config);
  expect(migrated.storage.read().generation).toBe(0);
  const joining=await migrated.sync.action('now',{});
  expect(joining.preview).toMatchObject({first:true,localDefault:false,directions:['pull','push'],localChanged:null,remoteChanged:null});
  expect(joining.preview.remoteTime).toBe(Date.parse(controls.fileTime));
  expect(joining.preview.localTime).toBeGreaterThan(0);
  await open(b,config);
  await confirm(b,await b.sync.action('now',{}),'pull');
  await set(b,'embedded',{window:'1'});
  const local=await b.sync.action('now',{});
  expect(local.preview).toMatchObject({directions:['push'],localChanged:true,remoteChanged:false});
  await confirm(b,local,'push');
  controls.fileTime=null;
  const staleLocal=await a.sync.action('now',{});
  expect(staleLocal.preview).toMatchObject({directions:['pull'],localChanged:false,remoteChanged:true,remoteTime:null});
  await confirm(a,staleLocal,'pull');
  await a.call('settings_reset',{scope:'embedded'});
  const reset=await a.sync.action('now',{});
  expect(reset.preview).toMatchObject({directions:['push'],localDefault:false,localChanged:true,remoteChanged:false});
  expect(controls.puts).toBe(3);
}), 60_000);

test('0.4.0 device settings are rechecked before automatic writes', async()=>fixture(async({peer,config,controls,folder})=>{
  for (const [name,compatible] of [['manual',false],['conditional',true]]) {
    controls.omitETag=!compatible;
    const profile=await peer(name);
    profile.sync.stop();
    const path=join(folder,name,'vane/sync/device.json');
    const legacy={...config,enabled:true,minutes:15,last:{at:1,result:'push'}};
    await Bun.write(path,JSON.stringify(legacy),{createPath:true});
    const upgraded=await peer(name);
    const deadline=Date.now()+5000;
    while (upgraded.sync.status().running && Date.now()<deadline) await Bun.sleep(20);
    const state=upgraded.sync.status();
    expect(state).toMatchObject({enabled:true,canSchedule:compatible,minutes:compatible?15:0,last:legacy.last,phraseSaved:true,passwordSaved:true});
    expect(Boolean(state.next)).toBe(compatible);
    const saved=JSON.parse(await readFile(path,'utf8'));
    expect(saved.phrase).toBe(legacy.phrase);
    expect(saved.password).toBe(legacy.password);
    upgraded.sync.stop();
  }
  expect(controls.puts).toBe(0);
}), 60_000);

test('automatic receive waits for the first snapshot and never uploads in the background', async()=>fixture(async({peer,config,controls})=>{
  controls.omitETag=true;
  const a=await peer('sender'), b=await peer('receiver',100);
  await open(a,config);
  await open(b,{...config,mode:'receive',minutes:3});
  expect(b.sync.status()).toMatchObject({waiting:true,mode:'receive',minutes:3,autoBoth:false});
  expect(b.sync.status().next).not.toBeNull();
  await Bun.sleep(370);
  expect(b.sync.status().pending).toBeNull();
  expect(controls.puts).toBe(0);
  await set(a,'embedded',{window:'7d'});
  await upload(a);
  const deadline=Date.now()+8000;
  while ((b.storage.read().displays.embedded.general.window !== '7d' || b.sync.status().running) && Date.now()<deadline) await Bun.sleep(20);
  expect(b.storage.read().displays.embedded.general.window).toBe('7d');
  expect(b.sync.status()).toMatchObject({waiting:false,undo:true,pending:null});
  await set(b,'embedded',{window:'1'});
  await Bun.sleep(450);
  expect(b.storage.read().displays.embedded.general.window).toBe('1');
  expect(controls.puts).toBe(1);
  await b.sync.action('policy',{mode:'receive',minutes:0});
  expect(b.sync.status().next).toBeNull();
  const manual=await b.sync.action('now',{});
  expect(manual.preview.directions).toEqual(['push']);
  await b.sync.action('cancel',{});
  expect(controls.puts).toBe(1);
}),60_000);
