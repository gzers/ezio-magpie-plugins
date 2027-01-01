'use strict';
window.startKcs = async function (workspace) {
  const { caption, text } = KcsCopy;
  const fieldHelp = (k, label) => caption(KcsCatalog.fields[k].key, label);
  const settingsView = modal;
  // Model IDs are scoped by the exact provider, including case and any embedded prefix.
  const $ = el,
    dialog = $('model-editor'),
    fields = $('model-fields'),
    footer = $('model-footer');
  // Keep the rail and batch controls clear of the header when its tabs wrap.
  const header = document.querySelector('.appbar');
  // Auto-collapse never replaces a user's desktop preference.
  const railToggle = $('channel-rail-toggle');
  // WebKit excludes classic scrollbars from media queries in embedded pages.
  // Use the whole iframe width so opening a modal cannot flip the rail state.
  const narrow = () => window.innerWidth < 640;
  const drawer = $('channel-drawer');
  const drawerTrigger = $('vendor-compact');
  const channelRail = $('model-sidebar');
  function closeChannels() {
    if (!drawer.open) return;
    drawer.close();
    drawerTrigger.focus({ preventScroll: true });
    drawerTrigger.setAttribute('aria-expanded', 'false');
    if (drawer.contains($('model-message'))) $('model-page').before($('model-message'));
  }
  drawerTrigger.onclick = () => {
    if (scope && !channelRail.querySelector('[data-active=true]')) {
      $('vendor-search').value = '';
      sidebar();
    }
    drawer.showModal();
    $('close-channels').focus({ preventScroll: true });
    drawerTrigger.setAttribute('aria-expanded', 'true');
    const active = channelRail.querySelector('[data-active=true] .vendor-choice');
    active?.scrollIntoView({ block: 'nearest' });
  };
  $('close-channels').onclick = closeChannels;
  drawer.oncancel = (event) => {
    event.preventDefault();
    closeChannels();
  };
  drawer.onclick = (event) => {
    if (event.target === drawer && event.clientX >= drawer.getBoundingClientRect().right) closeChannels();
  };
  let railCollapsed = data.railCollapsed === true;
  function updateRail() {
    const compact = narrow() || railCollapsed;
    if (!compact || !$('template-page').hidden) closeChannels();
    if (compact && !drawer.contains(channelRail)) drawer.append(channelRail);
    if (!compact && drawer.contains(channelRail)) drawer.after(channelRail);
    $('model-page').toggleAttribute('data-compact', compact);
    railToggle.hidden = narrow() || !$('template-page').hidden;
    railToggle.setAttribute('aria-expanded', String(!compact));
    railToggle.title = compact ? '展开渠道栏' : '收起渠道栏';
    railToggle.setAttribute('aria-label', railToggle.title);
  }
  railToggle.onclick = async () => {
    if (railToggle.disabled || narrow()) return;
    railCollapsed = !railCollapsed;
    updateRail();
    railToggle.disabled = true;
    try {
      await api('update', { action: 'rail', collapsed: railCollapsed });
    } catch {
      uiNotifications.show(document.body, '渠道栏布局仅在本页生效，未能保存到本机。', { tone: 'warning' });
    } finally {
      railToggle.disabled = false;
    }
  };
  window.addEventListener('resize', updateRail);
  updateRail();
  const scrollPane = $('channel-workspace');
  const tools = $('model-tools');
  const table = $('model-table');
  const columnLabels = $('model-labels');
  const backToChannel = $('to-channel');
  const offsetsObserver = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--kcs-header', header.offsetHeight + 'px');
    document.documentElement.style.setProperty('--kcs-batch', $('selection-bar').offsetHeight + 'px');
    if (!scrollPane.clientHeight) return;
    scrollPane.style.setProperty('--table-head', tools.getBoundingClientRect().height + 'px');
    scrollPane.style.setProperty('--column-height', columnLabels.getBoundingClientRect().height + 'px');
    scrollPane.toggleAttribute('data-short', scrollPane.clientHeight < tools.offsetHeight + 104);
    updateDock();
  });
  for (const target of [header, scrollPane, tools, columnLabels]) offsetsObserver.observe(target);
  const pinEdge = () => scrollPane.getBoundingClientRect().top;
  function updateDock() {
    const pinned = scrollPane.scrollTop > 0 && table.getBoundingClientRect().top <= pinEdge() + 1;
    table.toggleAttribute('data-pinned', pinned);
  }
  backToChannel.onclick = () => {
    scrollPane.scrollTop = 0;
    $('provider-title').focus({ preventScroll: true });
  };
  scrollPane.addEventListener(
    'scroll',
    () => {
      updateDock();
      for (const popup of scrollPane.querySelectorAll(':popover-open')) popup.hidePopover();
    },
    { passive: true },
  );
  const updateHeader = () => header.toggleAttribute('data-raised', window.scrollY > 0);
  window.addEventListener('scroll', updateHeader, { passive: true });
  updateHeader();
  const esc = (v) =>
    String(v).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const button = (label, id, primary = false) =>
    `<button type="button" class="vane-button" ${primary ? 'data-tone="primary"' : ''} id="${id}">${label}</button>`;
  const input = (id, name, val = '', type = 'text') =>
    `<input class="vane-input" aria-label="${name}" id="${id}" type="${type}" value="${esc(val)}" ${type === 'number' ? 'min="0" step="any"' : ''}>`;
  const options = (pairs, v) =>
    pairs
      .map(([k, n]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(n)}</option>`)
      .join('');
  const select = (id, label, pairs, v, disabled = false) =>
    `<select id="${id}" aria-label="${label}" ${disabled ? 'disabled' : ''}>${options(pairs, v)}</select>`;
  const row = (title, help, control) =>
    `<div class="vane-setting-row"><span><strong>${esc(title)}</strong>${help ? `<small>${esc(help)}</small>` : ''}</span>${control}</div>`;
  const flag = (id, text, checked = false) =>
    `<label class="model-flag"><input type="checkbox" id="${id}" ${checked ? 'checked' : ''}>${esc(text)}</label>`;
  const vendors = workspace.channels,
    initialVendors = [...vendors].sort((a, b) => a.position - b.position),
    vendor = (id) => vendors.find((v) => v.id === id);
  const overrides = new Map(workspace.icons),
    models = workspace.models,
    selections = new Set(),
    levels = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'];
  const knownIcon = (key) => {
    const entry = iconsByKey.get(key);
    return entry && entry.group !== 'agent' ? iconFile(entry) : null;
  };
  const usable = (f) =>
    f?.startsWith('data:image/') || iconEntries.some((x) => x.file === f) || f === 'icons/kcs.svg';
  function autoIcon(id) {
    const v = vendor(id),
      binding = v.vane?.startsWith('data:image/') ? v.vane : knownIcon(v.vane);
    if (binding) return { file: binding, source: 'Vane 渠道绑定' };
    const channel = knownIcon('provider:' + v.icon);
    if (channel) return { file: channel, source: 'Magpie 渠道图标' };
    const entry = iconsByKey.get('provider:' + id) || iconIdentities.get('provider:' + normalizeIconName(v.name));
    if (entry) return { file: iconFile(entry), source: '公共图标库' };
    if (data.channels.find((p) => p.id === id)?.krill) return { file: 'icons/kcs.svg', source: '内置渠道图标' };
    return { file: knownIcon('generic:gateway'), source: '通用图标' };
  }
  const vendorOptions = () => vendors.map((v) => [v.id, v.name]);
  const iconUrl = (f) => (f.startsWith('data:image/') || f === 'icons/kcs.svg' ? f : glyphSrc(f));
  const img = (v, size = 20) => `<img alt="" width="${size}" height="${size}" src="${esc(iconUrl(iconFile(v)))}">`;
  const full = (m) => m.vendor + '/' + m.id;
  function mapIcons() {
    for (const v of vendors) v.file = usable(overrides.get(v.id)) ? overrides.get(v.id) : autoIcon(v.id).file;
  }
  mapIcons();
  window.kcsIcon = (id) => vendor(id) && iconUrl(vendor(id).file);
  const labels = {
    name: '显示名称',
    api: '请求协议',
    state: '使用状态',
    context: '上下文',
    output: '最大输出',
    vision: '图片输入',
    effort: '推理强度',

    fast: 'Fast',
    ultra: 'Ultrafast',
    tier: 'Magpie 默认速度',
    requestTier: 'Quill 请求速度',
    priceIn: '输入单价',
    priceOut: '输出单价',
    priceRead: '缓存读取',
    priceWrite: '缓存写入',
  };
  const limits = {
    context: 1048576,
    output: 65536,
    vision: '支持',
    effort: 'low,medium,high,xhigh',
    defaultEffort: '跟随模型',
    api: 'Responses',
    tier: '标准',
    requestTier: '关闭',
    state: '可见',
    priceIn: '',
    priceOut: '',
    priceRead: '',
    priceWrite: '',
  };
  const initialModels = [...models].sort((a, b) => a.position - b.position);
  const templates = [];
  const inherited = (m) => KcsRules.inherited(m);
  const current = (m) => ({ ...inherited(m), ...m.overrides });
  const tokens = (n) =>
    !n ? '' : n % 1048576 === 0 ? n / 1048576 + 'M' : n % 1024 === 0 ? n / 1024 + 'K' : n.toLocaleString('en-US');
  const stateLabel = (key, value) => (key === 'state' && value === '可见' ? '启用' : value);
  const fmt = (key, v) =>
    key === 'state'
      ? stateLabel(key, v)
      : typeof v === 'boolean'
        ? v
          ? '提供'
          : '不提供'
        : ['context', 'output'].includes(key)
          ? tokens(v)
          : v === ''
            ? '未提供'
            : key === 'effort'
              ? v.split(',').join(' / ')
              : v;
  let scope = '',
    canDeclare = false,
    undo,
    activeTemplate,
    dialogBack;
  const visibility = createVisibility({
    flush,
    writable: workspace.writable,
    api,
    reasonText: (e) => reason(e),
    models,
    current,
    vendor,
    render,
    notice,
    esc,
  });
  function returnToList() {
    const position = window.scrollY;
    if (dialog.open) {
      silentClose.add(dialog);
      dialog.close();
    }
    if (settingsView.open) {
      silentClose.add(settingsView);
      modal.close();
    }
    $('model-message').hidden = true;
    render();
    window.scrollTo(0, position);
  }
  let messageTimer;
  function notice(text, reverse, editedRow) {
    persist();
    const box = $('model-message');
    if (drawer.open && !drawer.contains(box)) channelRail.append(box);
    undo = reverse;
    box.hidden = false;
    box.classList.toggle('inline-feedback', Boolean(editedRow));
    const message = document.createElement('span');
    message.textContent = text;
    message.title = text;
    box.replaceChildren(message);
    box.classList.toggle(
      'above-table',
      Boolean(editedRow && editedRow.getBoundingClientRect().bottom > innerHeight / 2),
    );
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => {
      if (!box.matches(':focus-within,:hover')) box.hidden = true;
    }, 15000);
    const dismiss = document.createElement('button');
    dismiss.className = 'vane-button vane-button-icon';
    dismiss.setAttribute('aria-label', '关闭提示');
    dismiss.textContent = '×';
    dismiss.onclick = () => {
      box.hidden = true;
    };
    box.append(dismiss);
    if (undo) {
      box.insertAdjacentHTML('beforeend', button('撤销', 'model-undo'));
      $('model-undo').onclick = () => {
        const task = undo();
        if (task?.then) return;
        render();

        notice('已撤销本次更改。', null, editedRow);
      };
    }
  }
  $('model-rows').addEventListener('focusin', (event) => {
    const box = $('model-message');
    if (box.hidden || !box.classList.contains('inline-feedback')) return;
    const pos = event.target.getBoundingClientRect();
    if (pos.bottom > innerHeight - 90) box.classList.add('above-table');
    if (pos.top < 90) box.classList.remove('above-table');
  });
  function open(title, html, actions = '', back) {
    dialogBack = back;
    $('model-editor-title').textContent = title;
    fields.innerHTML = html;
    footer.innerHTML = actions;
    footer.hidden = !actions;
    $('model-error').hidden = true;
    $('model-error').classList.remove('success');
    mountVaneSelects(fields);
    fields.scrollTop = 0;
    if (!dialog.open) dialog.showModal();
    $('model-close').focus({ preventScroll: true });
  }
  function error(msg) {
    $('model-error').classList.remove('success');
    $('model-error').textContent = msg;
    $('model-error').hidden = false;
  }
  function cancel() {
    if (dialogBack) dialogBack();
    else dialog.close();
  }
  $('model-close').onclick = cancel;
  dialog.oncancel = (e) => {
    e.preventDefault();
    cancel();
  };
  const report = () => {};
  function resetFilter(id = '') {
    scrollPane.scrollTop = 0;
    scope = id;
    $('model-search').value = '';
    $('model-filter').value = 'all';
    $('vendor-search').value = '';
    syncVaneSelects($('model-filters'));
    render();
  }
  function list() {
    const term = $('model-search').value.trim().toLowerCase(),
      f = $('model-filter').value;
    return models.filter((m) => {
      const a = current(m);
      return (
        visibility.included(m) &&
        (!scope || scope === m.vendor) &&
        [full(m), a.name, vendor(m.vendor).name].some((s) => s.toLowerCase().includes(term)) &&
        {
          all: true,
          custom: Object.keys(m.overrides).length,
          enhanced: a.requestTier !== '关闭',
          fast: a.fast,
          ultra: a.ultra,
          shown: visibility.result(m) === 'shown',
          hidden: ['hidden', 'channel'].includes(visibility.result(m)),
          manual: visibility.result(m) === 'hidden',
          channel: visibility.result(m) === 'channel',
          off: a.state === '禁用',
        }[f]
      );
    });
  }
  const fixedChannelMark =
    '<span class="vendor-pin" aria-hidden="true" title="全部渠道固定在首行"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h10M9 3l-1 8-3 3v1h14v-1l-3-3-1-8M12 15v6"/></svg></span>';
  function sidebar() {
    const q = $('vendor-search').value.trim().toLowerCase();
    const all = [['', '全部渠道'], ...vendorOptions()];
    const subset = all.filter(([id, n]) => !id || n.toLowerCase().includes(q));
    $('vendor-total').textContent = q ? subset.length - 1 + ' / ' + vendors.length : vendors.length;
    const oldScroll = $('vendor-list').scrollTop;
    $('vendor-list').innerHTML =
      subset
        .map(
          ([id, name]) =>
            `<div class="vendor-line" data-active="${id === scope}">${id ? `<span class="vendor-icon" aria-hidden="true">${img(vendor(id), 22)}</span>` : '<span class="vendor-grid" aria-hidden="true"><i></i><i></i><i></i><i></i></span>'}<button class="vendor-choice" aria-pressed="${id === scope}" title="${esc(name)}"><span class="vendor-name">${esc(name)}</span>${id ? '' : visibility.rail(id)}</button>${id ? visibility.rail(id) : ''}${id ? grip(name) : fixedChannelMark}</div>`,
        )
        .join('') + (subset.length === 1 ? '<p class="model-hint">没有匹配的渠道</p>' : '');
    Array.from($('vendor-list').querySelectorAll('.vendor-line')).forEach((r, i) => {
      const id = subset[i][0];
      if (id) visibility.connectRail(r.querySelector('.visibility-rail'), id);
      r.onclick = (event) => {
        if (!event.target.closest('.order-grip,.visibility-rail')) focusChannel(id);
      };
    });
    const rail = $('vendor-list');
    directOrder(
      rail,
      vendors,
      [...rail.querySelectorAll('.vendor-line')].slice(1),
      subset.slice(1).map(([id]) => vendor(id)),
      rail,
    );
    rail.scrollTop = oldScroll;
    const summary = visibility.summary(scope);
    const count = ['unknown', 'stopped', 'empty', 'locked'].includes(summary.status)
      ? summary.title
      : summary.ratio;
    const name = scope ? vendor(scope).name : '全部渠道';
    const client = $('visibility-client').value;
    $('current-channel-icon').innerHTML = scope ? img(vendor(scope), 18) : '';
    $('current-channel').textContent = name;
    $('current-ratio').textContent = count;
    $('current-client').textContent = client;
    const status = count === summary.title ? count : summary.title + ' ' + count;
    drawerTrigger.title = '切换渠道 · ' + name + ' · ' + status + ' · ' + client;
    drawerTrigger.setAttribute('aria-label', drawerTrigger.title);
  }
  const details = $('channel-page');
  function focusChannel(id, tool = 'general') {
    closeChannels();
    scope = id;
    render();
    if (scope) channelOptions.show(tool);
    const active = $('vendor-list').querySelector('[data-active=true] .vendor-choice');
    if (active && active.offsetWidth) active.focus({ preventScroll: true });
    scrollPane.scrollTop = 0;
    report(currentScene());
  }
  function reveal(id, tool, focus = true) {
    scope = id;
    render();
    channelOptions.show(tool);
    scrollPane.scrollTop = 0;
    if (focus) $('provider-title').focus({ preventScroll: true });
  }
  window.kcsChannelModels = (id) =>
    models
      .filter(
        (m) =>
          m.vendor === id &&
          visibility.included(m) &&
          visibility.reason(id) !== 'stopped' &&
          current(m).state !== '禁用',
      )
      .map((m) => ({
        id: m.id,
        name: current(m).name,
        hidden: ['hidden', 'channel'].includes(visibility.result(m)),
      }));
  const channelOptions = {
    get id() {
      return selected;
    },
    show(tool) {
      if (scope && tool !== 'general') expand($('channel-' + tool), true);
    },
  };
  function refreshProfile() {
    if (!scope) return;
    visibility.channel(scope);
    $('provider-icon').src = window.kcsIcon(scope);
    $('restore-channel-icon').hidden = !overrides.has(scope);
    $('change-channel-icon').title =
      '图标来源 · ' + (overrides.has(scope) ? 'Quill 单独设置' : autoIcon(scope).source);
  }
  window.kcsFocus = (id, tool) => {
    closeChannels();
    switchWorkspace('models');
    resetFilter(id);
    channelOptions.show(tool);
  };
  window.syncChannelChecks = () => refreshProfile();
  window.selectChannel = (id) => choose(id);
  window.channelSummary = (id) => {
    const p = data.channels.find((x) => x.id === id);
    return {
      line: p?.host || '',
      setting: p?.native ? '原生压缩' : 'Magpie 摘要',
      status: p?.off
        ? ['已停用', 'warn']
        : p?.result?.read
          ? ['续聊通过', 'good']
          : p?.result?.error
            ? ['验证失败', 'bad']
            : ['未验证', ''],
      test: p?.result?.error || '',
    };
  };
  window.channelRestrictions = (id) => data.restrictions.filter((x) => x.provider === id).length;
  $('change-channel-icon').onclick = () => icons(scope);
  $('restore-channel-icon').onclick = () => bindIcon(scope, null);

  $('sort-models').onclick = () => orderDialog(false);
  $('sort-channels').onclick = () => orderDialog(true);
  function syncBands() {
    refreshProfile();
    if (scope) return;
    for (const id of vendors.map((v) => v.id)) {
      const group = $('group-' + id);
      if (!group?.querySelector('.channel-band')) continue;
      const info = window.channelSummary(id),
        count = window.channelRestrictions(id),
        status = group.querySelector('.line-status');
      status.textContent = info.status[0];
      status.title = info.test;
      status.dataset.tone = info.status[1];
      const summary = visibility.summary(id);
      const badge = group.querySelector('.band-count');
      badge.textContent = summary.title + ' ' + summary.ratio;
      badge.dataset.status = summary.status;
      badge.closest('.channel-band').classList.toggle('visibility-muted', summary.muted);
      badge.title = summary.description;
      group.querySelector('.line-caption').textContent = info.line + ' · ' + info.setting;
      const b = group.querySelector('[data-expand=restricted]');
      b.textContent = count ? '受限对话 ' + count : '受限对话';
      b.dataset.warn = !!count;
    }
  }
  window.addEventListener('kcs-status', syncBands);

  // Reuse the controls across table refreshes so each shared select is mounted only once.
  const rowViews = new WeakMap();
  let rowSeq = 0;
  function parseLimit(text) {
    const match = /^(\d+)([km]?)$/i.exec(text.trim());
    if (!match) return null;
    const value = Number(match[1]) * ({ k: 1024, m: 1048576 }[match[2].toLowerCase()] || 1);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  const fieldTip = $('field-tip');
  const defaultTip = () => `眼睛控制 ${visibility.client()} 列表，更多操作中可全局禁用`;
  $('model-rows').addEventListener('focusin', ({ target }) => {
    if (target.matches('.visibility-eye')) fieldTip.textContent = target.title;
    if (target.matches('input.inline-text')) fieldTip.textContent = target.getAttribute('aria-description');
  });
  $('model-rows').addEventListener('focusout', () => {
    fieldTip.textContent = defaultTip();
  });
  function modelRow(m) {
    const cached = rowViews.get(m);
    if (cached) {
      cached.sync();
      return cached.row;
    }
    const row = document.createElement('div'),
      id = 'inline-' + ++rowSeq,
      ref = esc(full(m));
    const q = (s) => row.querySelector(s);
    row.className = 'model-line';
    const field = (k) =>
      `<input type="text" spellcheck="false" autocomplete="off" class="vane-input inline-text" data-key="${k}" aria-label="${labels[k]} · ${ref}">`;
    const menu = (k) =>
      `<div class="inline-cell model-${k}" data-label="${labels[k]}"><select data-key="${k}" aria-label="${k === 'tier' ? '速度选择' : labels[k]} · ${ref}"></select></div>`;
    row.innerHTML = `<input type="checkbox" aria-label="选择 ${ref}" class="pick-model">${grip(full(m))}
      <div class="model-name">${field('name')}<button type="button" class="id-trigger" popovertarget="${id}-ref" aria-label="查看模型 ID · ${ref}"><small>${esc(m.id)}</small><span class="id-short" aria-hidden="true">ID</span></button><div popover="auto" class="vane-select-menu id-bubble" id="${id}-ref"><strong>${esc(vendor(m.vendor).name)} · 模型 ID</strong><code>${esc(m.id)}</code><button type="button" class="vane-button inspect-link"></button></div></div>
      <div class="inline-cell model-context" data-label="上下文">${field('context')}</div>
      <div class="inline-cell model-output" data-label="最大输出">${field('output')}</div>
      <div class="inline-cell model-effort" data-label="推理档位"><span class="vane-select"><button class="vane-select-trigger" type="button" popovertarget="${id}" aria-controls="${id}" aria-expanded="false"><span></span></button>
      <div id="${id}" popover="auto" class="vane-select-menu inline-efforts" role="group" aria-label="推理档位 · ${ref}">${levels.map((l) => `<label class="model-flag"><input type="checkbox" value="${l}">${l}</label>`).join('')}<button type="button" class="inherit-effort">恢复继承</button></div></span></div>
      ${menu('tier')}<div class="inline-cell model-visibility" data-label="状态"><button class="vane-button visibility-eye" data-row-action type="button"></button></div>
      <div class="inline-actions"><button type="button" class="tiers vane-button vane-button-icon" data-row-action title="速度诊断" aria-label="速度诊断 · ${ref}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5m0 14h16M8 15v-4m5 4V6m5 9V9"/></svg></button><button type="button" class="inline-more vane-button vane-button-icon" data-row-action title="更多操作" popovertarget="${id}-menu" aria-expanded="false" aria-controls="${id}-menu" aria-label="更多操作 · ${ref}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.2M12 12h.2M19 12h.2" stroke-width="3.5"/></svg></button></div>
      <div popover="auto" id="${id}-menu" class="vane-select-menu model-actions-menu" role="group" aria-label="更多操作 · ${ref}">
        <button type="button" class="edit-model">编辑设置</button>
        <button type="button" class="menu-diagnosis">速度诊断</button>
        <button type="button" class="model-template">存为模板</button>
        <button type="button" class="model-power"><strong></strong><small>影响所有客户端</small></button>
      </div>`;
    mountVaneSelects(row);
    const pop = q('.inline-efforts'),
      effort = q('.model-effort button'),
      pick = q('.pick-model');
    const keyEl = (k) => q('[data-key="' + k + '"]');
    const eye = q('.visibility-eye'),
      more = q('.inline-more'),
      actions = q('.model-actions-menu'),
      power = q('.model-power');
    function togglePower() {
      if (visibility.powerBlock(m)) return notice(visibility.powerBlock(m), null, row);
      const state = current(m).state === '禁用' ? '可见' : '禁用';
      apply('state', state === inherited(m).state ? undefined : state);
      const target = eye.isConnected ? eye : $('model-filters').querySelector('.vane-select-trigger');
      target?.focus({ preventScroll: true });
    }
    function sync() {
      const a = current(m);
      row.dataset.picked = pick.checked = selections.has(m);
      visibility.row(m, eye, togglePower);
      power.dataset.action = a.state === '禁用' ? 'enable' : 'disable';
      power.querySelector('strong').textContent = a.state === '禁用' ? '启用模型' : '禁用模型';
      power.disabled = Boolean(visibility.powerBlock(m));
      power.title = visibility.powerBlock(m) || '全局启停 · 保留各客户端的列表选择';
      q('.inspect-link').textContent =
        '模板关联 · ' + (m.binding ? m.binding.name + ' v' + m.binding.rev : '未关联') + ' ›';
      q('.id-trigger').title = m.id + (m.binding ? ' · 模板 ' + m.binding.name : ' · 查看模板关联');
      q('.id-trigger').dataset.custom = Boolean(Object.keys(m.overrides).length);
      for (const k of ['name', 'context', 'output', 'tier', 'effort']) {
        const control = k === 'effort' ? effort : keyEl(k);
        const custom = Object.hasOwn(m.overrides, k) || (k === 'tier' && Object.hasOwn(m.overrides, 'requestTier'));
        control.parentElement.dataset.custom = custom;
        const source = (custom ? '已自定义 · ' : '') + KcsRules.source(m, k) + ' · ' + fmt(k, inherited(m)[k]);
        if (k === 'effort') {
          const active = a.effort.split(',').filter(Boolean);
          effort.querySelector('span').textContent = active.length ? active.length + ' 档' : '未知';
          effort.title = active.join(' / ') + ' · ' + source;
          effort.setAttribute('aria-label', '推理档位 · ' + full(m) + ' · ' + active.join(', '));
          for (const box of pop.querySelectorAll('input')) {
            box.checked = active.includes(box.value);
            box.disabled = box.checked && active.length === 1;
          }
          q('.inherit-effort').disabled = !custom;
        } else if (k === 'tier') {
          const allowed = menus[k]
            .filter((v) => v !== 'Fast' || a.fast)
            .filter((v) => v !== 'Ultrafast' || a.ultra);
          if (!allowed.includes(a[k])) allowed.push(a[k]);
          const active = a.requestTier !== '关闭';
          const eligible =
            m.requestEligible && !m.tierStale && a.state !== '禁用' && ['Responses', '未知'].includes(a.api);
          control.innerHTML =
            '<optgroup label="Magpie 默认速度">' +
            options(
              allowed.map((v) => [v, v]),
              active ? '' : a.tier,
            ) +
            '</optgroup>' +
            (eligible || active
              ? '<optgroup label="Quill · 可能额外计费">' +
                options(
                  (eligible ? ['Fast', 'Ultrafast'] : [a.requestTier]).map((v) => ['kcs:' + v, v]),
                  'kcs:' + a.requestTier,
                ) +
                '</optgroup>'
              : '') +
            (custom ? '<option value="inherit">恢复继承</option>' : '');
          control.setAttribute('aria-label', (active ? 'Quill 请求速度' : 'Magpie 默认速度') + ' · ' + full(m));
          control.parentElement.title = active
            ? 'Quill 请求速度 · ' +
              a.requestTier +
              ' · ' +
              (m.tierStale
                ? '地址改变，规则已暂停'
                : m.tierBlock ||
                  (Object.hasOwn(m.overrides, 'requestTier') ? '手动设置' : KcsRules.source(m, 'requestTier')))
            : source + ' · 加速可能额外计费';
          q('.model-tier').dataset.kcs = active;
          q('.model-tier').dataset.label = active ? 'Quill 请求速度' : '默认速度';
        } else {
          control.value = k === 'name' ? a.name : tokens(a[k]).replaceAll(',', '');
          if (k === 'name') control.title = a.name;
          control.setAttribute(
            'aria-description',
            source + ' · 清空恢复继承' + (k === 'name' ? '' : ' · 可输入整数、512K 或 1M'),
          );
          control.removeAttribute('aria-invalid');
        }
      }
      for (const control of row.querySelectorAll('[data-key], .inline-more,.model-effort button')) {
        control.disabled = !!m.disabled || !workspace.writable;
        if (control.tagName === 'INPUT') control.placeholder = '未知';
      }
      syncVaneSelects(row);
    }
    function apply(key, value) {
      const before = m.overrides,
        next = { ...before };
      if (key === 'tier') {
        if (value === undefined) {
          delete next.tier;
          delete next.requestTier;
        } else if (value.startsWith('kcs:')) {
          if (current(m).tier !== '标准') {
            sync();
            notice('请先把 Magpie 默认速度改为标准，再选择 Quill 请求速度。');
            return;
          }
          next.requestTier = value.slice(4);
        } else {
          if (inherited(m).requestTier !== '关闭') next.requestTier = '关闭';
          else delete next.requestTier;
          if (value === '标准' && inherited(m).tier === '标准') delete next.tier;
          else next.tier = value;
        }
      } else if (value === undefined) delete next[key];
      else next[key] = value;
      if (before[key] === next[key] && before.requestTier === next.requestTier) {
        sync();
        return;
      }
      const a = { ...inherited(m), ...next };
      if (KcsRules.issue(a)) {
        sync();
        notice(KcsRules.issue(a) + '，已保留原值。');
        return;
      }
      m.overrides = next;
      sync();
      if (scope === m.vendor && (key === 'name' || key === 'state')) {
        window.syncChannelChecks(scope);
        refreshProfile();
      }
      const suffix = key === 'tier' && a.tier !== '标准' ? ' · 加速可能额外计费' : '';
      const change = value === undefined ? '已恢复默认' : key === 'name' ? '已更新' : fmt(key, value);
      notice(
        key === 'state'
          ? a.name + (a.state === '禁用' ? ' 已全局禁用，影响所有客户端' : ' 已全局启用，保留各客户端的列表选择')
          : key === 'tier' && a.requestTier !== '关闭'
            ? 'Quill 请求速度 · ' + a.requestTier + ' · 上游可能额外计费，实际档位请看速度诊断'
            : labels[key] + ' ' + change + suffix,
        () => {
          m.overrides = before;
        },
        row,
      );
      if (key === 'state' || !list().includes(m)) render();
    }
    for (const k of ['name', 'context', 'output']) {
      const ctrl = keyEl(k);
      const validate = () => {
        const raw = ctrl.value.trim(),
          value = !raw ? undefined : k === 'name' ? raw : parseLimit(raw);
        const a = current(m),
          n = value ?? inherited(m)[k];
        const issue =
          value === null
            ? '请输入正整数或 512K、1M 这样的长度。'
            : (k === 'context' && n > 0 && n < a.output) || (k === 'output' && a.context > 0 && n > a.context)
              ? KcsCatalog.errors.output
              : '';
        ctrl.setAttribute('aria-invalid', String(!!issue));
        ctrl.setCustomValidity(issue);
        return { issue, value };
      };
      ctrl.oninput = validate;
      ctrl.onfocus = () => ctrl.select();
      ctrl.onkeydown = (e) => {
        if (e.isComposing) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          sync();
          ctrl.setCustomValidity('');
          ctrl.blur();
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (validate().issue) ctrl.reportValidity();
          else ctrl.blur();
        }
      };
      ctrl.onblur = () => {
        const { issue, value } = validate();
        ctrl.setCustomValidity('');
        if (issue) {
          sync();
          notice(issue + ' 已保留原值。', null, row);
          return;
        }
        if (value === current(m)[k]) sync();
        else apply(k, value);
      };
    }
    keyEl('tier').onchange = (e) => apply('tier', e.target.value === 'inherit' ? undefined : e.target.value);
    function anchorPopup(trigger, pop) {
      function position() {
        const rect = trigger.getBoundingClientRect();
        const left = pop === actions ? rect.right - pop.offsetWidth : rect.left;
        pop.style.left = Math.max(6, Math.min(left, innerWidth - pop.offsetWidth - 6)) + 'px';
        pop.style.top =
          (innerHeight - rect.bottom > pop.offsetHeight + 6
            ? rect.bottom + 4
            : Math.max(6, rect.top - pop.offsetHeight - 4)) + 'px';
      }
      pop.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          pop.hidePopover();
          trigger.focus({ preventScroll: true });
        }
      });
      pop.ontoggle = () => {
        const open = pop.matches(':popover-open');
        trigger.setAttribute('aria-expanded', String(open));
        if (open) {
          position();
          window.addEventListener('resize', position);
        } else {
          window.removeEventListener('resize', position);
        }
      };
    }
    anchorPopup(effort, pop);
    anchorPopup(q('.id-trigger'), q('.id-bubble'));
    pop.onchange = () => apply('effort', [...pop.querySelectorAll('input:checked')].map((i) => i.value).join(','));
    q('.inherit-effort').onclick = () => {
      pop.hidePopover();
      apply('effort', undefined);
      effort.focus({ preventScroll: true });
    };
    pick.onchange = () => {
      selections[pick.checked ? 'add' : 'delete'](m);
      render();
      pick.focus({ preventScroll: true });
      const covered = columnLabels.getBoundingClientRect().bottom - row.getBoundingClientRect().top;
      if (covered > 0) scrollPane.scrollTop -= Math.ceil(covered);
    };
    function showDiagnosis() {
      diagModel = m;
      diagnose();
      report('diagnosis');
    }
    q('.tiers').onclick = showDiagnosis;
    q('.inspect-link').onclick = () => {
      q('.id-bubble').hidePopover();
      editor.inspect(m);
    };
    anchorPopup(more, actions);
    actions.addEventListener('toggle', () => {
      if (actions.matches(':popover-open')) q('.edit-model').focus({ preventScroll: true });
    });
    actions.onclick = (event) => {
      const action = event.target.closest('button');
      if (!action || action.disabled) return;
      actions.hidePopover();
      if (action === power) return togglePower();
      if (action.matches('.menu-diagnosis')) return showDiagnosis();
      if (action.matches('.model-template')) {
        const patch = reusable(m);
        return edit([], { name: current(m).name + ' · ' + tokens(patch.context), patch }, () => {
          dialog.close();
          notice('模板已保存。', null, row);
        });
      }
      edit([m]);
    };
    rowViews.set(m, { row, sync, apply });
    sync();
    return row;
  }

  function render() {
    const scrollTop = scrollPane.scrollTop;
    $('new-model').disabled = !vendors.some((v) => v.add && (!scope || scope === v.id)) || !workspace.writable;
    sidebar();
    fieldTip.textContent = defaultTip();
    drawTemplates();
    const visible = list(),
      n = selections.size,
      selected = visible.filter((m) => selections.has(m)).length;
    const shown = vendors
      .map((v) => [v, visible.filter((m) => m.vendor === v.id)])
      .filter(([, rows]) => rows.length);
    const opening = details.hidden || channelOptions.id !== scope;
    details.hidden = !scope;
    if (scope) {
      if (opening) {
        window.selectChannel(scope);
        channelOptions.show('general');
      } else window.syncChannelChecks(scope);
    }
    editor.matchStatus(visible);
    const title = $('work-title');
    title.textContent = scope ? '模型' : '全部模型';
    if (scope) {
      const prefix = document.createElement('span');
      prefix.textContent = vendor(scope).name + ' · ';
      title.prepend(prefix);
    }
    title.title = title.textContent;
    backToChannel.hidden = !scope;

    $('work-count').textContent = (scope ? '' : shown.length + ' 个渠道 · ') + visible.length + ' 个模型';
    $('selection-bar').hidden = !n && !activeTemplate;
    $('batch').hidden = !!activeTemplate || !n;
    $('use-template').textContent = activeTemplate ? '预览差异' : '套用模板';
    $('use-template').disabled = !n;
    const skipped = visibility.batch(selections, visible, Boolean(activeTemplate));
    $('model-summary').innerHTML =
      (activeTemplate ? `<strong>${esc(activeTemplate.name)}</strong>` : '') +
      `<span>${n ? `已选 ${n} 个模型${n > selected ? `（含筛选外 ${n - selected} 项）` : ''}` : '请勾选目标模型'}</span>` +
      (skipped
        ? `<small title="只读、未读回、随渠道隐藏或停用的模型不参与批量显隐">显隐跳过 ${skipped} 项</small>`
        : '') +
      button(activeTemplate ? '退出套用' : '清空', 'clear-selected');
    $('clear-selected').onclick = () => {
      selections.clear();
      activeTemplate = null;
      render();
      report(currentScene());
    };
    const root = $('model-rows');
    columnLabels.hidden = !visible.length;
    if (columnLabels.hidden) columnLabels.replaceChildren();
    if (!visible.length) {
      refreshProfile();
      root.innerHTML =
        visibility.reason(scope) === 'empty'
          ? '<div class="model-empty">此渠道暂无模型。添加模型后可设置列表显示。</div>'
          : '<div class="model-empty">没有符合条件的模型 ' + button('清除筛选', 'all-models') + '</div>';
      if ($('all-models')) $('all-models').onclick = () => resetFilter(scope);
      updateDock();
      return;
    }
    root.replaceChildren();
    columnLabels.innerHTML = `<input type="checkbox" aria-label="全选当前结果" id="model-all">${caption('model.name', '显示名称')}${caption('model.id', '<span class="id-label">模型 ID</span><span class="id-short">ID</span>')}${caption('model.context', '上下文')}${caption('model.output', '<span><span class="output-prefix">最大</span>输出</span>')}${caption('model.effort', '推理')}${caption('model.speed', '速度')}${caption('visibility.model', '状态')}<span>操作</span>`;
    KcsCopy.mount(columnLabels);
    const checkAll = $('model-all');
    checkAll.indeterminate = selected > 0 && selected < visible.length;
    checkAll.checked = selected === visible.length;
    checkAll.onchange = () => {
      for (const m of visible) selections[checkAll.checked ? 'add' : 'delete'](m);
      render();
      $('model-all').focus({ preventScroll: true });
    };
    for (const [v, rows] of shown) {
      const group = document.createElement('section');
      group.id = 'group-' + v.id;
      group.className = 'model-group';
      root.append(group);
      if (!scope) {
        group.innerHTML = `<header class="channel-band">${grip(v.name)}<button class="band-identity" data-expand="general" aria-label="${esc(v.name)} 渠道详情">${img(v, 21)}<strong>${esc(v.name)}</strong></button><span class="band-count"></span><span class="line-caption"></span><span class="line-status"></span><div class="band-links"><button data-expand="restricted"></button><button class="vane-button channel-config" data-expand="general"><svg aria-hidden="true"><use href="#i-settings" /></svg>查看渠道</button></div></header>`;
        for (const b of group.querySelectorAll('[data-expand]'))
          b.onclick = () => {
            focusChannel(v.id, b.dataset.expand);
            $('provider-title').focus({ preventScroll: true });
          };
      }
      for (const m of rows) group.append(modelRow(m));
      directOrder(group, models, [...group.querySelectorAll('.model-line')], rows, scrollPane);
    }
    if (!scope)
      directOrder(
        root,
        vendors,
        [...root.querySelectorAll('.model-group')],
        shown.map(([v]) => v),
        scrollPane,
      );
    syncBands();
    scrollPane.scrollTop = scrollTop;
    updateDock();
  }
  $('vendor-search').oninput = sidebar;
  function filterRows() {
    const start = table.getBoundingClientRect().top - pinEdge();
    if (start < 0) scrollPane.scrollTop += start;
    render();
  }
  $('model-search').oninput = filterRows;
  $('model-filter').onchange = filterRows;

  mountVaneSelects($('model-page'));

  // Reorder only the slots represented by the visible items. No provider reassignment.
  function reorder(source, prior, next) {
    const positions = new Map(prior.map((item, index) => [item, index]));
    return source.map((item) => (positions.has(item) ? next[positions.get(item)] : item));
  }
  function moved(items, from, to) {
    const result = [...items];
    result.splice(to, 0, ...result.splice(from, 1));
    return result;
  }
  const orderHandles = new WeakMap();
  let pinnedModels = new Set(models.filter((m) => workspace.pins.includes(full(m))));
  function saveOrder(source, next, message, pins = pinnedModels) {
    const oldPins = pinnedModels;
    pinnedModels = pins;
    const prior = source.slice();
    const y = window.scrollY,
      railTop = $('vendor-list').scrollTop;
    source.splice(0, source.length, ...next);
    render();
    $('vendor-list').scrollTop = railTop;
    window.scrollTo(0, y);
    notice(message, () => {
      pinnedModels = oldPins;
      source.splice(0, source.length, ...prior);
    });
  }
  function enableOrder(container, source, rows, items, commit, scroller) {
    rows.forEach((row, index) => {
      const handle = row.querySelector('.order-grip');
      handle.disabled = items.length < 2;
      if (handle.disabled) {
        orderHandles.delete(handle);
        return;
      }
      orderHandles.set(handle, { index, rows, items, container, source, commit, scroller });
    });
  }
  function directOrder(container, source, rows, items, scroller) {
    const channels = source === vendors;
    enableOrder(
      container,
      source,
      rows,
      items,
      (from, to, keyboard) => {
        const item = items[from],
          name = channels ? item.name : current(item).name;
        saveOrder(
          source,
          reorder(source, items, moved(items, from, to)),
          name + ' · 已调整' + (channels ? '渠道' : '模型') + '顺序',
          channels ? pinnedModels : new Set([...pinnedModels].filter((m) => m !== item)),
        );
        if (keyboard) {
          const list =
            container === $('model-rows')
              ? $('model-rows')
              : channels
                ? $('vendor-list')
                : $('group-' + item.vendor);
          const grip = list.querySelectorAll(
            channels
              ? list === $('model-rows')
                ? '.channel-band .order-grip'
                : '.vendor-line .order-grip'
              : '.model-line .order-grip',
          )[to];
          grip.focus({ preventScroll: true });
          grip.scrollIntoView({ block: 'nearest' });
        }
      },
      scroller,
    );
  }
  const grip = (name) =>
    `<button type="button" class="order-grip" aria-label="拖动排序 · ${esc(name)}" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+Home Alt+End" title="拖动排序 · Alt + ↑ / ↓ 移动"><svg viewBox="0 0 12 18" aria-hidden="true"><path d="M3 3h.1M9 3h.1M3 9h.1M9 9h.1M3 15h.1M9 15h.1"/></svg></button>`;
  let drag;
  function clearDrag() {
    if (!drag) return;
    const { handle, pointer, frame, rows, index, marker, ghost } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    if (handle.hasPointerCapture(pointer)) handle.releasePointerCapture(pointer);
    delete document.body.dataset.ordering;
    rows[index].classList.remove('drag-source');
    marker?.removeAttribute('data-drop');
    ghost?.remove();
  }
  function drawDrag() {
    if (!drag) return;
    const d = drag;
    if (!d.handle.isConnected) return clearDrag();
    const box = d.scroller?.getBoundingClientRect();
    const top =
      d.scroller === scrollPane
        ? Math.max(box.top, columnLabels.getBoundingClientRect().bottom)
        : (box?.top ?? header.getBoundingClientRect().bottom);

    const bottom = box?.bottom ?? innerHeight;
    const bounds = d.container.getBoundingClientRect();
    const inTable = d.scroller === scrollPane;
    const inside =
      d.x >= bounds.left - 6 && d.x <= bounds.right + 6 && d.y >= (inTable ? top : top - 3) && d.y <= bottom + 3;
    if (inside && !d.horizontal) {
      // In an embedded view the host can intercept the last few pointer moves.
      // Start gently before reaching that strip, without growing into the header.
      const lowerEdge = inTable ? Math.min(92, (bottom - top) / 4) : 30;
      const distance = d.y < top + 30 ? d.y - top - 30 : Math.max(0, d.y - bottom + lowerEdge);
      if (distance) {
        const scale = distance > 0 ? lowerEdge : 30;
        (d.scroller || window).scrollBy(0, Math.round((10 * distance) / scale));
      }
    }
    if (inside && d.horizontal) {
      const delta =
        d.x < bounds.left + 30 ? d.x - bounds.left - 30 : d.x > bounds.right - 30 ? d.x - bounds.right + 30 : 0;
      if (delta) d.scroller.scrollBy(Math.round(delta / 3), 0);
    }
    const to = inside
      ? d.rows.findIndex((row) => {
          const r = row.getBoundingClientRect();
          if (d.horizontal) return d.x >= r.left && d.x <= r.right;
          return d.y >= r.top - 1.5 && d.y <= r.bottom + 1.5;
        })
      : -1;
    d.ghost.style.transform = `translate(${Math.max(4, Math.min(innerWidth - d.ghost.offsetWidth - 4, d.x + 12))}px,${d.y + 9}px)`;
    if (to !== d.to) {
      d.marker?.removeAttribute('data-drop');
      d.to = to;
      d.marker = d.rows[to];
      if (d.marker && to !== d.index) d.marker.dataset.drop = to < d.index ? 'before' : 'after';
    }
    d.frame = requestAnimationFrame(drawDrag);
  }
  document.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    const handle = event.target.closest('.order-grip'),
      state = orderHandles.get(handle);
    if (!state) return;
    event.preventDefault();
    document.activeElement?.blur();
    if (!handle.isConnected || orderHandles.get(handle) !== state) return;
    handle.setPointerCapture(event.pointerId);
    const horizontal = state.container.id === 'library-templates' && matchMedia('(max-width:820px)').matches;
    drag = {
      ...state,
      horizontal,
      handle,
      pointer: event.pointerId,
      start: horizontal ? event.clientX : event.clientY,
      to: -1,
    };
  });
  document.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.pointer) return;
    const d = drag;
    d.x = event.clientX;
    d.y = event.clientY;
    if (d.ghost || Math.abs((d.horizontal ? d.x : d.y) - d.start) < 4) return;
    document.body.dataset.ordering = 'true';
    d.rows[d.index].classList.add('drag-source');
    d.ghost = document.createElement('div');
    d.ghost.className = 'order-ghost';
    const item = d.items[d.index];
    d.ghost.textContent = d.source === models ? full(item) : Array.isArray(item) ? item[1] : item.name;
    (dialog.open ? dialog : drawer.open ? drawer : document.body).append(d.ghost);
    drawDrag();
  });
  document.addEventListener('pointerup', (event) => {
    if (event.pointerId !== drag?.pointer) return;
    const d = drag;
    if (d.ghost) {
      cancelAnimationFrame(d.frame);
      d.x = event.clientX;
      d.y = event.clientY;
      drawDrag();
    }
    clearDrag();
    if (d.handle.isConnected && d.to >= 0 && d.to !== d.index) d.commit(d.index, d.to, false);
  });
  for (const name of ['lostpointercapture', 'pointercancel'])
    document.addEventListener(name, (e) => {
      if (e.pointerId === drag?.pointer) clearDrag();
    });
  window.addEventListener('blur', clearDrag);
  document.addEventListener(
    'keydown',
    (event) => {
      if (drag && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        clearDrag();
        return;
      }
      const state = orderHandles.get(event.target);
      if (!state || !event.altKey) return;
      const { index, items, commit } = state;
      const to = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: items.length - 1 }[event.key];
      if (to === undefined) return;
      event.preventDefault();
      if (to >= 0 && to < items.length && to !== index) commit(index, to, true);
    },
    true,
  );
  // Shared drag handles, keyboard shortcuts and position controls in all sorting dialogs.
  function drawOrderRows(root, source, items, describe, change, { prefix = '', decorate } = {}) {
    function move(from, to, keyboard = false, action = '') {
      change(from, to, action);
      const target = root.children[to].querySelector(':scope > .order-line') || root.children[to];
      if (keyboard || action)
        (
          target.querySelector('[data-action="' + action + '"]:not(:disabled)') ||
          target.querySelector('.order-grip')
        ).focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
    root.replaceChildren();
    items.forEach((item, i) => {
      const { name, hint, icon = '', status = '', ref = name, pinned } = describe(item);
      const entry = document.createElement('div');
      entry.className = 'order-line';
      entry.innerHTML =
        grip(ref) +
        icon +
        `<div class="order-label"><strong>${esc(name)}</strong>${status ? '<span class="order-state">' + esc(status) + '</span>' : ''}<small>${esc(hint)}</small></div><div class="order-buttons"></div>`;
      for (const [action, label, to] of [
        ['top', pinned ? '取消置顶' : '置顶', pinned ? i : 0],
        ['up', '上移', i - 1],
        ['down', '下移', i + 1],
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = prefix + action + i;
        b.dataset.action = action;
        b.className = 'vane-button';
        b.textContent = label;
        b.title = label + ' · ' + ref;
        b.setAttribute('aria-label', b.title);
        b.disabled = !items[to] || (to === i && !(action === 'top' && pinned !== undefined));
        if (action === 'top' && pinned !== undefined) b.setAttribute('aria-pressed', pinned);
        b.onclick = () => move(i, to, false, action);
        entry.lastElementChild.append(b);
      }
      root.append(decorate ? decorate(entry, item) : entry);
    });
    enableOrder(root, source, [...root.children], items, move, fields);
  }
  function orderDialog(channels) {
    const source = channels ? vendors : models;
    let draft = source.slice(),
      id = scope,
      feedback = '';
    const pins = new Set(pinnedModels);
    const picker = channels
      ? ''
      : row(
          '排序范围',
          '',
          select('order-vendor', '排序范围', [['', '全部渠道 · 总排序'], ...vendorOptions()], id),
        ) +
        `<div class="order-shortcuts">${button('按模板顺序排列', 'order-by-template')}${button('按名称排列', 'order-by-name')}</div>`;
    open(
      channels ? '渠道排序' : '模型排序',
      picker +
        '<p id="order-info" class="model-hint order-intro"></p><p class="model-hint order-pending" role="status" hidden></p><div id="order-list"></div>',
      button('恢复默认', 'default-order') + button('取消', 'model-discard') + button('应用排序', 'commit', true),
    );
    const root = $('order-list'),
      pending = fields.querySelector('.order-pending');
    const defaults = channels ? initialVendors : initialModels;
    function draw() {
      const items = draft.filter((m) => channels || !id || m.vendor === id);
      $('order-info').textContent = channels
        ? '只调整 Quill 中的渠道显示顺序。不会更改 Magpie 路由优先级或模型总排序。'
        : (id ? '仅调整 Quill 本渠道，其他渠道位置不变。' : '仅调整 Quill 内的模型顺序，主表仍按渠道分组。') +
          '快捷排序保留置顶。按模板排列时，沿用厂商和模型族顺序，族内新版在前，未关联项在末尾。';
      const baseline = defaults.filter((m) => items.includes(m)).concat(items.filter((m) => !defaults.includes(m)));
      const changedItems = draft.filter((m, i) => m !== source[i] || pins.has(m) !== pinnedModels.has(m));
      const changedVendors = new Set(changedItems.map((m) => m.vendor));
      const changed = changedItems.length > 0;
      $('commit').disabled = !changed;
      const affected =
        changedVendors.size > 2
          ? '涉及 ' + changedVendors.size + ' 个渠道'
          : vendors
              .filter((v) => changedVendors.has(v.id))
              .map((v) => v.name)
              .join('、');
      pending.textContent = [feedback, changed ? '待应用 · ' + affected : ''].filter(Boolean).join(' · ');
      pending.hidden = channels || !pending.textContent;
      $('default-order').textContent = channels || !id ? '恢复默认' : '恢复本渠道';
      $('default-order').disabled = items.every((m, i) => baseline[i] === m && !pins.has(m));
      $('default-order').onclick = () => {
        for (const m of items) pins.delete(m);
        draft = reorder(draft, items, baseline);
        feedback = '';
        draw();
      };
      if (!channels) {
        for (const type of ['template', 'name']) {
          const b = $('order-by-' + type);
          b.disabled = items.length < 2;
          b.onclick = () => {
            const ordered = KcsRules.sortModels(
              items,
              editor.orderedTemplates(),
              pins,
              type === 'name' ? (m) => current(m).name : null,
            );
            const count = ordered.filter((m, i) => m !== items[i]).length;
            draft = reorder(draft, items, ordered);
            feedback =
              (type === 'name' ? '按名称' : '按模板') + (count ? ' · ' + count + ' 项位置变化' : ' · 顺序未变');
            draw();
            fields.scrollTop = 0;
          };
        }
      }
      drawOrderRows(
        root,
        source,
        items,
        (item) =>
          channels
            ? {
                name: item.name,
                hint: models.filter((m) => m.vendor === item.id).length + ' 个模型',
                icon: img(item),
              }
            : {
                name: current(item).name,
                ref: full(item),
                pinned: pins.has(item),
                icon: id ? '' : img(vendor(item.vendor)),
                hint: (id ? '' : vendor(item.vendor).name + ' · ') + item.id,
                status: current(item).state !== '可见' ? current(item).state : '',
              },
        (from, to, action) => {
          const item = items[from];
          if (!channels) {
            if (action === 'top' && !pins.has(item)) pins.add(item);
            else pins.delete(item);
          }
          draft = reorder(draft, items, moved(items, from, to));
          feedback = '';
          draw();
        },
      );
      if (items.length < 2)
        root.insertAdjacentHTML('beforeend', '<p class="model-hint">当前渠道不足两个模型，无需排序。</p>');
    }
    if (!channels)
      $('order-vendor').onchange = (e) => {
        id = e.target.value;
        feedback = '';
        draw();
        fields.scrollTop = 0;
      };
    $('model-discard').onclick = () => dialog.close();
    $('commit').onclick = () => {
      dialog.close();
      saveOrder(
        source,
        draft,
        channels ? '渠道显示顺序已更新，未更改路由。' : '已更新 Quill 模型排序，主表仍按渠道分组。',
        pins,
      );
    };
    draw();
  }

  const menus = {
    api: ['Responses', 'Chat Completions', 'Messages', 'Gemini'],
    state: ['可见', '禁用'],
    tier: ['标准', 'Fast', 'Ultrafast'],
    requestTier: ['关闭', 'Fast', 'Ultrafast'],
    defaultEffort: ['跟随模型', ...levels],
    vision: ['支持', '不支持'],
  };
  const groupNames = {
    name: '基础信息',
    context: '模型能力',
    fast: '速度与默认档位',
    priceIn: '价格 · 美元 / 百万 Token',
  };
  function edit(targets, tpl = null, onSaved = null) {
    const sample = targets[0] || models[0],
      multi = targets.length > 1,
      patch = tpl ? { ...tpl.patch } : multi ? {} : { ...sample.overrides };
    const html = Object.entries(labels)
      .map(([k, label]) => {
        if (multi && ['name', 'tier', 'requestTier', 'fast', 'ultra'].includes(k)) return '';
        const present = Object.hasOwn(patch, k),
          value = present ? patch[k] : inherited(sample)[k],
          speed = ['fast', 'ultra'].includes(k);
        const help =
          tpl || multi
            ? ''
            : `<span>${present ? '手动设置 · 取消后继承 ' : ''}${esc(KcsRules.source(sample, k))} · ${esc(fmt(k, inherited(sample)[k]))}</span>`;
        const control = speed
          ? select(
              'value-' + k,
              label,
              [
                ['inherit', '跟随 Magpie'],
                ['true', '声明支持'],
                ['false', '声明不支持'],
              ],
              present ? value : 'inherit',
              true,
            )
          : menus[k]
            ? select(
                'value-' + k,
                label,
                menus[k].map((a) => [a, stateLabel(k, a)]),
                value,
              )
            : k === 'effort'
              ? `<div id="effort-box">${levels.map((l) => flag('effort-' + l, l, value.split(',').includes(l))).join('')}</div>`
              : input('value-' + k, label, value, k === 'name' ? 'text' : 'number');
        return `${groupNames[k] ? `<h3>${groupNames[k]}</h3>` : ''}<div class="vane-setting-row edit-row" data-field="${k}"><span>${fieldHelp(k, speed ? `<strong>${label}</strong>` : flag('use-' + k, label, present))}<small>${KcsCatalog.fields[k].scope === 'hook' ? 'Quill 请求增强' : speed ? '宿主目录 · 只读' : '写入 Magpie'}${help ? ' · ' + help : ''}</small></span>${control}</div>${k === 'state' ? '<p class="model-hint">眼睛只调整当前客户端列表，禁用会影响所有客户端。已有原生压缩项仍需原账号接续。</p>' : ''}${k === 'ultra' ? `<p class="model-hint">宿主档位取自 Magpie。Quill 可为未指定速度的 Codex 请求补充档位，可能额外计费。请保持 Magpie 默认速度为标准。</p>` : ''}`;
      })
      .join('');
    open(
      tpl ? (templates.includes(tpl) ? '编辑模板' : '新建模板') : multi ? '批量配置' : current(sample).name,
      (tpl
        ? row('模板名称', '', input('template-name', '模板名称', tpl.name))
        : multi
          ? `<p>已选 ${targets.length} 个模型，未勾选的字段保持不变。</p>`
          : `<p class="model-id">${esc(full(sample))}</p><button type="button" class="vane-button" id="inspect-template">模板关联 · ${esc(sample.binding?.name || '未关联')} ›</button><p class="model-hint">勾选字段即可自定义。取消勾选后恢复继承。</p>`) +
        html,
      (!tpl && !multi ? button('存为模板', 'save-as-template') : '') +
        button('取消', 'model-discard') +
        button(tpl ? '保存模板' : '预览差异', 'review-patch', true),
    );
    if ($('inspect-template')) {
      let touched = false;
      const watch = () => {
        touched = true;
      };
      for (const element of fields.querySelectorAll('input,select')) element.addEventListener('input', watch);
      $('inspect-template').onclick = () => {
        if (touched) {
          error(KcsCatalog.errors.editFirst);
          return;
        }
        editor.inspect(sample);
      };
      for (const select of fields.querySelectorAll('select')) select.addEventListener('change', watch);
    }
    const more = document.createElement('details');
    more.className = 'advanced-fields';
    more.innerHTML = '<summary>更多设置 · 协议、状态与价格</summary>';
    const hint = fields.querySelector('[data-field=state]').nextElementSibling;
    const blockedTargets = targets.filter(visibility.powerBlock);
    if (!tpl && blockedTargets.length) {
      $('use-state').disabled = true;
      hint.textContent = multi
        ? `所选模型中有 ${blockedTargets.length} 项无法更改全局启停，仍可编辑其他字段。`
        : visibility.powerBlock(sample) + '，保留现有设置。';
    } else if (tpl) hint.textContent = KcsCatalog.text('template.power');
    const prices = fields.querySelector('[data-field=priceIn]').previousElementSibling;
    for (const k of ['api', 'state', 'priceIn', 'priceOut', 'priceRead', 'priceWrite']) {
      const item = fields.querySelector('[data-field=' + k + ']');
      if (k === 'priceIn') more.append(prices);
      more.append(item);
      if (k === 'state') more.append(hint);
      if (Object.hasOwn(patch, k)) more.open = true;
    }
    fields.append(more);
    if (tpl) {
      $('template-name')
        .closest('.vane-setting-row')
        .insertAdjacentHTML('afterend', '<p class="model-hint">只保存勾选项。套用时，其他字段保持不变。</p>');
    }
    const contextRow = fields.querySelector('[data-field=context]');
    contextRow.insertAdjacentHTML('afterend', '<div id="context-sizes" class="check-actions"></div>');
    for (const [label, n] of [
      ['128K', 131072],
      ['256K', 262144],
      ['512K', 524288],
      ['1M', 1048576],
    ]) {
      const b = document.createElement('button');
      b.className = 'vane-button';
      b.textContent = label;
      b.onclick = () => {
        if (!$('use-context').checked) $('use-context').click();
        $('value-context').value = n;
        $('value-context').dispatchEvent(new Event('input'));
      };
      $('context-sizes').append(b);
    }
    $('model-discard').onclick = cancel;
    for (const line of fields.querySelectorAll('[data-field]')) {
      const key = line.dataset.field,
        enable = $('use-' + key);
      if (!enable) continue;
      const toggle = () => {
        for (const control of line.querySelectorAll('input:not([id^="use-"]),select'))
          control.disabled = !enable.checked;
        if (!enable.checked && !tpl && !multi) {
          if (key === 'effort') {
            for (const l of levels) $('effort-' + l).checked = inherited(sample).effort.split(',').includes(l);
          } else $('value-' + key).value = inherited(sample)[key];
        }
        line.dataset.inherit = !enable.checked;
        syncVaneSelects(line);
      };
      enable.onchange = toggle;
      toggle();
    }
    if ($('save-as-template')) $('save-as-template').onclick = () => readEdit(true);
    $('review-patch').onclick = () => readEdit(false);
    function readEdit(asTemplate) {
      const changes = {};
      for (const line of fields.querySelectorAll('[data-field]')) {
        const k = line.dataset.field,
          enable = $('use-' + k),
          ctrl = $('value-' + k);
        if (!enable) {
          if (ctrl.disabled) {
            if (Object.hasOwn(sample.overrides, k)) changes[k] = sample.overrides[k];
          } else if (ctrl.value !== 'inherit') changes[k] = ctrl.value === 'true';
          continue;
        }
        if (k === 'state' && enable.disabled) {
          if (!multi && Object.hasOwn(sample.overrides, k)) changes[k] = sample.overrides[k];
          continue;
        }
        if (!enable.checked) continue;
        let val = k === 'effort' ? levels.filter((l) => $('effort-' + l).checked).join(',') : ctrl.value.trim();
        if (val === '') return error(text('error.fieldRequired', { field: labels[k] }));
        if (ctrl?.type === 'number') {
          val = Number(val);
          if (
            !Number.isFinite(val) ||
            val < 0 ||
            (!k.startsWith('price') && (!Number.isSafeInteger(val) || val === 0))
          )
            return error(text('error.fieldNumber', { field: labels[k] }));
        }
        changes[k] = val;
      }
      if (asTemplate) {
        const patch = reusable({ ...sample, overrides: changes });
        const elements = [...fields.childNodes],
          actions = [...footer.childNodes],
          heading = $('model-editor-title').textContent,
          offset = fields.scrollTop;
        const restore = () => {
          open(heading, '', ' ');
          fields.replaceChildren(...elements);
          footer.replaceChildren(...actions);
          fields.scrollTop = offset;
        };
        edit([], { name: (changes.name || sample.base.name) + ' · ' + tokens(patch.context), patch }, () => {
          restore();
          $('model-error').hidden = false;
          $('model-error').textContent = '模板已保存。模型修改还需单独确认。';
          $('model-error').classList.add('success');
        });
        dialogBack = restore;
        return;
      }
      if (tpl) {
        const name = $('template-name').value.trim();
        if (!name || !Object.keys(changes).length) return error(KcsCatalog.errors.templateName);
        if (templates.some((t) => t !== tpl && t.name === name)) return error(KcsCatalog.errors.duplicateName);
        if (changes.output > changes.context) return error(KcsCatalog.errors.output);
        const problem = KcsRules.validate(KcsRules.template(name, changes));
        if (problem) return error(problem);
        if (!editor.capture({ name, patch: changes }, onSaved)) error(KcsCatalog.errors.duplicateName);
        return;
      }
      preview(targets, changes, !multi);
    }
  }
  function describeChange(key, before, after, overrides) {
    const to = fmt(key, after);
    if (before === after)
      return to + (Object.hasOwn(overrides, key) ? ' · 保持当前值，改为固定' : ' · 保持当前值，恢复跟随');
    return fmt(key, before) + ' → ' + to;
  }
  function preview(targets, patch, replace = false, source = '') {
    const plan = targets.map((m) => {
      const next = replace ? { ...patch } : { ...m.overrides, ...patch },
        a = { ...inherited(m), ...next },
        b = current(m);
      const delta = Object.keys(labels).filter((k) => next[k] !== m.overrides[k]);
      const issue =
        (delta.includes('state') && visibility.powerBlock(m)) ||
        KcsRules.issue(a) ||
        (a.requestTier !== '关闭' &&
        delta.includes('requestTier') &&
        (!m.requestEligible || m.tierStale || !['Responses', '未知'].includes(a.api) || a.state === '禁用')
          ? m.tierBlock || '当前渠道无法使用 Quill 请求速度'
          : '');
      return {
        m,
        next,
        issue,
        delta,
        html: `<section class="vane-settings-section"><strong>${esc(full(m))}</strong>${delta.map((k) => row(labels[k], describeChange(k, b[k], a[k], next), `<small>${Object.hasOwn(next, k) ? '自定义' : esc(KcsRules.source(m, k))}</small>`)).join('') || '<p class="model-hint">无变化</p>'}${issue ? `<p class="problem">${issue}</p>` : ''}</section>`,
      };
    });
    const previous = [...fields.childNodes],
      oldBack = dialogBack,
      buttons = [...footer.childNodes],
      title = $('model-editor-title').textContent,
      offset = fields.scrollTop;
    const back = () => {
      if (!previous.length || !wasOpen) {
        dialog.close();
        return;
      }
      open(title, '', ' ', oldBack);
      fields.replaceChildren(...previous);
      footer.replaceChildren(...buttons);
      fields.scrollTop = offset;
    };
    const wasOpen = dialog.open;
    open(
      '预览差异',
      `<p>${esc(source || '模型配置')} · ${targets.length} 个模型 · 仅保存下列差异</p>` +
        (plan.some((r) => r.delta.includes('state'))
          ? '<p class="model-hint copy-warning">' + KcsCatalog.text('model.powerImpact') + '</p>'
          : '') +
        plan.map((r) => r.html).join(''),
      button('返回', 'prev') + button('应用更改', 'commit', true),
      back,
    );
    $('prev').onclick = back;
    if (plan.some((r) => r.issue) || plan.every((r) => !r.delta.length)) {
      $('commit').disabled = true;
      error(plan.some((r) => r.issue) ? KcsCatalog.errors.conflict : KcsCatalog.errors.unchanged);
      return;
    }
    $('commit').onclick = () => {
      if (plan.some((r) => r.delta.includes('state') && visibility.powerBlock(r.m)))
        return error('全局启停权限已变化，请返回重新预览。');
      const old = plan.map(({ m }) => [m, m.overrides]);
      for (const r of plan) r.m.overrides = r.next;
      selections.clear();
      activeTemplate = null;
      canDeclare = false;
      returnToList();
      switchWorkspace('models');
      notice(`已更新 ${plan.filter((r) => r.delta.length).length} 个模型。`, () =>
        old.forEach(([m, overrides]) => {
          m.overrides = overrides;
        }),
      );
    };
  }
  const reusable = (m) =>
    Object.fromEntries(
      Object.entries(current(m)).filter(
        ([k, v]) =>
          v !== '' &&
          k !== 'state' &&
          v != null &&
          v !== '未知' &&
          (!['output', 'context'].includes(k) || v > 0) &&
          (!['name', 'state', 'fast', 'ultra', 'tier', 'requestTier'].includes(k) ||
            Object.hasOwn(m.overrides, k) ||
            Object.hasOwn(m.binding?.patch || {}, k)),
      ),
    );
  const workspaceTabs = [...$('workspace-tabs').querySelectorAll('[role=tab]')];
  const currentScene = () => (!$('template-page').hidden ? 'templates' : scope ? 'channels' : 'models');
  const offsets = { models: 0, templates: 0, rail: 0 };
  function switchWorkspace(next, announce = true) {
    const previous = $('template-page').hidden ? 'models' : 'templates';
    if (previous !== next) {
      if (previous === 'models') {
        offsets.models = scrollPane.scrollTop;
        offsets.rail = $('vendor-list').scrollTop;
      } else offsets.templates = window.scrollY;
    }
    for (const tab of workspaceTabs) {
      const selected = tab.dataset.workspace === next;
      tab.setAttribute('aria-selected', selected);
      tab.tabIndex = selected ? 0 : -1;
      $(tab.getAttribute('aria-controls')).hidden = !selected;
    }
    updateRail();
    if (next === 'templates') drawTemplates();
    if (previous !== next) {
      if (next === 'models') {
        window.scrollTo(0, 0);
        scrollPane.scrollTop = offsets.models;
        $('vendor-list').scrollTop = offsets.rail;
        updateDock();
      } else window.scrollTo(0, offsets.templates);
    }
    if (announce) report(currentScene());
  }
  for (const tab of workspaceTabs) tab.onclick = () => switchWorkspace(tab.dataset.workspace);
  $('workspace-tabs').onkeydown = (event) => {
    const key = event.key;
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const tab = workspaceTabs[key === 'Home' ? 0 : key === 'End' ? 1 : 1 - workspaceTabs.indexOf(event.target)];
    tab.click();
    tab.focus({ preventScroll: true });
  };

  function renderFields(patch, prefix) {
    function field(k) {
      const id = prefix + '-value-' + k,
        has = Object.hasOwn(patch, k),
        label = labels[k],
        val = has ? patch[k] : (limits[k] ?? ''),
        speed = k === 'fast' || k === 'ultra';
      const choices = speed
        ? [
            ['inherit', '跟随宿主'],
            ['true', '声明支持'],
            ['false', '声明不支持'],
          ]
        : menus[k]?.map((v) => [v, stateLabel(k, v)]);
      const control = choices
        ? select(id, label, choices, val).replace('<select ', '<select data-control ')
        : k === 'effort'
          ? `<div class="tpl-levels">${levels.map((l) => `<label class="model-flag"><input type="checkbox" data-effort value="${l}" ${val.split(',').includes(l) ? 'checked' : ''}>${l}</label>`).join('')}</div>`
          : input(id, label, val, k === 'name' ? 'text' : 'number').replace('<input ', '<input data-control ');
      return `<div class="tpl-field" data-prop="${k}">${caption(k === 'name' ? 'template.name' : KcsCatalog.fields[k].key, `<label class="model-flag"><input type="checkbox" class="include-field" ${has ? 'checked' : ''}>${k === 'name' ? '名称规则' : label}</label>`)}${control}</div>`;
    }
    const fields = (keys) => keys.map(field).join('');
    const section = (title, keys, note) =>
      `<details class="tpl-extra" ${keys.some((k) => Object.hasOwn(patch, k)) ? 'open' : ''}><summary>${title}</summary><div class="tpl-grid">${fields(keys)}</div><p class="model-hint">${note}</p></details>`;
    return (
      `<div class="tpl-grid">${fields(['context', 'output'])}<div class="tpl-limits">${[128, 256, 512, 1024].map((n) => `<button type="button" class="vane-button" data-limit="${n * 1024}">${n === 1024 ? '1M' : n + 'K'}</button>`).join('')}</div>${fields(['vision', 'effort'])}</div>` +
      section(
        '协议、名称与状态',
        ['api', 'name', 'state'],
        '名称变量可用 {name}、{channel} 和 {id}。全局启停仅在手动套用时生效，影响所有客户端。',
      ) +
      section(
        '速度档位与默认速度',
        ['fast', 'ultra', 'tier', 'requestTier'],
        'Fast 与 Ultrafast 不勾选即跟随宿主。声明仅存于模板，当前宿主目录只读。Quill 请求速度仅补充未指定档位的请求，可能额外计费。请保持 Magpie 默认速度为标准。',
      ) +
      section(
        '价格 · 美元 / 百万 Token',
        ['priceIn', 'priceOut', 'priceRead', 'priceWrite'],
        '四项价格需同时设置，已有阶梯计价时请在 Magpie 中编辑。',
      )
    );
  }
  const editor = createKcsEditor({
    workspace,
    persist: () => persist(),
    powerBlock: visibility.powerBlock,
    $,
    models,
    vendors,
    vendor,
    grip,
    enableOrder,
    drawOrderRows,
    reorder,
    moved,
    templates,
    labels,
    esc,
    fmt,
    full,
    flag,
    select,
    button,
    row,
    iconUrl,
    open,
    dialog,
    render,
    notice,
    switchWorkspace,
    openModel(m) {
      switchWorkspace('models', false);
      resetFilter(m.vendor);
      report('channels');
      const target = rowViews.get(m).row;
      target.scrollIntoView({ block: 'center' });
      target.querySelector('[data-key=name]').focus({ preventScroll: true });
    },
    selections,
    renderFields,
    canDeclare: () => canDeclare,
    visibleModels: list,
    pickTargets(t) {
      if (t && selections.size) {
        editor.apply(t, [...selections]);
        return;
      }
      activeTemplate = t;
      if (!t) return;
      switchWorkspace('models');
      render();
      $('selection-bar').scrollIntoView({ block: 'nearest' });
    },
  });
  function drawTemplates() {
    editor.draw();
  }
  $('use-template').onclick = () =>
    activeTemplate ? editor.apply(activeTemplate, [...selections]) : switchWorkspace('templates');
  $('batch').onclick = () => edit([...selections]);
  $('new-model').onclick = () => {
    open(
      '添加模型',
      row(
        '供应商',
        '',
        select(
          'new-vendor',
          '供应商',
          vendorOptions().filter(([id]) => vendor(id).add),
          scope || vendors[0]?.id,
        ),
      ) +
        row('模型 ID', '保留前缀、斜杠与大小写', input('new-id', '模型 ID')) +
        row('显示名称', '留空时使用模型 ID', input('new-name', '显示名称')) +
        '<p class="model-hint" id="new-match" role="status">添加时自动应用匹配的模板，保留手动值。</p>',
      button('取消', 'model-discard') + button('添加模型', 'create-model', true),
    );
    $('model-discard').onclick = () => dialog.close();
    const newMatch = () => {
      const id = $('new-id').value.trim(),
        v = $('new-vendor').value;
      const m = { vendor: v, id, base: { ...limits, name: id, fast: false, ultra: false }, overrides: {} };
      const result = KcsRules.resolve(m, templates, { provider: vendor(v).name });
      $('new-match').textContent = !id
        ? '添加时自动应用匹配的模板，保留手动值。'
        : models.some((x) => x.vendor === v && x.id === id)
          ? '当前渠道已有此模型'
          : result.reason + (result.binding ? ' · 添加时自动应用' : ' · 保留原值');
    };
    $('new-id').oninput = newMatch;
    $('new-vendor').onchange = newMatch;
    $('create-model').onclick = async () => {
      const v = $('new-vendor').value,
        id = $('new-id').value.trim();
      if (!id || /\s/.test(id)) return error(KcsCatalog.errors.modelId);
      if (models.some((m) => m.id === id && m.vendor === v)) return error(KcsCatalog.errors.modelExists);
      const name = $('new-name').value.trim();
      $('create-model').disabled = true;
      try {
        await flush();
        const next = await api('models', { action: 'add', id, vendor: v, revision });
        revision = next.revision;
        const m = next.models.find((x) => x.vendor === v && x.id === id);
        if (name) m.overrides.name = name;
        models.push(m);
        initialModels.push(m);
        dialog.close();
        const { conflicts } = editor.autoApply([m]);
        resetFilter(v);
        notice('已添加 ' + full(m) + (conflicts ? ' · 匹配冲突' : m.binding ? ' · ' + m.binding.name : ''));
        await refresh();
      } catch (e) {
        error(reason(e));
        if ($('create-model')) $('create-model').disabled = false;
      }
    };
  };
  let diagModel = models[0];
  $('config-scope').onclick = () => {
    const region = models.filter((m) => !scope || m.vendor === scope);
    const rules = region.filter((m) => current(m).requestTier !== '关闭');
    const zones = ['magpie', 'local', 'hook', 'gateway', 'catalog'].map((key) => {
      const entry = KcsCopy.entry('scope.' + key);
      const note =
        key === 'hook'
          ? ' · 已设置 ' + rules.length + ' 个模型'
          : key === 'gateway'
            ? data.gateway.running
              ? ' · 正在监听'
              : ' · 未启动'
            : '';
      return `<section><div class="model-strip"><span class="scope-tag">${esc(entry.title)}</span><strong>${esc(entry.label + note)}</strong></div><p>${esc(entry.text)}</p></section>`;
    });
    open(
      '配置生效范围',
      `<p class="model-hint">${scope ? esc(vendor(scope).name) : '全部渠道'} · ${region.length} 个模型</p><div class="scope-list">${zones.join('')}</div>`,
      button('关闭', 'scope-close') + (region.length ? button('查看速度诊断', 'scope-diagnose', true) : ''),
    );
    $('scope-close').onclick = cancel;
    if (region.length)
      $('scope-diagnose').onclick = () => {
        diagModel = rules[0] || region[0];
        diagnose();
      };
  };
  async function diagnose() {
    const m = diagModel;
    const status = (yes) => (yes ? '目录已列出' : '目录未列出');
    const selectedTier = current(m).requestTier;
    const origin = (k) => (Object.hasOwn(m.overrides, k) ? '手动设置' : KcsRules.source(m, k));
    open(
      '速度诊断',
      `<p class="model-id">${esc(full(m))}</p><section class="vane-settings-section">${row('Magpie 默认速度', origin('tier') + ' · 由宿主校验', esc(current(m).tier))}${row('Quill 请求速度', origin('requestTier') + ' · ' + (m.tierStale ? '渠道地址已变，请关闭后重新设置' : m.tierBlock || (selectedTier !== '关闭' && current(m).tier !== '标准' ? '与宿主默认速度冲突，请关闭一项' : !m.requestEligible ? '仅适用于按地址添加的 Responses 渠道' : '客户端未指定速度时补充')), esc(selectedTier))}${row('Fast', '宿主目录', status(m.tiers.catalog.includes('priority') || m.tiers.legacy.includes('fast')))}${row('Ultrafast', '宿主目录', status(m.tiers.catalog.includes('ultrafast')))}${row('Codex 目录', 'service_tiers', esc(m.tiers.catalog.join(' / ') || '未知'))}${row('兼容字段', 'additional_speed_tiers', esc(m.tiers.legacy.join(' / ') || '未知'))}</section><p class="helper">请求档位含 Quill 补入的值。规则不改变 Codex 菜单。上游拒绝速度字段时，Magpie 可能按标准速度重试，同渠道其他模型也可能受影响。以下为本机近一小时最近 100 条中的历史记录，包含修改前的请求。未回报的档位标为未知。</p><p class="trace-legend">${caption('trace.request')} → ${caption('trace.sent')} → ${caption('trace.served')}</p><section id="tier-events" class="vane-settings-section">读取中…</section>`,
      button('关闭', 'model-discard'),
    );
    $('model-discard').onclick = cancel;
    const target = $('tier-events');
    try {
      const rows = await api('models', { action: 'speeds', vendor: m.vendor, id: m.id });
      target.innerHTML =
        rows
          .map((r) =>
            row(
              (r.time ? new Date(r.time < 1e12 ? r.time * 1000 : r.time).toLocaleTimeString() + ' · ' : '') +
                (r.failed
                  ? '请求失败'
                  : r.handed
                    ? '已转交'
                    : !r.served
                      ? '回报未知'
                      : (['priority', 'ultrafast'].includes(r.sent) &&
                            ['usual', 'default', 'standard'].includes(r.served)) ||
                          (r.sent === 'ultrafast' && r.served === 'priority')
                        ? '上游降档'
                        : r.asked && !r.sent
                          ? '未见档位发出'
                          : r.served === r.sent && ['priority', 'ultrafast'].includes(r.sent)
                            ? '回报与发出一致'
                            : '请求记录'),
              text('trace.detail', { asked: r.asked || '未知', sent: r.sent || '未知' }),
              esc(text('trace.result', { served: r.served || '未知' })),
            ),
          )
          .join('') || text(selectedTier === '关闭' ? 'trace.empty' : 'model.pending');
    } catch {
      target.textContent = text('trace.unavailable');
    }
  }
  const art = iconEntries.filter((x) => x.group !== 'agent' && x.file);
  const personal = [];
  function bindIcon(id, pick) {
    const v = vendor(id),
      before = overrides.get(id) ?? null;
    if (dialog.open) dialog.close();
    if (before === pick) return;
    function apply(value) {
      if (value) overrides.set(id, value);
      else overrides.delete(id);
      v.file = value || autoIcon(id).file;
      refreshProfile();
    }
    apply(pick);
    returnToList();
    notice(v.name + (pick ? ' 已单独设置图标。' : ' 已恢复自动映射。'), () => apply(before));
  }
  function icons(id) {
    const v = vendor(id);
    let automatic = autoIcon(id);
    let pick = overrides.get(id) ?? null;
    open(
      v.name + ' · 渠道图标',
      '<p class="model-hint"><strong id="icon-mode"></strong></p><p class="model-hint">按渠道 ID 自动匹配 Vane，找不到时依次使用渠道图标、公共图库或通用图标。手动选择仅覆盖此渠道，不修改 Vane。</p><div class="model-strip"><h3>个人图库</h3>' +
        button('导入图片', 'import-icon') +
        '</div><input hidden id="icon-file" type="file" accept="image/png,image/jpeg,image/webp"><div id="personal-art"></div><h3>公共图标</h3><div id="common-art"></div>',
      button('恢复自动', 'reset-icon') + button('应用图标', 'save-icon', true),
    );
    function draw() {
      $('icon-mode').textContent = pick ? 'Quill 单独设置' : '自动映射 · ' + automatic.source;
      $('reset-icon').disabled = !pick;
      for (const [id, items] of [
        ['personal-art', personal],
        ['common-art', art],
      ]) {
        const root = $(id);
        root.className = 'icon-choices';
        root.innerHTML =
          items
            .map(
              (x) =>
                `<button aria-pressed="${(pick || automatic.file) === x.file}" title="${esc(x.name)}">${img(x, 25)}<small>${esc(x.name)}</small></button>`,
            )
            .join('') || '<p class="model-hint">可导入 PNG、JPEG 或 WebP，单张不超过 2 MB。</p>';
        items.forEach(
          (x, i) =>
            (root.children[i].onclick = () => {
              pick = x.file;
              draw();
              root.children[i].focus();
            }),
        );
      }
    }
    draw();
    $('reset-icon').onclick = async () => {
      try {
        await flush();
        const fresh = await api('models', { action: 'list' });
        const visibilityChanged = await visibility.refresh();
        if (fresh.revision !== revision) {
          error(KcsCatalog.errors.restoreIcon);
          return;
        }
        v.vane = fresh.channels.find((c) => c.id === id)?.vane;
        automatic = autoIcon(id);
      } catch (e) {
        error(reason(e));
        return;
      }
      pick = null;
      draw();
    };
    $('import-icon').onclick = () => $('icon-file').click();
    $('icon-file').onchange = async (e) => {
      try {
        const file = e.target.files[0];
        if (!file) return;
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2097152)
          throw Error(KcsCatalog.errors.imageType);
        const image = new Image();
        image.src = URL.createObjectURL(file);
        try {
          await image.decode();
          if (!image.width || image.width * image.height > 20000000) throw Error(KcsCatalog.errors.imageLimit);
          const canvas = document.createElement('canvas'),
            scale = Math.min(1, 128 / Math.max(image.width, image.height));
          canvas.width = Math.max(1, Math.round(scale * image.width));
          canvas.height = Math.max(1, Math.round(scale * image.height));
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          if (!dialog.open || $('icon-file') !== e.target) return;
          pick = canvas.toDataURL('image/png');
          personal.unshift({ name: file.name, file: pick });
        } finally {
          URL.revokeObjectURL(image.src);
        }
        draw();
        $('model-error').hidden = true;
      } catch (err) {
        error(
          err instanceof Error && Object.values(messages).includes(err.message)
            ? err.message
            : messages.unknownIcon,
        );
      }
    };
    $('save-icon').onclick = () => bindIcon(id, pick);
  }
  const silentClose = new WeakSet();
  dialog.addEventListener('close', () => {
    if (silentClose.delete(dialog)) return;
    if (!dialog.open) {
      canDeclare = false;
      report(currentScene());
    }
  });
  settingsView.addEventListener('close', () => {
    if (!silentClose.delete(settingsView) && !settingsView.open) report(currentScene());
  });
  const messages = KcsCatalog.errors;
  const reason = (e) => messages[e.message] || messages.saveFailed;
  let revision = workspace.revision,
    failed = false,
    pending = 0,
    chain = Promise.resolve();
  const serialize = () =>
    JSON.stringify({
      ...editor.exportState(),
      items: models.map((m) => ({
        vendor: m.vendor,
        id: m.id,
        binding: m.binding || null,
        overrides: m.overrides,
        skipAuto: !!m.skipAuto,
      })),
      channels: vendors.map((v) => v.id),
      pins: [...pinnedModels].map(full),
      icons: [...overrides],
    });
  let last = serialize();
  const state = $('save-status');
  if (!workspace.writable) state.textContent = '当前无法调用 Magpie，模型字段只读';
  function persist(force = false) {
    if (failed) return;
    const text = serialize();
    if (last === text && !force) return;
    last = text;
    pending++;
    state.textContent = '保存中…';
    chain = chain
      .then(async () => {
        if (failed) return;
        const result = await api('models', { action: 'save', workspace: JSON.parse(text), revision });
        revision = result.revision;
        // Refresh host restrictions after a speed, state or protocol save without replacing pending edits.
        const fresh = new Map(result.models.map((m) => [full(m), m]));
        for (const model of models) {
          const saved = fresh.get(full(model));
          if (!saved || ['requestEligible', 'tierBlock', 'tierStale'].every((k) => model[k] === saved[k])) continue;
          for (const key of ['requestEligible', 'tierBlock', 'tierStale']) model[key] = saved[key];
          rowViews.get(model)?.sync();
        }
        state.textContent = '已保存';
      })
      .catch((e) => {
        failed = true;
        state.textContent = reason(e) + ' · 未保存，请刷新';
        state.classList.add('problem');
        $('model-message').hidden = true;
        const retry = document.createElement('button');
        retry.className = 'vane-button';
        retry.textContent = '重新读取';
        retry.onclick = () => location.reload();
        const alert = document.createElement('div');
        alert.className = 'write-error';
        alert.setAttribute('role', 'alert');
        alert.append(state.textContent, retry);
        document.body.append(alert);
        for (const area of [$('kcs-home'), dialog]) area.inert = true;
        dialog.close();
      })
      .finally(() => pending--);
    return chain;
  }
  async function flush() {
    await chain;
    if (failed) throw Error('configuration_changed');
  }
  window.addEventListener('beforeunload', (e) => {
    if (pending) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  window.kcsRefresh = async () => {
    if (
      failed ||
      pending ||
      drag ||
      dialog.open ||
      drawer.open ||
      settingsView.open ||
      editor.dirty() ||
      document.activeElement?.closest('#model-rows')
    )
      return;
    const observed = revision;
    const fresh = await api('models', { action: 'list' });
    const visibilityChanged = await visibility.refresh();
    if (
      pending ||
      failed ||
      observed !== revision ||
      dialog.open ||
      drawer.open ||
      editor.dirty() ||
      drag ||
      document.activeElement?.closest('#model-rows')
    )
      return;
    if (fresh.revision !== revision) {
      try {
        sessionStorage.setItem(
          'kcs-location',
          JSON.stringify({
            scope,
            tab: currentScene(),
            y: scrollY,
            top: $('model-page').hidden ? offsets.models : scrollPane.scrollTop,
            rail: $('model-page').hidden ? offsets.rail : $('vendor-list').scrollTop,
          }),
        );
      } catch {}
      location.reload();
      return;
    }
    if (workspace.iconRevision !== fresh.iconRevision) {
      workspace.iconRevision = fresh.iconRevision;
      for (const c of fresh.channels) vendor(c.id).vane = c.vane;
      mapIcons();
      render();
    }
    if (visibilityChanged) render();
    editor.read(models);
  };
  let loc;
  try {
    loc = JSON.parse(sessionStorage.getItem('kcs-location'));
    sessionStorage.removeItem('kcs-location');
  } catch {}
  await visibility.refresh();
  if (loc && vendor(loc.scope)) scope = loc.scope;
  render();
  if (loc && (!loc.scope || loc.scope === scope)) {
    scrollPane.scrollTop = loc.top || 0;
    $('vendor-list').scrollTop = loc.rail || 0;
    updateDock();
  }
  if (loc?.tab === 'templates') {
    switchWorkspace('templates');
    scrollTo(0, loc.y);
  }
  if (editor.initialAuto.count) await persist(true);
};
