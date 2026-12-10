const byId=id=>document.getElementById(id);
const panel=byId('panel');
const text=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options=(entries,value)=>Object.entries(entries).map(([key,label])=>`<option value="${text(key)}" ${key===value?'selected':''}>${text(label)}</option>`).join('');
const notice=msg=>{byId('notice').textContent=msg;};
const home = document.querySelector('.home-scroll');
const webdavCard = home.querySelector('.sync-controls');
new IntersectionObserver(([entry]) => {
  webdavCard.toggleAttribute('data-floating', !entry.isIntersecting);
}, { root: home }).observe(home.querySelector('.scroll-marker'));
new ResizeObserver(() => {
  home.style.setProperty('--pinned-controls-height', `${webdavCard.offsetHeight}px`);
}).observe(webdavCard);
function setPanelMode(settingsPage){
  if (panel.open && settingsPage !== panel.hasAttribute('data-plugin-settings')) panel.close();
  panel.removeAttribute('data-sync-preview');
  panel.removeAttribute('data-sync-edit');
  panel.toggleAttribute('data-plugin-settings',settingsPage);
  panel.classList.toggle('vane-import-sheet',!settingsPage);
  panel.setAttribute('aria-labelledby',settingsPage?'settingsTitle':'dialogTitle');
  byId('settingsHead').hidden=byId('settingsBody').hidden=!settingsPage;
  byId('actionHead').hidden=byId('content').hidden=settingsPage;
}
function show(title,body,layout='dialog'){
  setPanelMode(false);
  panel.toggleAttribute('data-sync-preview',layout==='preview');
  panel.toggleAttribute('data-sync-edit',layout==='edit');
  panel.classList.toggle('vane-import-sheet',layout==='dialog');
  const content=byId('content');
  for (const column of [byId('actionHead'), content]) {
    column.classList.toggle('vane-settings-width', layout !== 'dialog');
  }
  byId('dialogTitle').textContent=title;
  content.innerHTML=body;
  mountVaneSelects(content);
  if (!panel.open) panel.showModal();
  content.scrollTop=0;
  window.dispatchEvent(new Event('mock-statechange'));
}
panel.addEventListener('close',()=>window.dispatchEvent(new Event('mock-statechange')));
panel.addEventListener('keydown',event=>{
  if (event.key === 'Escape' && !event.defaultPrevented && panel.hasAttribute('data-plugin-settings')) {
    event.preventDefault();
    panel.close();
  }
});
byId('close').onclick=()=>panel.close();
function scheduleControls(){
  const p=profile(), available={...modes};if(!p.strong)delete available.both;
  return `<div class="vane-setting-row"><label for="mode">运行方式</label><select id="mode" aria-label="运行方式">${options(available,p.mode)}</select></div>${p.mode==='manual'?'':`<div class="vane-setting-row"><label for="interval">检查间隔</label><div class="button-line"><select id="interval" aria-label="检查间隔">${options({3:'3 分钟',15:'15 分钟',30:'30 分钟',60:'1 小时'},String(p.interval))}</select></div></div>`}`;
}
function bindSchedule() {
  const p=profile();
  const controls=byId('scheduleControls');
  mountVaneSelects(controls);
  function refresh(event){
    const id=event.target.id;
    schedule();draw();
    byId(id)?.nextElementSibling?.querySelector('.vane-select-trigger')?.focus();
  }
  byId('mode').onchange=e=>{p.mode=e.target.value;refresh(e);};
  const interval=byId('interval');
  if(interval)interval.onchange=e=>{p.interval=Number(e.target.value);refresh(e);};
}
function draw(){
  const p=profile();
  byId('connectionState').textContent=p.connected?'已连接':'已断开';byId('scheduleControls').innerHTML=scheduleControls();
  bindSchedule();
  byId('syncTimes').textContent=`最近同步：${p.last}${p.mode!=='manual'&&p.connected?' · 下次检查：'+new Date(p.next).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):''}`;
  drawItems();
  byId('preview').disabled=byId('syncNow').disabled=!p.connected||!items.length;
  byId('restore').disabled=!p.connected||!items.length;
  byId('undo').disabled=!p.undo;
  window.dispatchEvent(new Event('mock-statechange'));
}
function pathActions(path, kind, deviceId = device) {
  if (!path || !['file', 'directory', 'url'].includes(kind)) return '';
  function action(name, icon, value) {
    return `<button type="button" class="vane-button vane-button-icon" data-path-action="${value}" title="${name}" aria-label="${text(name+' '+path)}"><svg aria-hidden="true"><use href="#${icon}"/></svg></button>`;
  }
  const copy = action(kind === 'url' ? '复制地址' : '复制路径', 'i-copy-path', 'copy');
  const open = deviceId === device && kind !== 'url' ? action(kind === 'file' ? '打开所在文件夹' : '打开文件夹', 'i-open-folder', kind) : '';
  return `<span class="path-actions">${copy}${open}</span>`;
}
function pathDisplay(path, kind, deviceId = device) {
  if (!path) return '<small>待绑定</small>';
  const label = `<code>${text(path)}</code>`;
  const actions = pathActions(path, kind, deviceId);
  return actions ? `<span class="path-display">${label}${actions}<small role="status"></small></span>` : label;
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-path-action]');
  if (!button) return;
  const row = button.closest('.path-display, tr');
  const code = row.querySelector('code');
  const status = row.querySelector('[role="status"]');
  const path = code.textContent;
  if (button.dataset.pathAction === 'copy') {
    try {
      await navigator.clipboard.writeText(path);
      status.textContent = '已复制';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(code);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = document.execCommand('copy') ? '已复制' : '路径已选中，可使用系统复制快捷键。';
    }
    return;
  }
  const separator = devices[device].platform === 'windows' ? '\\' : '/';
  const folder = button.dataset.pathAction === 'file' ? path.slice(0, path.lastIndexOf(separator) + 1) : path;
  status.textContent = `原型模拟打开文件夹 · ${folder}`;
});
function locationsFor(item,id=device) {
  if(item.bindings)return item.bindings.map(b=>({path:b.locations[id],kind:'directory',scope:b.scope,identifier:b.identifier ?? b.id,mode:b.locations[id]?'手动绑定':'待绑定'}));
  const sources=item.sources ?? [];
  const root=item.copies?.[id].path;
  const overrides=profiles[id].pathOverrides[item.pluginSpec] ?? {};
  return sources.map(source=>{
    if(source.location)return {identifier:source.id,scope:source.scope,path:source.location,mode:'共享快照'};
    const detected=deviceChildPath(root,source.file,devices[id].platform);
    return {identifier:source.id,kind:source.kind,scope:source.scope,detected,path:overrides[source.id] || detected,mode:overrides[source.id]?'手动指定':detected?'自动识别':'待绑定'};
  });
}
function pathTable(locations, deviceId = device) {
  const rows = locations.map(({path, kind, identifier, scope, mode}) => `<tr>
    <td>${text(scope || '—')}</td>
    <th scope="row">${text(identifier)}</th>
    <td>${text(mode)}</td>
    <td>${path ? `<code>${text(path).replace(/([/\\])/g, '$1<wbr>')}</code>` : '—'}<small role="status"></small></td>
    <td>${pathActions(path, kind, deviceId)}</td>
  </tr>`).join('');
  return `<table class="path-table" aria-label="${text(devices[deviceId].name)}的同步路径"><colgroup><col class="path-purpose"><col class="path-identifier"><col class="path-mode"><col><col class="path-tools"></colgroup>
    <thead><tr><th scope="col">用途</th><th scope="col">标识</th><th scope="col">绑定类型</th><th scope="col">位置</th><th scope="col">操作</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}
function otherDevicePaths(item){
  const groups = registeredDevices().filter(id => id !== device).map(id => {
    let paths = locationsFor(item, id);
    if (item.delivery === 'manifest') paths = paths.map(entry => ({...entry, path: profiles[id].endpoint, kind: 'url'}));
    return `<section><strong>${text(devices[id].name)}</strong><small>${text(id)}</small>${paths.length ? pathTable(paths, id) : '<p>暂无路径</p>'}</section>`;
  }).join('');
  return `<details class="device-mappings"><summary>查看其他设备路径</summary>${groups || '<p>此同步目录尚未登记其他设备。</p>'}</details>`;
}
function pathList(locations){
  if(!locations.length)return '<small>尚未绑定本机路径</small>';
  return `<details class="profile-sources"><summary>同步路径（${locations.length}）</summary>${pathTable(locations)}</details>`;
}
function drawItems(){
  const filter=byId('sourceFilter').value;
  const groups=new Map();
  for(const item of items){
    const key=item.delivery==='service'?item.pluginSpec:item.id;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(item);
  }
  // Shared rules are included in the snapshot itself and need no device binding.
  for(const plugin of registeredPlugins){
    const manifest=plugin.resources.find(resource=>resource.delivery==='manifest');
    if(manifest && installedSpecs.has(plugin.package)) groups.set(plugin.package,[{...manifest,sources:plugin.sources.filter(source=>manifest.sourceIds.includes(source.id)),name:plugin.name,detail:manifest.scope,source:'auto'}]);
  }
  const visible=[...groups.values()].filter(([item])=>filter==='all'||item.source===filter);
  byId('rows').innerHTML=visible.map(group=>{
    const item=group[0];
    const plugin=pluginPresets.get(item.pluginSpec), service=item.delivery==='service';
    const manual=item.source==='manual', name=text(service?plugin.name:item.name), id=text(item.id);
    const description=service?plugin.scope:item.detail;
    const manifest=item.delivery==='manifest';
    const paths=locationsFor(item);
    return `<section class="row preview-item sync-card"><header><div class="item-directory"><div class="item-heading"><strong>${name}</strong><span class="item-source ${manual?'manual':''}">${manual?'手动添加':'自动发现'}</span></div><p class="item-description">${text(description)}</p></div>
      <div class="list-actions">${manual?`<button class="vane-button" data-tone="warn" data-remove="${id}" aria-label="删除 ${name}">删除</button>`:''}<button class="vane-button" data-config="${id}" ${manifest?'data-snapshot':''} aria-label="编辑 ${name} 的同步路径">编辑</button></div></header><div class="card-paths">${pathList(paths)}${otherDevicePaths(item)}</div></section>`;
  }).join('') || '<p class="list-empty">当前筛选下没有同步项。</p>';
  byId('count').textContent=filter==='all'?`${groups.size} 项`:`${visible.length} / ${groups.size} 项`;
}
byId('sourceFilter').onchange=drawItems;
mountVaneSelects(byId('sourceFilter').parentElement);
byId('refreshItems').onclick=()=>{
  const before=items.length;
  discoverPlugins();draw();
  notice(items.length>before?`刷新完成，新发现 ${items.length-before} 项。`:'已刷新，插件列表已是最新。');
};
function schedule(){
  clearTimeout(timer);const p=profile();p.next=0;
  if(p.mode==='manual'||!p.connected)return;
  const wait=p.interval*60000;p.next=Date.now()+wait;
  timer=setTimeout(()=>{if(panel.open){schedule();draw();}else automaticCheck();},wait);
}

byId('rows').onclick=event=>{
  const button=event.target.closest('button');
  if(!button)return;
  if(button.hasAttribute('data-snapshot')){
    show('编辑 Plugin Sync',`<p>共享同步规则保存在本机当前连接的 WebDAV 快照清单中。</p>${pathDisplay(profile().endpoint, 'url')}<footer><button class="vane-button" id="editSnapshotEndpoint">编辑 WebDAV 连接</button></footer>`,'edit');
    byId('editSnapshotEndpoint').onclick=()=>{openSettings('webdav');byId('davForm').elements.url.focus();};return;
  }
  const item=items.find(entry=>entry.id===(button.dataset.config??button.dataset.remove));
  if(!item)return;
  if(button.hasAttribute('data-config'))editItem(item);
  else if(item.source==='manual')confirmRemove(item);
};
function confirmRemove(item){
  show('删除自定义同步项',`<p>从同步列表移除「${text(item.name)}」？本机和远端文件都会保留。</p><footer><button class="vane-button" data-tone="warn" id="confirmRemove">删除</button><button class="vane-button" id="cancelRemove" autofocus>取消</button></footer>`);
  byId('cancelRemove').onclick=()=>panel.close();
  byId('confirmRemove').onclick=()=>{
    items=items.filter(entry=>entry.id!==item.id);
    for(const [id,p] of Object.entries(profiles)){
      delete p.rules[item.id];
      if(p.undo){p.undo=p.undo.filter(file=>file.id!==item.id);if(!p.undo.length)p.undo=null;}
      try{localStorage.setItem(rulesKey+id,JSON.stringify(p.rules));}catch{/* The prototype also works in memory. */}
    }
    panel.close();draw();byId('custom').focus();notice(`已移除「${item.name}」。`);
  };
}
function editItem(item,after=draw){
  const finish=()=>{panel.close();draw();if(after!==draw)after();};
  if(!item || item.bindings){editBindings(item,finish);return;}
  const paths=locationsFor(item);
  const fields=paths.map(entry=>`<label class="field">${text(entry.scope)}<input data-path-id="${text(entry.identifier)}" placeholder="${text(entry.detected)}" value="${text(entry.mode==='手动指定'?entry.path:'')}"><small>${entry.detected?'自动识别 · '+text(entry.detected):'未能确定配置目录，请绑定本机位置。'}</small></label>`).join('');
  show('编辑本机路径',`<form id="editItem"><strong>${text(devices[device].name)}</strong><p>填写路径可覆盖自动识别的位置，清空后恢复默认。</p>${fields}<p id="editError" role="status"></p><footer><button class="vane-button" data-tone="primary">保存</button></footer></form>`,'edit');
  byId('editItem').onsubmit=e=>{
    e.preventDefault();const overrides={};
    for(const input of e.target.querySelectorAll('[data-path-id]')){
      const path=input.value.trim();if(!path)continue;
      const resolved=resolveDevicePath(path,devices[device]);
      if(!resolved){byId('editError').textContent='请输入当前设备的绝对路径。';input.focus();return;}
      overrides[input.dataset.pathId]=resolved;
    }
    const effective=paths.map(entry=>overrides[entry.identifier] || entry.detected).filter(Boolean);
    if(new Set(effective.map(path=>devices[device].platform==='windows'?path.toLowerCase():path)).size!==effective.length){
      byId('editError').textContent='多条预设指向了同一个本机路径，请分别指定位置。';return;
    }
    profile().pathOverrides[item.pluginSpec]=overrides;finish();
  };
}
function suggestPathIdentifier(path,used){
  const parts=path.trim().split(/[\\/]+/).map(part=>part.normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}._-]+/gu,'-').replace(/^[._-]+|[._-]+$/g,'')).filter(Boolean);
  if(!parts.length)return '';
  let candidate=parts.pop();
  while(used.has(candidate) && parts.length)candidate=parts.pop()+'-'+candidate;
  const base=candidate;
  for(let n=2;used.has(candidate);n++)candidate=base+'-'+n;
  return candidate;
}
function editBindings(item,finish){
  const existing=item?.bindings || [];
  show(item?'编辑同步内容':'添加同步内容',`<form id="editItem"><label class="field">名称<input name="name" required value="${text(item?.name)}" ${item?'readonly':''}></label><label class="field">内容描述<input name="detail" value="${text(item?.detail)}" placeholder="这项内容同步什么？"></label><div id="bindingRows"></div><button type="button" class="vane-button" id="addBinding">添加路径</button><p>每条路径的标识在设备间共用，可修改。本机路径按设备分别保存。</p><p id="editError" role="status"></p><footer><button class="vane-button" data-tone="primary">${item?'保存':'添加'}</button></footer></form>`,'edit');
  const form=byId('editItem'), rows=byId('bindingRows');
  function suggestIdentifiers(){
    const list=[...rows.children];
    const used=new Set(list.filter(row=>!row.hasAttribute('data-suggest')).map(row=>row.elements.identifier.value.trim()));
    for(const row of list.filter(row=>row.hasAttribute('data-suggest'))){
      const value=suggestPathIdentifier(row.elements.location.value,used);
      row.elements.identifier.value=value;
      if(value)used.add(value);
    }
  }
  function addRow(binding){
    const identifier=binding?.identifier ?? binding?.id ?? '';
    rows.insertAdjacentHTML('beforeend',`<fieldset class="binding-row" data-id="${text(binding?.id)}"><legend>同步路径</legend><label class="field">本机路径<input name="location" value="${text(binding?.locations[device])}" placeholder="${devices[device].platform==='mac'?'~/Documents/Templates':'D:\\Data\\Templates'}"></label><label class="field">路径标识<input name="identifier" value="${text(identifier)}" placeholder="按本机路径生成，可修改" spellcheck="false" autocapitalize="none"></label><label class="field">路径描述<input name="scope" value="${text(binding?.scope)}" placeholder="此路径包含什么？"></label><button type="button" class="vane-button" data-tone="warn">移除路径</button></fieldset>`);
    const row=rows.lastElementChild;
    row.toggleAttribute('data-suggest',!binding);
    row.elements.location.oninput=suggestIdentifiers;
    row.elements.identifier.oninput=()=>{
      row.removeAttribute('data-suggest');suggestIdentifiers();
    };
    row.elements.identifier.onblur=()=>{
      if(!row.elements.identifier.value.trim()){row.setAttribute('data-suggest','');suggestIdentifiers();}
    };
    row.querySelector('button').onclick=()=>{row.remove();suggestIdentifiers();byId('addBinding').focus();};
    return row;
  }
  existing.forEach(addRow);if(!existing.length)addRow();
  byId('addBinding').onclick=()=>addRow().querySelector('input').focus();
  form.onsubmit=e=>{
    e.preventDefault();const name=form.elements.name.value.trim(), detail=form.elements.detail.value.trim();
    suggestIdentifiers();
    const entries=[...rows.children].map(row=>({id:row.dataset.id,identifier:row.elements.identifier.value.trim(),path:row.elements.location.value.trim(),scope:row.elements.scope.value.trim()}));
    for(const entry of entries){
      if(!entry.path)continue;
      entry.path=resolveDevicePath(entry.path,devices[device]);
      if(!entry.path){byId('editError').textContent='无法解析本机路径，请输入完整路径或当前用户的主目录路径。';return;}
    }
    const paths=entries.filter(entry=>entry.path).map(entry=>devices[device].platform==='windows'?entry.path.toLowerCase():entry.path);
    if(!name || (!item && items.some(entry=>entry.name===name))){byId('editError').textContent='请填写一个未使用的名称。';return;}
    const identifiers=new Set();
    for(const [index,entry] of entries.entries()){
      if(!entry.identifier || identifiers.has(entry.identifier)){
        byId('editError').textContent='请为每条路径填写标识，同一同步项内的路径标识不能重复。';
        rows.children[index].elements.identifier.focus();return;
      }
      identifiers.add(entry.identifier);
    }
    if(!entries.length || entries.some(entry=>!entry.path && !entry.id)) {byId('editError').textContent='请至少保留一条路径，并为新增路径填写本机绝对路径。';return;}
    if(new Set(paths).size!==paths.length){byId('editError').textContent='同一同步项内的本机路径不能重复。';return;}
    if(!item){item=createItem('custom-'+crypto.randomUUID(),name,detail,{},[],false,'manual');items.push(item);}
    item.detail=detail;
    item.bindings=entries.map(entry=>{
      const binding=existing.find(b=>b.id===entry.id) || {id:crypto.randomUUID(),locations:{}};
      binding.identifier=entry.identifier;binding.scope=entry.scope;binding.locations[device]=entry.path;
      if(!entry.id)local(item).values[binding.id+'/example.json']='示例内容';
      return binding;
    });
    finish();
  };
}
function mockInstallSuperba(){
  installedSpecs.add('magpie-superba');
  window.dispatchEvent(new Event('mock-statechange'));
}
byId('custom').onclick=()=>editItem(null);
const actionNames={ask:'待选择',push:'推送本机版本',pull:'拉取远端版本',skip:'跳过'};
function makePlan(mode='manual') {return chosen().flatMap(item=>filesFor(item).map(file=>({...file,action:fileAction(file,mode,itemRule(item))})));}
function runPlan(plan){
  const work=plan.filter(f=>f.action==='pull'||f.action==='push');
  applyFiles(work);schedule();draw();const pulls=work.filter(f=>f.action==='pull');
  show('同步结果',`<p>已推送 ${work.length-pulls.length} 条记录、恢复 ${pulls.length} 条记录。</p><p>跳过 ${plan.filter(f=>f.status!=='一致'&&f.action==='skip').length} 个差异。</p>${pulls.some(f=>f.item.delivery==='service')?'<p>已模拟恢复服务连接。目标设备仍需能访问部署服务。</p>':''}<footer><button class="vane-button" id="done">完成</button></footer>`);byId('done').onclick=()=>panel.close();
}
function previewPath(sourceId, location, scope, rows = '', identifier = sourceId, kind) {
  return `<section class="preview-path" data-source-id="${text(sourceId)}">
    <div class="preview-path-heading"><strong>${text(scope || identifier)}</strong>${pathDisplay(location,kind)}<small>${text(identifier)}</small></div>${rows}</section>`;
}
function previewPackages(listed, renderItem) {
  const packages = [];
  for (const plugin of registeredPlugins) {
    if (!installedSpecs.has(plugin.package)) continue;
    const resources = plugin.resources.map(resource => {
      if (resource.delivery === 'manifest') {
        const paths = resource.sourceIds.map(id => {
          const source = plugin.sources.find(entry => entry.id === id);
          return previewPath(id, source.location, source.scope);
        }).join('');
        return `<details class="preview-disclosure manifest-details" data-manifest="${text(resource.id)}"><summary>${text(resource.name)} · ${resource.sourceIds.length} 条清单</summary>${paths}</details>`;
      }
      const index = listed.findIndex(item => item.id === resource.id);
      return index >= 0 ? renderItem(listed[index], index) : '';
    }).join('');
    const shared = plugin.sources.filter(source => source.shared).map(source => {
      const owner = listed.find(item => item.pluginSpec === plugin.package && item.sources.some(entry => entry.id === source.id));
      if (!owner) return '';
      const location = locationsFor(owner).find(entry => entry.identifier === source.id);
      return `<details class="preview-disclosure shared-profile" data-shared-package="${text(plugin.package)}" data-source-id="${text(source.id)}"><summary>共用配置 · <code>${text(source.file || source.id)}</code></summary>${previewPath(source.id, location?.path, source.scope, '', source.id, source.kind)}</details>`;
    }).join('');
    const oneResource = plugin.resources.length === 1 ? plugin.resources[0] : null;
    const showTitle = !oneResource || oneResource.name !== plugin.name || oneResource.delivery === 'manifest';
    const title = showTitle ? `<header class="package-heading"><h3>${text(plugin.name)}</h3>${oneResource?.delivery === 'manifest' ? '<small>随快照携带</small>' : ''}</header>` : '';
    packages.push(`<section class="vane-settings-section preview-package" data-package="${text(plugin.package)}" aria-label="${text(plugin.name)}">${title}${resources}${shared}</section>`);
  }
  listed.forEach((item, index) => {
    if (!pluginPresets.has(item.pluginSpec)) packages.push(`<div class="vane-settings-section preview-package">${renderItem(item, index)}</div>`);
  });
  return packages.join('');
}
function preview(title='同步内容预览',mode='manual',previous) {
  const listed=items.slice();
  const draft=listed.map((item,i)=>previous?.[i] || itemRule(item));
  const restoring=mode==='restore';
  if(restoring && !previous) draft.forEach(rule=>{rule.files={};});
  const files=listed.map(filesFor);
  const groups=previewPackages(listed,(item,i)=>{
    const rule=draft[i];
    const sources = item.bindings ?? item.sources ?? [];
    const locations = locationsFor(item);
    const rowsBySource = new Map(sources.map(source => [source.id, []]));
    files[i].forEach((file,j)=>{
      const source = sourceForFile(item, file.path);
      if (!source) throw Error(`示例差异缺少预设路径：${item.id} / ${file.path}`);
      const label = item.bindings ? file.path.slice(source.id.length + 1) : file.path;
      const choice=hasSyncTarget(item,file.path) && file.status!=='一致'
        ? `<label class="file-choice">处理方式<select data-file="${j}" aria-label="${text(item.name+' '+label)} 处理方式"></select></label>` : '';
      rowsBySource.get(source.id).push(`<div class="preview-file">
        <div class="file-identity"><strong>${text(label)}</strong><small>${text(file.status)}</small></div>
        <dl class="file-versions"><div><dt>本机</dt><dd>${text(file.here??'无文件')}</dd></div><div><dt>远端</dt><dd>${text(file.there??'无文件')}</dd></div></dl>
        ${choice}</div>`);
    });
    const paths = sources.map((source, index) => {
      if (source.shared) return '';
      const location = locations[index];
      const rows = rowsBySource.get(source.id).join('') || '<p class="preview-empty">两端暂无文件。</p>';
      return previewPath(source.id, location.path, location.scope, rows, location.identifier, location.kind);
    }).join('');
    const changes = files[i].filter(file => file.status !== '一致').length;
    return `<section class="preview-resource" data-item="${i}" aria-label="${text(item.name)}">
      <header class="resource-heading"><label class="check"><input type="checkbox" data-pick ${rule.selected?'checked':''}><strong>${text(item.name)}</strong></label>
      ${restoring?'':`<select data-direction aria-label="${text(item.name)} 同步方式">${options(strategies,rule.strategy)}</select>`}</header>
      ${paths?`<details class="preview-disclosure resource-details"><summary>${sources.filter(source=>!source.shared).length} 条路径 · ${changes} 项差异<span class="resource-pending" data-pending-count></span></summary>${paths}</details>`:''}
      ${!hasSyncTarget(item)?'<button class="vane-button" data-bind>绑定本机目录</button>':''}</section>`;
  });
  const toolbar=`<div class="section-head preview-toolbar"><label class="check"><input id="allItems" type="checkbox">全选</label>${restoring?'':`<label class="file-choice">统一方式<select id="batchDirection" aria-label="统一方式">${options({'':'逐项不同',...strategies},'')}</select></label>`}</div>`;
  show(title,`${toolbar}<div class="preview-items" role="region" aria-label="同步项与文件差异" tabindex="0">${groups}</div>
    <footer class="vane-options-actions"><small id="planCount" role="status"></small><div><button class="vane-button" data-tone="primary" id="apply">${restoring?'确认恢复':'同步'}</button></div></footer>`,'preview');
  const sections=[...panel.querySelectorAll('[data-item]')];
  const plan=()=>files.flatMap((entries,i)=>draft[i].selected?entries.map(file=>({...file,action:fileAction(file,mode,draft[i])})):[]);
  function update(){
    for(const note of panel.querySelectorAll('[data-shared-package]')) {
      note.hidden=!listed.some((item,i)=>item.pluginSpec===note.dataset.sharedPackage && draft[i].selected && item.sources.some(source=>source.id===note.dataset.sourceId));
    }
    const selected=draft.filter(rule=>rule.selected);
    byId('allItems').checked=selected.length===listed.length;
    byId('allItems').indeterminate=selected.length>0 && selected.length<listed.length;
    if(!restoring){
      const batch=byId('batchDirection');
      batch.options[0].disabled=true;
      batch.disabled=!selected.length;
      batch.value=selected.length && selected.every(r=>r.strategy===selected[0].strategy)?selected[0].strategy:'';
    }
    sections.forEach(section=>{
      const i=Number(section.dataset.item);
      const rule=draft[i];section.querySelector('[data-pick]').checked=rule.selected;
      const pendingCount = section.querySelector('[data-pending-count]');
      const pendingFiles = files[i].filter(file => fileAction(file, mode, rule) === 'ask').length;
      if (pendingCount) pendingCount.textContent = pendingFiles ? ` · ${pendingFiles} 项待决定` : '';
      const direction=section.querySelector('[data-direction]');
      if(direction){direction.value=rule.strategy;direction.disabled=!rule.selected;}
      section.querySelectorAll('[data-file]').forEach(select=>{
        const file=files[i][select.dataset.file];
        const automatic=fileAction(file,mode,{...rule,files:{}});
        select.closest('.preview-file').toggleAttribute('data-pending',fileAction(file,mode,rule)==='ask');
        const choices={auto:'按规则 · '+actionNames[automatic]};
        for(const action of allowed(file,mode,rule.strategy)) choices[action]=actionNames[action];
        select.innerHTML=options(choices,rule.files[file.path]||'auto');
        select.disabled=!rule.selected;
      });
    });
    const current=plan(), work=current.filter(f=>f.action==='pull'||f.action==='push').length;
    const pending=current.filter(f=>f.action==='ask').length;
    byId('planCount').textContent=`已选 ${selected.length} 项 · ${work} 个待应用 · ${pending} 个待决定`;
    byId('apply').disabled=!!pending || (restoring ? !work : !selected.length);
    syncVaneSelects(byId('content'));
  }
  function setDirection(rule,value){
    rule.strategy=value;
    for(const [path,action] of Object.entries(rule.files)){
      if((value==='pull'&&action==='push')||(value==='push'&&action==='pull')) delete rule.files[path];
    }
  }
  byId('allItems').onchange=e=>{draft.forEach(rule=>{rule.selected=e.target.checked;});update();};
  if(!restoring) byId('batchDirection').onchange=e=>{draft.filter(rule=>rule.selected).forEach(rule=>setDirection(rule,e.target.value));update();};
  sections.forEach(section=>{
    const i=Number(section.dataset.item);
    section.onchange=e=>{
      const rule=draft[i],field=e.target;
      if(field.hasAttribute('data-pick')) rule.selected=field.checked;
      if(field.hasAttribute('data-direction')) setDirection(rule,field.value);
      if(field.hasAttribute('data-file')) rule.files[files[i][field.dataset.file].path]=field.value;
      update();
    };
    const bind=section.querySelector('[data-bind]');
    if(bind) bind.onclick=()=>editItem(listed[i],()=>preview(title,mode,draft));
  });
  byId('apply').onclick=()=>{
    const confirmedPlan=plan();
    if(!restoring){
      const rules={...profile().rules,...Object.fromEntries(listed.map((item,i)=>[item.id,draft[i]]))};
      profile().rules=rules;
      try{localStorage.setItem(rulesKey+device,JSON.stringify(rules));}
      catch{notice('本次同步选择已记住，刷新后需重新选择。');}
    }
    runPlan(confirmedPlan);
  };
  update();
}
byId('preview').onclick=()=>preview();
byId('syncNow').onclick=()=>preview();
function automaticCheck(){
  const p=profile();if(!p.connected||p.mode==='manual')return;
  const plan=makePlan(p.mode);schedule();draw();
  if(plan.some(f=>f.action==='ask')){preview('自动检查 · 等待确认',p.mode);return;}
  const work=plan.filter(f=>['push','pull'].includes(f.action));if(work.length)applyFiles(work);
  notice(work.length?`自动检查已应用 ${work.length} 个变更。`:'自动检查完成，无可自动应用的变更。');draw();
}
function resetDemo(){if(panel.open)panel.close();for(const id of [...Object.keys(devices),'mac','windows']){try{localStorage.removeItem(rulesKey+id);}catch{}}resetModel();byId('sourceFilter').value='all';syncVaneSelects(byId('sourceFilter').parentElement);notice('');draw();}
function mockState(){
  return {device,deviceNames:Object.fromEntries(Object.entries(devices).map(([id,d])=>[id,d.name])),superbaInstalled:installedSpecs.has('magpie-superba'),server:profile().mockServer,canTick:profile().connected && profile().mode!=='manual' && !panel.open};
}
function setMockDevice(id){
  id=({mac:'dev-f4871b',windows:'dev-c915a3'})[id] || id;
  if(!Object.hasOwn(devices,id) || device===id)return;
  if(panel.open)panel.close();
  device=id;schedule();notice('');draw();
}

draw();
