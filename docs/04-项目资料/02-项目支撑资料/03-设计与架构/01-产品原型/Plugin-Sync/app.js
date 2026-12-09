const byId=id=>document.getElementById(id);
const panel=byId('panel');
const text=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options=(entries,value)=>Object.entries(entries).map(([key,label])=>`<option value="${text(key)}" ${key===value?'selected':''}>${text(label)}</option>`).join('');
const notice=msg=>{byId('notice').textContent=msg;};
function setPanelMode(settingsPage){
  if (panel.open && settingsPage !== panel.hasAttribute('data-plugin-settings')) panel.close();
  panel.removeAttribute('data-sync-preview');
  panel.toggleAttribute('data-plugin-settings',settingsPage);
  panel.classList.toggle('vane-import-sheet',!settingsPage);
  panel.setAttribute('aria-labelledby',settingsPage?'settingsTitle':'dialogTitle');
  byId('settingsHead').hidden=byId('settingsBody').hidden=!settingsPage;
  byId('actionHead').hidden=byId('content').hidden=settingsPage;
}
function show(title,body,previewPage=false){
  setPanelMode(false);
  panel.toggleAttribute('data-sync-preview',previewPage);
  panel.classList.toggle('vane-import-sheet',!previewPage);
  const content=byId('content');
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
function drawItems(){
  const filter=byId('sourceFilter').value;
  const visible=items.filter(item=>filter==='all'||item.source===filter);
  byId('rows').innerHTML=visible.map(item=>{
    const copy=local(item), manual=item.source==='manual';
    const name=text(item.name), id=text(item.id);
    return `<div class="row vane-setting-row"><div class="item-directory"><div class="item-heading"><strong>${name}</strong><span class="item-source ${manual?'manual':''}">${manual?'手动添加':'自动发现'}</span></div><small>${text(copy.path||'当前设备尚未绑定目录')}</small></div>
      <div class="list-actions">${manual?`<button class="vane-button" data-tone="warn" data-remove="${id}" aria-label="删除 ${name}">删除</button>`:''}<button class="vane-button" data-config="${id}" aria-label="配置 ${name} 的本机目录">${copy.path?'本机目录':'绑定本机目录'} ›</button></div></div>`;
  }).join('') || '<p class="list-empty">当前筛选下没有同步项。</p>';
  byId('count').textContent=filter==='all'?`${items.length} 项`:`${visible.length} / ${items.length} 项`;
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
  const copy=item?local(item):{manualPath:'',detectedPath:''};
  const preset=resourceIds.has(item?.id);
  const pathFields=`${preset?`<label class="field">本机目录<select name="pathMode" aria-label="本机目录来源">${options({auto:'自动识别',manual:'手动指定'},copy.manualPath?'manual':'auto')}</select></label>
    <p id="detectedPath">${text(copy.detectedPath||'未找到默认目录。本次将跳过此项，也可手动指定。')}</p>`:''}
    <div id="manualPath"><label class="field">本机目录路径<input name="path" value="${text(copy.manualPath)}" placeholder="${device==='mac'?'~/Documents/Templates':'D:\\Data\\Templates'}"></label></div>`;
  show(item?'同步项设置':'添加',`<form id="editItem"><label class="field">名称<input name="name" required value="${text(item?.name)}" ${item?'readonly':''}></label><p>${text(item?.detail||'同一个同步项在各设备上可以绑定不同目录。')}</p>${pathFields}<p>远端按同步项 ID 和相对路径保存。此处修改的目录只对本机生效。</p><p id="editError" role="status"></p><footer><button class="vane-button" data-tone="primary">${item?'保存同步项':'添加'}</button></footer></form>`);
  const form=byId('editItem');
  const {pathMode,path:pathInput}=form.elements;
  function updatePathMode(){
    const manual=!pathMode || pathMode.value==='manual';
    byId('manualPath').hidden=!manual;
    pathInput.disabled=!manual;
    pathInput.required=manual;
    if(pathMode)byId('detectedPath').hidden=manual;
    byId('editError').textContent='';
  }
  if(pathMode)pathMode.onchange=updatePathMode;
  updatePathMode();
  form.onsubmit=e=>{
    e.preventDefault();const fields=new FormData(e.target),name=fields.get('name').trim(),manualPath=(fields.get('path')||'').trim();
    if(!name||(!item&&items.some(x=>x.name===name))||(!pathInput.disabled&&!validPath(manualPath))){byId('editError').textContent='请检查名称及该设备的绝对路径。';return;}
    if(!item){item=createItem('custom-'+encodeURIComponent(name),name,'自定义文件目录',{},[['example.json',undefined,'示例内容']],false,'manual');for(const id of Object.keys(devices))if(id!==device)item.copies[id].values={};items.push(item);}
    local(item).manualPath=manualPath;
    panel.close();draw();if(after!==draw)after();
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
  if(!work.length){notice('本次没有需要应用的变更。');return;}
  applyFiles(work);schedule();draw();const pulls=work.filter(f=>f.action==='pull');
  show('同步结果',`<p>已推送 ${work.length-pulls.length} 个文件、恢复 ${pulls.length} 个文件。</p><p>跳过 ${plan.filter(f=>f.status!=='一致'&&f.action==='skip').length} 个差异。</p>${pulls.some(f=>['ai-studio','gemini-web'].includes(f.item.id))?'<p>本次示例已恢复普通配置。账号登录状态尚未验证。</p>':''}<footer><button class="vane-button" id="done">完成</button></footer>`);byId('done').onclick=()=>panel.close();
}
function preview(title='同步内容预览',mode='manual',previous) {
  const listed=items.slice();
  const draft=listed.map((item,i)=>previous?.[i] || itemRule(item));
  const restoring=mode==='restore';
  if(restoring && !previous) draft.forEach(rule=>{rule.files={};});
  const files=listed.map(filesFor);
  const groups=listed.map((item,i)=>{
    const rule=draft[i], copy=local(item);
    const lines=files[i].map((file,j)=>{
      const choice=copy.path && file.status!=='一致'
        ? `<label class="file-choice">处理方式<select data-file="${j}" aria-label="${text(item.name+' '+file.path)} 处理方式"></select></label>` : '';
      return `<div class="preview-file">
        <div class="file-identity"><strong>${text(file.path)}</strong><small>${text(file.status)}</small></div>
        <dl class="file-versions"><div><dt>本机</dt><dd>${text(file.here??'无文件')}</dd></div><div><dt>远端</dt><dd>${text(file.there??'无文件')}</dd></div></dl>
        ${choice}</div>`;
    }).join('');
    return `<section class="preview-item" data-item="${i}" aria-label="${text(item.name)}">
      <header><div class="preview-source"><label class="check"><input type="checkbox" data-pick ${rule.selected?'checked':''}><strong>${text(item.name)}</strong></label><small>${text(copy.path||'缺少路径映射，此项跳过')}</small></div>
      ${restoring?'':`<select data-direction aria-label="${text(item.name)} 同步方式">${options(strategies,rule.strategy)}</select>`}</header>
      ${!copy.path?'<button class="vane-button" data-bind>绑定本机目录</button>':(lines||'<p>两端暂无文件。</p>')}</section>`;
  }).join('');
  const toolbar=`<div class="section-head preview-toolbar"><label class="check"><input id="allItems" type="checkbox">全选</label>${restoring?'':`<label class="file-choice">统一方式<select id="batchDirection" aria-label="统一方式">${options({'':'逐项不同',...strategies},'')}</select></label>`}</div>`;
  show(title,`${toolbar}<div class="preview-items" role="region" aria-label="同步项与文件差异" tabindex="0">${groups}</div>
    <footer class="vane-options-actions"><small id="planCount" role="status"></small><div>${restoring?'':'<button class="vane-button" id="saveChoices">保存选择</button>'}<button class="vane-button" data-tone="primary" id="apply">${restoring?'确认恢复':'保存并同步'}</button></div></footer>`,true);
  const sections=[...panel.querySelectorAll('[data-item]')];
  const plan=()=>files.flatMap((entries,i)=>draft[i].selected?entries.map(file=>({...file,action:fileAction(file,mode,draft[i])})):[]);
  function update(){
    const selected=draft.filter(rule=>rule.selected);
    byId('allItems').checked=selected.length===listed.length;
    byId('allItems').indeterminate=selected.length>0 && selected.length<listed.length;
    if(!restoring){
      const batch=byId('batchDirection');
      batch.options[0].disabled=true;
      batch.disabled=!selected.length;
      batch.value=selected.length && selected.every(r=>r.strategy===selected[0].strategy)?selected[0].strategy:'';
    }
    sections.forEach((section,i)=>{
      const rule=draft[i];section.querySelector('[data-pick]').checked=rule.selected;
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
    byId('apply').disabled=!work||!!pending;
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
  sections.forEach((section,i)=>{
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
  function save(){
    const rules={...profile().rules,...Object.fromEntries(listed.map((item,i)=>[item.id,draft[i]]))};
    profile().rules=rules;
    let message='已保存预览选择。';
    try{localStorage.setItem(rulesKey+device,JSON.stringify(rules));}
    catch{message='选择已保存在本次预览中，当前浏览器无法跨刷新保存。';}
    draw();notice(message);
  }
  if(!restoring) byId('saveChoices').onclick=()=>{save();panel.close();};
  byId('apply').onclick=()=>{if(!restoring)save();runPlan(plan());};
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
function resetDemo(){if(panel.open)panel.close();for(const id of Object.keys(devices)){try{localStorage.removeItem(rulesKey+id);}catch{}}resetModel();byId('sourceFilter').value='all';syncVaneSelects(byId('sourceFilter').parentElement);notice('');draw();}
function mockState(){
  return {device,superbaInstalled:installedSpecs.has('magpie-superba'),server:profile().mockServer,canTick:profile().connected && profile().mode!=='manual' && !panel.open};
}
function setMockDevice(id){
  if(!Object.hasOwn(devices,id) || device===id)return;
  if(panel.open)panel.close();
  device=id;schedule();notice('');draw();
}

draw();
