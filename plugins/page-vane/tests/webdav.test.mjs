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
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGOIOrD2PwgzwBgAYDILGbSTeagAAAAASUVORK5CYII=';
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="6"/></svg>';
const portable = ({generation,...content}) => content;

async function fixture(run) {
  const folder = await mkdtemp(join(tmpdir(), 'vane-webdav-'));
  const key = join(folder, 'key.pem'), cert = join(folder, 'cert.pem');
  const command = Bun.spawnSync(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',key,'-out',cert], {stderr:'pipe'});
  if (!command.success) throw Error(command.stderr.toString());
  const ca = await readFile(cert);
  const resources = new Map();
  const controls = { puts: 0, omitETag: false, deny: false, ignoreConditions: false, readonly: false, breakUpload: false };
  const root = '/vane/';
  const file = root + 'vane-sync.v1';
  const etag = data => `"${hash(data)}"`;
  const tls = Bun.serve({ hostname:'localhost',port:0,tls:{key:Bun.file(key),cert:Bun.file(cert)}, idleTimeout:4, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (controls.deny || request.headers.get('Authorization') !== 'Basic Zml4dHVyZTphcHAtcGFzcw==') return new Response(null,{status:401});
    if (request.method === 'PROPFIND') return new Response(null,{status:path === root ? 207 : 404});
    const incoming = request.method === 'PUT' ? Buffer.from(await request.arrayBuffer()) : null;
    const previous = resources.get(path);
    if (request.method === 'GET') return previous ? new Response(previous,{headers:controls.omitETag?{}:{etag:etag(previous)}}) : new Response(null,{status:404});
    if (controls.readonly) return new Response(null,{status:403});
    if (request.method === 'DELETE') { resources.delete(path); return new Response(null,{status:204}); }
    if (request.method !== 'PUT') return new Response(null,{status:405});
    const headers = request.headers;
    if (!controls.ignoreConditions && (headers.get('If-None-Match') === '*' && previous || headers.has('If-Match') && (!previous || headers.get('If-Match') !== etag(previous)))) return new Response(null,{status:412});
    if (path === file && controls.breakUpload) { controls.breakUpload = false; return new Response(null,{status:503}); }
    resources.set(path,incoming);
    if (path === file) controls.puts++;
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
async function set(peer, scope, patch) { return peer.call('settings_update',{scope,patch}); }

test('two installed Vane profiles exchange all portable config, preserve conflicts, and undo locally', async()=>fixture(async({peer,config,controls,resources,file})=>{
  const a=await peer('A'), b=await peer('B');
  await a.call('icons_apply',{manifest:{format:'vane-icon-library',version:1,assets:[
    { id:'art',role:'provider',name:'Artwork',dataUrl:`data:image/png;base64,${png}` }, { id:'spare',role:'agent',name:'Unbound',dataUrl:`data:image/png;base64,${png}` },
  ]}});
  await a.call('binding_set',{role:'provider',node_id:'relay',patch:{iconId:'local:art',color:'#334455'}});
  await a.call('binding_set',{role:'agent',node_id:'codex',patch:{url:'https://example.invalid/img.png'}});
  await a.call('appearance_save',{id:'fixture',patch:{effect:{name:'test.svg',svg,lightSvg:svg.replace('r="6"','r="4"')},settings:{motionScale:1.25}}});
  await a.call('appearance_save',{id:'fixture',base_revision:1,patch:{settings:{theme:'light'}}});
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
  expect(joinPlan.preview.directions).toEqual(['push','pull']);
  expect(b.storage.read()).toEqual(original);
  await confirm(b,joinPlan,'pull');
  expect(portable(b.storage.read())).toEqual(portable(a.storage.read()));
  for (const resource of a.storage.read().iconLibrary) expect(b.storage.blob(resource.digest)).toEqual(a.storage.blob(resource.digest));
  expect((await b.sync.action('now',{})).unchanged).toBe(true);
  expect(controls.puts).toBe(1);
  await set(a,'embedded',{window:'1'});
  await set(b,'embedded',{window:'6'});
  await a.sync.action('now',{});
  const conflict=await b.sync.action('now',{});
  expect(conflict.preview.conflict).toBe(true);
  await set(a,'standalone',{window:'all'});
  await a.sync.action('now',{});
  await expect(confirm(b,conflict,'push')).rejects.toThrow('重新预览');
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
      VANE_SYNC_FIXTURE:JSON.stringify({origins,config}),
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
  await expect(confirm(a,canceled,'push')).rejects.toThrow('重新预览');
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
  await expect(open(b,{...config,mode:'follow'})).rejects.toThrow('暂无');
  await expect(open(a,config)).rejects.toThrow('拒绝');
  controls.readonly=false;
  controls.ignoreConditions=true;
  await expect(open(a,config)).rejects.toThrow('条件写入');
  controls.ignoreConditions=false;
  controls.omitETag=true;
  await expect(open(a,config)).rejects.toThrow('条件写入');
  controls.omitETag=false;
  await open(a,config);
  const first=await a.sync.action('preview',{});
  controls.breakUpload=true;
  await expect(confirm(a,first,'push')).rejects.toThrow('HTTP 503');
  expect(resources.has(file)).toBe(false);
  await set(a,'embedded',{window:'1'});
  await confirm(a,await a.sync.action('now',{}),'push');
  controls.readonly=true;
  await expect(open(b,{...config,mode:'follow',phrase:'incorrect phrase'})).rejects.toThrow('解密');
  await open(b,{...config,mode:'follow',minutes:3});
  const firstPull=await b.sync.action('now',{});
  expect(firstPull.preview.directions).toEqual(['pull']);
  await confirm(b,firstPull,'pull');
  controls.readonly=false;
  await set(a,'embedded',{window:'7d'});
  await a.sync.action('now',{});
  controls.readonly=true;
  const deadline = Date.now() + 10_000;
  const settled = () => b.storage.read().displays.embedded.general.window === '7d' && !b.sync.status().running;
  while (!settled() && Date.now() < deadline) await Bun.sleep(20);
  expect(b.storage.read().displays.embedded.general.window).toBe('7d');
  expect(b.sync.status().running).toBe(false);
  expect(b.sync.status().next).not.toBeNull();
  expect(controls.puts).toBe(2);
  await b.sync.action('pause',{});
  expect(b.sync.status().next).toBeNull();
  const good=resources.get(file);
  await open(b,{...config,mode:'follow'});
  const baseline=b.storage.read();
  resources.set(file,Buffer.from('damaged or unrelated'));
  await expect(b.sync.action('now',{})).rejects.toThrow('有效');
  expect(b.storage.read()).toEqual(baseline);
  resources.delete(file);
  await expect(b.sync.action('now',{})).rejects.toThrow('暂无');
  expect(b.storage.read()).toEqual(baseline);
  resources.set(file,good);
  expect((await b.sync.action('now',{})).unchanged).toBe(true);
}), 60_000);
