// Offline fixtures. Snapshot entries use a stable resource ID and relative filenames.
const devices = {mac:'工作 Mac', windows:'Windows 笔记本'};
const strategies = {both:'双向同步', pull:'仅拉取', push:'仅推送'};
const modes = {manual:'手动', receive:'自动接收', both:'自动双向'};
const initialEndpoint = 'https://dav.example.invalid/magpie/';
const registeredPlugins = JSON.parse(document.getElementById('presetRegistry').textContent);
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
const resourceFixtures = {
  'vane':{paths:{mac:'~/.config/magpie/vane', windows:'C:\\Demo\\Magpie\\vane'}, files:[['bindings.json','绑定 6 项','绑定 7 项','绑定 8 项'],['appearance.json','浅色','浅色','跟随系统']]},
  'ai-studio':{paths:{mac:'~/.local/share/magpie-ai-studio',windows:'D:\\AI\\studio'},files:[['settings.json','并发 1','并发 2','并发 1']]},
  'gemini-web':{paths:{mac:'~/.local/share/magpie-gemini-web',windows:''},files:[['settings.json','超时 180 秒','超时 180 秒','超时 240 秒']]}
};
let installedSpecs, device, items, stores, profiles, phrases, timer;
const profile = () => profiles[device];
const remote = () => stores.get(profile().endpoint);
const local = item => item.copies[device];
const rulesKey = 'plugin-sync.preview-rules.v1.';
function readRules(id) {
  try { return JSON.parse(localStorage.getItem(rulesKey + id)) || {}; }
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
  clearTimeout(timer); device='mac';
  phrases=new Map([[initialEndpoint,'demo-snapshot']]);
  const initialRemote={}; stores=new Map([[initialEndpoint,initialRemote]]); profiles={};
  for (const id of Object.keys(devices)) profiles[id]={endpoint:initialEndpoint, account:'demo', password:'demo-app',phrase:'demo-snapshot', connected:true, mockServer:'strong', strong:true, rules:readRules(id), mode:'manual',interval:15,last:'尚未同步',next:0,undo:null};
  for(const id of resourceIds)initialRemote[id]=Object.fromEntries((resourceFixtures[id]?.files || []).map(([key,,,value])=>[key,value]));
  const templates=createItem('custom-'+encodeURIComponent('提示词模板'),'提示词模板','自定义文件目录',{},[
    ['review.md',undefined,'请检查这份改动并列出待确认的问题。']
  ],false,'manual');
  templates.copies.mac.manualPath='~/Documents/Prompts';
  templates.copies.windows.manualPath='D:\\Notes\\Prompts';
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
        items.push(createPresetItem(resource,initial));
      }
      continue;
    }
    if(items.some(item=>item.pluginSpec===spec))continue;
    const name=spec==='magpie-superba'?'Superba for Magpie':spec;
    const existing=items.find(item=>item.source==='manual' && !item.pluginSpec && [name,spec].includes(item.name));
    const item=existing || createItem('plugin-'+spec,name,'请指定此插件在本机的配置目录。',{},[],false);
    item.pluginSpec=spec;
    if(!existing)items.push(item);
  }
}
function createPresetItem(preset,selected){
  const {paths,files}=resourceFixtures[preset.id] || {paths:{},files:[]};
  const item=createItem(preset.id,preset.name,preset.scope,paths,files,selected);
  for(const id of Object.keys(devices)){
    const base=Object.fromEntries(files.map(([key,value])=>[key,value]));
    item.copies[id].bases[initialEndpoint]=base;
    if(id==='windows')item.copies[id].values={...base};
  }
  return item;
}

function validPath(path) {
  if (path.split(/[\\/]/).includes('..')) return false;
  return device==='windows' ? /^(?:[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+\\).+/i.test(path) : /^(?:~\/|\/)\S.*$/.test(path);
}
function filesFor(item) {
  const copy=local(item), target=remote()[item.id] || {}, base=copy.bases[profile().endpoint] || {};
  return [...new Set([...Object.keys(copy.values),...Object.keys(target)])].map(path=>{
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
  if (!rule.selected || !local(file.item).path || file.status==='一致') return 'skip';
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
