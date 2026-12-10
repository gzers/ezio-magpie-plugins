// Offline fixtures. Snapshot entries use a stable resource ID and relative filenames.
// Device IDs identify installations, including multiple installations on the same OS.
const deviceFixtures={
  'dev-f4871b':{name:'工作 Mac',platform:'mac',home:'/Users/ezio'},
  'dev-c915a3':{name:'Windows 笔记本',platform:'windows',home:'D:\\Users\\林 晨'},
  'dev-a62c4f':{name:'家用 Mac',platform:'mac',home:'/Users/home',profileDirectory:'/Volumes/工作盘/Magpie Profile'}
};
let devices;
function registeredDevices(){
  return Object.keys(devices).filter(id=>devices[id].registered && profiles[id].endpoint===profile().endpoint);
}
const strategies = {both:'双向同步', pull:'仅拉取', push:'仅推送'};
const modes = {manual:'手动', receive:'自动接收', both:'自动双向'};
const initialEndpoint = 'https://dav.example.invalid/magpie/';
const pluginPresets = new Map();
const resourceIds = new Set();
for (const plugin of registeredPlugins) {
  if (!plugin.package || pluginPresets.has(plugin.package) || !plugin.resources.length) throw Error('插件预设注册无效');
  if (new URL(plugin.projectUrl).protocol !== 'https:') throw Error('插件项目链接须为 HTTPS 地址');
  const date = plugin.supportedSince;
  const parsed = Date.parse(date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date) {
    throw Error(`插件 ${plugin.package} 的首次支持日期无效`);
  }
  for (const resource of plugin.resources) {
    if (!resource.id || resourceIds.has(resource.id)) throw Error('同步项 ID 缺失或重复');
    resourceIds.add(resource.id);
  }
  pluginPresets.set(plugin.package, plugin);
}
// Example paths and file contents belong to the mock devices.
// These paths describe the reference Mac and a simulated Windows user profile.
const resourceFixtures = {
  'vane':{files:[['config.json','绑定 6 项','绑定 7 项','绑定 8 项'],['blobs/sha256/' + 'ab'.repeat(32),undefined,undefined,'已引用的图标资源']]},
  'ai-studio':serviceFixture('http://12.24.11.111:22106/v1', 'Neon、Hydrogen、Argon', '跟随全局代理'),
  'gemini-web':serviceFixture('http://12.24.11.111:22107/v1', 'Hydrogen、Neon', '直连')
};
// One logical connection per provider. No account sessions or real credentials enter the mock.
function serviceFixture(address, models, proxy) {
  return {files:[['服务地址',address,address,address], ['API Key','已加密','已加密','已加密'],
    ['连接卡','已启用','已启用','已启用'], ['卡片别名','Unraid','Unraid','Unraid'],
    ['连接代理','跟随全局代理',proxy,proxy], ['模型勾选','Hydrogen',models,'Hydrogen']]};
}
function bindingForFile(item, file) {
  return item.bindings?.find(binding=>file.startsWith(binding.id+'/'));
}
function sourceForFile(item, path) {
  if (item.bindings) return bindingForFile(item, path);
  return item.sources?.find(source => source.fields?.includes(path) || source.file === path ||
    (source.kind === 'directory' && path.startsWith(source.file + '/')));
}
function hasSyncTarget(item, file) {
  if (item.bindings) return file ? Boolean(bindingForFile(item,file)?.locations[device]) : item.bindings.some(binding=>binding.locations[device]);
  const sources=item.sources || [];
  const locations=locationsFor(item);
  if(!file)return locations.some(entry=>entry.path);
  const index=sources.indexOf(sourceForFile(item,file));
  return Boolean(locations[index]?.path) && sources.every((source,i)=>!source.shared || locations[i].path);
}
let installedSpecs, device, items, stores, profiles, phrases, timer;
const profile = () => profiles[device];
const remote = () => stores.get(profile().endpoint);
const local = item => item.copies[device];
const rulesKey = 'plugin-sync.preview-rules.v1.';
function readRules(id) {
  try { const oldKey={'dev-f4871b':'mac','dev-c915a3':'windows'}[id];return JSON.parse(localStorage.getItem(rulesKey+id) ?? (oldKey && localStorage.getItem(rulesKey+oldKey)) ?? '{}') || {}; }
  catch { return {}; }
}
function itemRule(item) {
  const saved = profile().rules[item.id];
  return {selected:saved?.selected ?? local(item).selected, strategy:saved?.strategy || 'both', files:{...saved?.files}};
}
const chosen = () => items.filter(item => itemRule(item).selected);
function createItem(id,name,detail,paths,files,selected=true,source='auto') {
  const copies={};
  for (const key of Object.keys(devices)) {
    copies[key]={
      detectedPath:paths[key] || '', manualPath:'',
      get path(){ return this.manualPath || this.detectedPath; },
      selected,
      values:Object.fromEntries(files.map(([path,base,value])=>[path, value ?? base])), bases:{}
    };
  }
  return {id,name,detail,copies,source};
}
function resetModel() {
  clearTimeout(timer); device='dev-f4871b';
  devices=Object.fromEntries(Object.entries(deviceFixtures).map(([id,fixture])=>[id,{...fixture,registered:id!=='dev-a62c4f',savedName:id==='dev-a62c4f'?'':fixture.name}]));
  phrases=new Map([[initialEndpoint,'demo-snapshot']]);
  const initialRemote={}; stores=new Map([[initialEndpoint,initialRemote]]); profiles={};
  for (const id of Object.keys(devices)) profiles[id]={pathOverrides:{},endpoint:initialEndpoint, account:'demo', password:'demo-app',phrase:'demo-snapshot', connected:devices[id].registered, mockServer:'strong', strong:true, rules:readRules(id), mode:'manual',interval:15,last:'尚未同步',next:0,undo:null};
  for(const id of resourceIds)initialRemote[id]=Object.fromEntries((resourceFixtures[id]?.files || []).map(([key,,,value])=>[key,value]));
  const templates=createItem('custom-'+encodeURIComponent('提示词模板'),'提示词模板','同步日常使用的提示词和代码评审模板。',{},[
    ['prompts/default.md',undefined,'通用提示词'], ['reviews/review.md',undefined,'请检查这份改动并列出待确认的问题。']
  ],false,'manual');
  templates.bindings=[
    {id:'prompts',scope:'日常提示词',locations:{'dev-f4871b':resolveDevicePath('~/Documents/Prompts',devices['dev-f4871b']),'dev-c915a3':'D:\\Notes\\Prompts'}},
    {id:'reviews',scope:'代码评审模板',locations:{'dev-f4871b':resolveDevicePath('~/Documents/Reviews',devices['dev-f4871b']),'dev-c915a3':'D:\\Notes\\Reviews'}}
  ];
  items=[templates];
  installedSpecs=new Set(['magpie-vane','magpie-gemini-web','magpie-plugin-sync']);
  discoverPlugins(true);
}
function discoverPlugins(initial=false){
  for(const spec of installedSpecs){
    const plugin=pluginPresets.get(spec);
    if(plugin){
      for(const resource of plugin.resources){
        // Shared rules travel with the snapshot manifest and have no directory to bind.
        if(resource.delivery==='manifest' || items.some(item=>item.id===resource.id))continue;
        items.push(createPresetItem(resource,initial,spec));
      }
      continue;
    }
    if(items.some(item=>item.pluginSpec===spec))continue;
    const name=spec==='magpie-superba'?'Superba for Magpie':spec;
    const existing=items.find(item=>item.source==='manual' && !item.pluginSpec && [name,spec].includes(item.name));
    const item=existing || createItem('plugin-'+spec,name,'请指定此插件在本机的配置目录。',{},[],false);
    item.pluginSpec=spec;
    item.bindings ??= [];
    if(!existing)items.push(item);
  }
}
function createPresetItem(preset,selected,spec){
  const plugin=pluginPresets.get(spec);
  const files=resourceFixtures[preset.id]?.files || [];
  const paths={};
  for(const [id,target] of Object.entries(devices)){
    const profile=magpieProfilePath(target);
    paths[id]=plugin.root.relative?deviceChildPath(profile,plugin.root.relative,target.platform):profile;
  }
  const item=createItem(preset.id,preset.name,preset.scope,paths,files,selected);
  item.pluginSpec=spec;
  item.sources=preset.sourceIds.map(id=>plugin.sources.find(source=>source.id===id));
  item.delivery=preset.delivery;
  item.requirement=preset.requirement;
  for(const id of Object.keys(devices)){
    const base=Object.fromEntries(files.map(([key,value])=>[key,value]));
    item.copies[id].bases[initialEndpoint]=base;
    if(devices[id].platform==='windows')item.copies[id].values={...base};
  }
  return item;
}

function filesFor(item) {
  const copy=local(item), target=remote()[item.id] || {}, base=copy.bases[profile().endpoint] || {};
  return [...new Set([...Object.keys(copy.values),...Object.keys(target)])].filter(path=>!item.bindings || bindingForFile(item,path)).map(path=>{
    const here=copy.values[path], there=target[path];
    let status='两端有修改';
    if(here===there) status='一致';
    else if(here===undefined) status='仅远端有';
    else if(there===undefined) status='仅本机有';
    else if(here===base[path]) status='远端更新';
    else if(there===base[path]) status='本机更新';
    return {item,path,here,there,status};
  });
}
function allowed(file,mode,strategy) {
  const actions=['skip'];
  if(file.here!==undefined && strategy!=='pull' && mode!=='receive' && mode!=='restore') actions.push('push');
  if(file.there!==undefined && strategy!=='push') actions.push('pull');
  return actions;
}
function fileAction(file,mode,rule) {
  if (!rule.selected || !hasSyncTarget(file.item,file.path) || file.status==='一致') return 'skip';
  const actions=allowed(file,mode,rule.strategy);
  const override=rule.files[file.path];
  if (override && override!=='auto') return actions.includes(override)?override:'skip';
  if (mode==='restore') return actions.includes('pull')?'pull':'skip';
  const direction=({'仅本机有':'push','仅远端有':'pull','本机更新':'push','远端更新':'pull'})[file.status];
  if(direction) return actions.includes(direction)?direction:'skip';
  if(rule.strategy!=='both') return actions.includes(rule.strategy)?rule.strategy:'skip';
  return actions.length>1?'ask':'skip';
}
function applyFiles(plan) {
  const backup=[];
  for(const file of plan){
    if(!['pull','push'].includes(file.action)) continue;
    const copy=local(file.item), id=file.item.id;
    const base=copy.bases[profile().endpoint] ??= {};
    if(file.action==='pull') {
      backup.push({id,path:file.path,value:copy.values[file.path],base:base[file.path]});
      copy.values[file.path]=file.there;
    } else (remote()[id] ??= {})[file.path]=file.here;
    base[file.path]=copy.values[file.path];
  }
  if(backup.length) profile().undo=backup;
  profile().last=new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});
}
resetModel();
