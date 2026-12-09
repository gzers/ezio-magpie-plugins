byId('supportedPlugins').innerHTML=registeredPlugins.map(plugin=>{
  const resources=plugin.resources.map(resource=>`<li>${resource.name===plugin.name?'':`<strong>${text(resource.name)}</strong> · `}${text(resource.scope)}${resource.verification?`<small>${text(resource.verification)}</small>`:''}</li>`).join('');
  return `<div class="supported-plugin"><details><summary>${text(plugin.name)}</summary>${plugin.name!==plugin.package?`<small>${text(plugin.package)}</small>`:''}<small>首次支持日期 · <time datetime="${plugin.supportedSince}">${plugin.supportedSince}</time></small><ul>${resources}</ul></details><a href="${text(plugin.projectUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${text(plugin.name)} 项目主页">项目主页</a></div>`;
}).join('');
const supportedSearch = byId('supportedSearch');
const supportedRows = Array.from(byId('supportedPlugins').children);
const searchTerms = registeredPlugins.map(plugin =>
  [plugin.name, plugin.package, ...plugin.resources.flatMap(resource => [resource.name, resource.id])]
    .join(' ').toLowerCase()
);
function filterSupportedPlugins() {
  const query = supportedSearch.value.trim().toLowerCase();
  let matches = 0;
  supportedRows.forEach((row, index) => {
    row.hidden = !searchTerms[index].includes(query);
    if (!row.hidden) matches++;
  });
  byId('supportedCount').textContent = matches ? `${matches} 个插件` : '没有匹配的插件';
}
supportedSearch.addEventListener('input', filterSupportedPlugins);
filterSupportedPlugins();
const settingsTabs = [...byId('settingsHead').querySelectorAll('[role="tab"]')];
function openSettings(tabId = 'webdav') {
  const opening = !panel.open || !panel.hasAttribute('data-plugin-settings');
  if (opening) prepareWebdav();
  setPanelMode(true);
  for (const tab of settingsTabs) {
    const selected = tab.id === 'tab-' + tabId;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    byId(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  if (!panel.open) panel.show();
  byId('settingsBody').scrollTop = 0;
  (opening ? byId('settingsBack') : byId('tab-' + tabId)).focus();
  window.dispatchEvent(new Event('mock-statechange'));
}
settingsTabs.forEach((tab,index) => {
  tab.onclick = () => openSettings(tab.id.slice(4));
  tab.onkeydown = event => {
    const count = settingsTabs.length;
    const next = {ArrowRight:(index+1)%count, ArrowLeft:(index+count-1)%count, Home:0, End:count-1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    settingsTabs[next].click();
  };
});
byId('settingsBack').onclick = () => panel.close();
byId('connection').onclick = () => openSettings();
function prepareWebdav(){
  const p=profile(), form=byId('davForm');
  byId('davState').textContent=`${p.connected?'已连接':'已断开'} · ${devices[device]}`;
  for (const [key,value] of Object.entries({url:p.endpoint,user:p.account,pass:p.password,phrase:p.phrase})) form.elements[key].value=value;
  byId('disconnect').disabled=!p.connected;
  byId('saveDav').disabled=true;
  byId('davResult').textContent='';
  form.oninput=form.onchange=()=>{
    byId('saveDav').disabled=true;
    byId('davResult').textContent='更改后请重新测试连接。';
  };
  form.onsubmit=e=>{
    e.preventDefault();const data=new FormData(form);const url=new URL(data.get('url'));
    const valid=url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash;
    const dest=url.href.endsWith('/')?url.href:url.href+'/';
    let result='测试成功：可读取目录，可使用强 ETag 保护自动上传。';
    if(!valid)result='请填写不含凭据、查询参数和片段的 HTTPS 目录地址。';
    else if(p.mockServer==='deny')result='访问被拒绝，请检查账号、应用密码和目录权限。';
    else if(phrases.has(dest)&&phrases.get(dest)!==data.get('phrase'))result='快照口令不匹配，请核对同一目录的同步口令。';
    else if(p.mockServer==='weak')result='测试成功：可自动接收。服务器缺少强 ETag，上传需手动确认。';
    byId('davResult').textContent=result;byId('saveDav').disabled=!result.startsWith('测试成功');
  };
  byId('saveDav').onclick=()=>{
    const d=new FormData(form),url=new URL(d.get('url')).href, target=url.endsWith('/')?url:url+'/';
    if(!stores.has(target)){stores.set(target,{});phrases.set(target,d.get('phrase'));}
    if(p.endpoint!==target)p.undo=null;
    Object.assign(p,{endpoint:target,account:d.get('user'),password:d.get('pass'),phrase:d.get('phrase'),strong:p.mockServer==='strong',connected:true});
    if(!p.strong&&p.mode==='both')p.mode='receive';schedule();draw();panel.close();notice('连接设置已保存。');
  };
  byId('disconnect').onclick=()=>{p.connected=false;schedule();draw();panel.close();notice('已断开，自动检查已暂停。');};
}
byId('restore').onclick=()=>preview('从服务器恢复','restore');
byId('undo').onclick=()=>{
  const p=profile();
  show('还原上次拉取前的配置',`<p>仅还原 ${devices[device]} 最近一批拉取的 ${p.undo.length} 个文件；远端快照保留。自动检查将切回手动。</p><footer><button class="vane-button" id="confirmUndo">还原本机副本</button></footer>`);
  byId('confirmUndo').onclick=()=>{
    for(const old of p.undo){const copy=local(items.find(item=>item.id===old.id));if(old.value===undefined)delete copy.values[old.path];else copy.values[old.path]=old.value;const base=copy.bases[p.endpoint];if(old.base===undefined)delete base[old.path];else base[old.path]=old.base;}
    p.undo=null;p.mode='manual';schedule();draw();panel.close();notice('已还原本机配置。');
  };
};
const cliExamples=[
  ['查看本机同步状态','magpie tool magpie-plugin-sync_status'],
  ['列出同步项、策略及本机路径','magpie tool magpie-plugin-sync_items_list'],
  ['为当前设备设置路径','magpie tool magpie-plugin-sync_path_set --item vane --path "<本机目录>"'],
  ['预览，并取得计划 ID','magpie tool magpie-plugin-sync_preview --item vane'],
  ['决定单个文件的处理方式','magpie tool magpie-plugin-sync_resolve --plan <计划ID> --item vane --file bindings.json --action pull'],
  ['确认已预览的计划','magpie tool magpie-plugin-sync_apply --plan <计划ID>']
];
byId('cliExamples').innerHTML=cliExamples.map(([name,cmd])=>`<div class="diff"><strong>${name}</strong><pre>${text(cmd)}</pre></div>`).join('');

function setMockServer(response){
  profile().mockServer=response;
  const form=byId('davForm');
  if(panel.open && panel.hasAttribute('data-plugin-settings') && form)form.dispatchEvent(new Event('change'));
}
