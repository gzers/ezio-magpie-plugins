byId('supportedPlugins').innerHTML=registeredPlugins.map(plugin=>{
  const resources=plugin.resources.map(resource=>`<li>${resource.name===plugin.name?'':`<strong>${text(resource.name)}</strong> · `}${text(resource.scope)}${resource.requirement?`<small>${text(resource.requirement)}</small>`:''}${resource.verification?`<small>${text(resource.verification)}</small>`:''}</li>`).join('');
  const sources=plugin.sources.map(source=>{
    const path=source.location || [plugin.root.relative,source.file].filter(Boolean).join('/');
    return `<li><code>${text(path)}</code><small>${text(source.scope)}</small></li>`;
  }).join('');
  return `<div class="supported-plugin"><details><summary>${text(plugin.name)}</summary>${plugin.name!==plugin.package?`<small>${text(plugin.package)}</small>`:''}<small>首次支持日期 · <time datetime="${plugin.supportedSince}">${plugin.supportedSince}</time></small><ul>${resources}</ul><h4>预设同步内容</h4><ul>${sources}</ul><h4>恢复方式</h4><p>${text(plugin.restore)}</p><small>排除范围 · ${text(plugin.excludes.join('、'))}</small></details><a href="${text(plugin.projectUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${text(plugin.name)} 项目主页">项目主页</a></div>`;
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
function deviceCard(id){
  const d=devices[id];
  if(id===device)return `<div class="device-registration"><strong>${text(d.name || '尚未命名')}</strong><small>${d.platform==='mac'?'macOS':'Windows'} · 设备标识 <code>${text(id)}</code> · ${d.registered?'已登记':'待登记'}</small><div class="list-actions"><button class="vane-button" data-edit-self>编辑名称</button></div></div>`;
  return `<form class="device-registration" data-device="${text(id)}"><label class="field">设备名称<input name="displayName" required value="${text(d.name)}"></label><small>${d.platform==='mac'?'macOS':'Windows'} · 设备标识 <code>${text(id)}</code>${d.registered?'':' · 待登记'}</small><div class="list-actions"><button class="vane-button">保存名称</button><button type="button" class="vane-button" data-tone="warn" data-remove-device="${text(id)}">移除设备</button></div></form>`;
}
function renderDevices(){
  byId('deviceResult').textContent='';
  byId('currentDevice').innerHTML=deviceCard(device);
  const others=registeredDevices().filter(id=>id!==device);
  byId('otherDevices').innerHTML=others.map(deviceCard).join('') || '<p>此 WebDAV 目录暂无其他已登记设备。</p>';
}
function confirmDeviceRemoval(id){
  if(id===device || !registeredDevices().includes(id))return;
  const overrides=profiles[id].pathOverrides;
  const affected=items.flatMap(item=>(item.bindings || []).filter(binding=>binding.locations[id]).map(binding=>[item.name,binding.identifier ?? binding.id,binding.locations[id]]));
  for(const [spec,paths] of Object.entries(overrides)){
    for(const [identifier,path] of Object.entries(paths))affected.push([spec,identifier,path]);
  }
  const rows=affected.map(([name,key,path])=>`<li>${text(name)} · ${text(key)}<br><code>${text(path)}</code></li>`).join('');
  byId('otherDevices').innerHTML=`<section class="removal-review"><h4>移除 ${text(devices[id].name)}？</h4><p>将清除该设备的登记和 ${affected.length} 条手动路径绑定。本地文件、远端快照和其他设备的绑定都会保留。</p>${rows?`<ul>${rows}</ul>`:''}<p>要再次使用，请在该设备重新连接 WebDAV。预设路径会重新识别，自定义路径需重新绑定。</p><footer><button id="cancelDeviceRemoval" class="vane-button">取消</button><button id="applyDeviceRemoval" class="vane-button" data-tone="warn">确认移除</button></footer></section>`;
  byId('cancelDeviceRemoval').focus();
  byId('cancelDeviceRemoval').onclick=()=>{renderDevices();byId('otherDevices').querySelector(`[data-remove-device="${id}"]`)?.focus();};
  byId('applyDeviceRemoval').onclick=()=>{
    if(id===device || !registeredDevices().includes(id)){renderDevices();return;}
    for(const item of items)for(const binding of item.bindings || [])delete binding.locations[id];
    profiles[id].pathOverrides={};profiles[id].connected=false;profiles[id].next=0;
    devices[id].registered=false;draw();renderDevices();byId('deviceResult').textContent=`已移除 ${devices[id].name}。`;
  };
}
byId('deviceRegistry').onclick=e=>{
  if(e.target.closest('[data-edit-self]')){openSettings('webdav');byId('davForm').elements.deviceName.focus();return;}
  const button=e.target.closest('[data-remove-device]');if(button)confirmDeviceRemoval(button.dataset.removeDevice);
};
byId('deviceRegistry').onsubmit=e=>{
  e.preventDefault();const form=e.target,name=form.elements.displayName.value.trim();
  if(!name){byId('deviceResult').textContent='请输入设备名称。';return;}
  devices[form.dataset.device].name=name;draw();renderDevices();byId('deviceResult').textContent='设备名称已保存。';
};
function openSettings(tabId = 'webdav') {
  const opening = !panel.open || !panel.hasAttribute('data-plugin-settings');
  if (tabId==='webdav') prepareWebdav();
  if (tabId==='devices') renderDevices();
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
  byId('davState').textContent=`${p.connected?'已连接':'已断开'} · ${devices[device].name}`;
  for (const [key,value] of Object.entries({deviceName:devices[device].registered?devices[device].name:(devices[device].savedName || ''),deviceId:device,url:p.endpoint,user:p.account,pass:p.password,phrase:p.phrase})) form.elements[key].value=value;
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
    if(!form.reportValidity())return;
    const d=new FormData(form),url=new URL(d.get('url')).href, target=url.endsWith('/')?url:url+'/';
    if(!stores.has(target)){stores.set(target,{});phrases.set(target,d.get('phrase'));}
    if(p.endpoint!==target)p.undo=null;
    Object.assign(p,{endpoint:target,account:d.get('user'),password:d.get('pass'),phrase:d.get('phrase'),strong:p.mockServer==='strong',connected:true});
    devices[device].name=d.get('deviceName').trim();devices[device].savedName=devices[device].name;devices[device].registered=true;
    if(!p.strong&&p.mode==='both')p.mode='receive';schedule();draw();panel.close();notice('连接设置已保存。');
  };
  byId('disconnect').onclick=()=>{p.connected=false;schedule();draw();panel.close();notice('已断开，自动检查已暂停。');};
}
byId('restore').onclick=()=>preview('从服务器恢复','restore');
byId('undo').onclick=()=>{
  const p=profile();
  show('还原上次拉取前的配置',`<p>仅还原 ${text(devices[device].name)} 最近一批拉取的 ${p.undo.length} 个文件；远端快照保留。自动检查将切回手动。</p><footer><button class="vane-button" id="confirmUndo">还原本机副本</button></footer>`);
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
  ['决定单个文件的处理方式','magpie tool magpie-plugin-sync_resolve --plan <计划ID> --item vane --file config.json --action pull'],
  ['确认已预览的计划','magpie tool magpie-plugin-sync_apply --plan <计划ID>']
];
byId('cliExamples').innerHTML=cliExamples.map(([name,cmd])=>`<div class="diff"><strong>${name}</strong><pre>${text(cmd)}</pre></div>`).join('');

function setMockServer(response){
  profile().mockServer=response;
  const form=byId('davForm');
  if(panel.open && panel.hasAttribute('data-plugin-settings') && form)form.dispatchEvent(new Event('change'));
}
