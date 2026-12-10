const template = document.getElementById('product-template');
const productScripts = ['../Vane/preview-theme.js','preset-catalog.generated.js','device-paths.js','sync-model.js','app.js','sync-settings.js'];
const pure = window.parent !== window || new URLSearchParams(location.search).get('view') === 'product';
if (pure) {
  document.body.replaceChildren(template.content.cloneNode(true));
  for (const src of productScripts) {
    const script = document.createElement('script');
    script.async = false;
    script.src = src;
    document.head.append(script);
  }
} else {
  const workspace = document.getElementById('workspace');
  const environment = PrototypeReview.createEnvironment({viewportMode:'fixed', height:760, theme:'system', accent:'#7062D0'});
  const host = document.getElementById('review-tools');
  host.hidden = false;
  const frame = document.createElement('iframe');
  frame.title = 'Plugin Sync · 内嵌产品画布';
  document.getElementById('viewport').append(frame);
  const selector = document.createElement('select');
  selector.disabled = true;
  const actions = [ ['同步首页', null], ['WebDAV 连接设置', 'connection'], ['设备登记','tab-devices'], ['添加同步项', 'custom'], ['差异预览', 'preview'], ['CLI列表', 'tab-cli'], ['支持插件', 'tab-supported'], ['关于插件', 'tab-about'] ];
  const review = PrototypeReview.mount({
    layout:'full', product:'Plugin Sync', version:'插件数据同步', completeWindow:true,
    container:document.getElementById('review-layout'), workspace,
    viewport:document.getElementById('viewport'), frame, productRoot:doc=>doc.getElementById('product'), host, environment,
    platforms:['web'], groupOrder:['navigation','parameters','appearance','canvas','annotations','sources','object'],
    expandedGroups:['navigation','parameters','appearance'], tokens:{accent:'--accent'},
    sources:['离线交互原型。WebDAV 连接和同步差异均为示例。'],
    components:[{
      name:'操作按钮', description:'最小高度 30 px，字号 12 px。主操作使用主题色，删除使用警告色。',
      render(sample) {
        const group=document.createElement('div');
        group.className='button-line';
        for(const [label,tone] of [['立即同步','primary'],['预览差异',''],['删除','warn'],['暂不可用','']]) {
          const button=document.createElement('button');
          button.type='button'; button.className='vane-button'; button.textContent=label;
          if(tone)button.dataset.tone=tone;
          button.disabled=label==='暂不可用';
          group.append(button);
        }
        sample.append(group);
      }
    },{
      name:'设置按钮组', description:'主题与设置共用工具栏。图标按钮 30 × 30 px，图形 16 px。',
      render(sample) {
        const group=template.content.querySelector('.appbar-actions').cloneNode(true);
        const symbols=template.content.querySelector('.theme-symbols').cloneNode(true);
        sample.append(symbols);
        group.querySelector('[popover]').remove();
        group.querySelectorAll('button').forEach(button=>{
          button.removeAttribute('id'); button.removeAttribute('popovertarget');
          button.removeAttribute('aria-controls'); button.disabled=true;
        });
        sample.append(group);
      }
    }],
    renderParameters(slot,{doc}) {
      const view=doc.defaultView;
      slot.closest('details').querySelector('summary').textContent='Mock 场景';
      const fields={};
      function addSelect(key,title,choices,change){
        const label=document.createElement('label');
        label.className='pr-field'; label.textContent=title;
        const select=document.createElement('select');
        select.setAttribute('aria-label',title);
        for(const [value,name] of Object.entries(choices))select.add(new Option(name,value));
        select.onchange=()=>{change(select.value);refresh();};
        label.append(select);slot.append(label);fields[key]=select;
      }
      addSelect('device','本机环境',view.mockState().deviceNames,view.setMockDevice);
      addSelect('server','WebDAV 响应',{strong:'支持强 ETag',weak:'仅支持普通读写',deny:'拒绝访问'},view.setMockServer);
      const tick=document.createElement('button');tick.type='button';tick.textContent='触发定时检查';
      tick.onclick=()=>view.automaticCheck();slot.append(tick);
      const install=document.createElement('button');install.type='button';install.textContent='模拟安装 Superba';
      install.onclick=()=>view.mockInstallSuperba();slot.append(install);
      const hint=document.createElement('small');hint.textContent='使用示例数据，可复位当前场景。';slot.append(hint);
      function refresh(){
        const state=view.mockState();
        for(const option of fields.device.options)option.textContent=state.deviceNames[option.value];
        for(const [key,select] of Object.entries(fields))select.value=state[key];
        tick.disabled=!state.canTick;
        install.disabled=state.superbaInstalled;
        tick.title=tick.disabled?'连接 WebDAV、启用自动同步并关闭产品弹窗后可用':'';
        syncVaneSelects(slot);
      }
      mountVaneSelects(slot);refresh();
      view.addEventListener('mock-statechange',refresh);
      return ()=>view.removeEventListener('mock-statechange',refresh);
    },
    onChange() { syncVaneSelects(host); },
    reset(doc) { doc?.defaultView.resetDemo?.(); },
    ready(doc) {
      const view = doc.defaultView;
      const update = state => {
        view.setComponentTheme(state.theme);
        document.documentElement.dataset.theme = doc.documentElement.dataset.theme;
      };
      const changed = event => environment.set({theme:event.detail});
      const closed = () => { if (doc.getElementById('panel').open) return; selector.selectedIndex = 0; syncVaneSelects(host); };
      const media = view.matchMedia('(prefers-color-scheme: dark)');
      const systemChanged = () => update(environment.getState());
      update(environment.getState());
      const unsubscribe = environment.subscribe(update);
      view.addEventListener('component-themechange',changed);
      media.addEventListener('change',systemChanged);
      doc.getElementById('panel').addEventListener('close',closed);
      selector.disabled = false;
      return () => {
        unsubscribe();
        view.removeEventListener('component-themechange',changed);
        media.removeEventListener('change',systemChanged);
        doc.getElementById('panel').removeEventListener('close',closed);
      };
    },
  });
  const slots = review.getSlots();
  let autoSize = true;
  slots.canvas.addEventListener('change', () => { autoSize = false; }, true);
  const fitCanvas = () => {
    if (!autoSize) return;
    environment.set({
      width: Math.min(1100, Math.max(280, workspace.clientWidth - 32)),
    });
  };
  fitCanvas();
  new ResizeObserver(fitCanvas).observe(workspace);
  const presentation = document.createElement('p');
  presentation.className = 'canvas-presentation';
  presentation.textContent = 'Magpie 内嵌';
  slots.canvas.querySelector('[data-pr-control=platform]').closest('label').replaceWith(presentation);
  const label = document.createElement('label');
  label.className = 'pr-field'; label.textContent = '预览流程'; label.append(selector);
  selector.setAttribute('aria-label', '预览流程');
  for (const [name] of actions) selector.add(new Option(name,name));
  selector.onchange = () => {
    const action = actions.find(([name])=>name === selector.value)[1];
    if (action) frame.contentDocument.getElementById(action).click();
    else frame.contentDocument.getElementById('panel').close();
  };
  const link=document.createElement('a');
  link.href='?view=product'; link.target='_blank'; link.rel='noopener'; link.textContent='在新窗口打开纯产品预览';
  slots.navigation.append(label,link);
  mountVaneSelects(host);
  // srcdoc keeps file:// previews accessible to the review shell without a local server.
  const styles = [...document.querySelectorAll('[data-product-style]')].map(link=>link.outerHTML).join('');
  const scripts = ['../Vane/vane-select.js', ...productScripts].map(src=>`<script defer src="${src}"></script>`).join('');
  frame.srcdoc = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Plugin Sync</title>${styles}${scripts}</head><body>${template.innerHTML}</body></html>`;
}
