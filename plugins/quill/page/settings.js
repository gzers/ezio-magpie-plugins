'use strict';
const el = (id) => document.getElementById(id);
const node = (tag, text, cls) => {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (cls) element.className = cls;
  return element;
};
const time = (ms) => new Date(ms).toLocaleString('zh-CN', { hour12: false });
const token = document.querySelector('meta[name=kcs-control]')?.content;
const modal = el('settings-view');
const labels = {
  first: '首次原生压缩',
  compact: '原生压缩',
  conflict: '接续冲突',
  recovered: '恢复接续',
  unknown: '归属未知',
  check: '渠道验证',
  native: '实验网关',
};
const messages = KcsCatalog.errors;
let data,
  selected,
  lastEvent,
  eventTarget,
  generation = 0,
  lastRefresh = 0,
  loading,
  logThread,
  batch;
const drafts = new Map(),
  running = new Set();
const current = () => data.channels.find((p) => p.id === selected);
const label = (id) => data.channels.find((p) => p.id === id)?.name || id;
const icon = (p) => window.kcsIcon?.(p.id) || (p.krill ? 'icons/kcs.svg' : 'icons/provider.svg');
const notice = (message, tone = 'success') =>
  uiNotifications.show(
    document.querySelector('dialog[open]:last-of-type') || (modal.open ? modal : document.body),
    message,
    { tone },
  );
async function api(path, payload) {
  const res = await fetch('api/' + path, {
    method: payload ? 'POST' : 'GET',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'X-KCS-Control': token, ...(payload && { 'Content-Type': 'application/json' }) },
    body: payload && JSON.stringify(payload),
    signal: AbortSignal.timeout(payload?.action === 'verify' ? 190000 : path === 'models' ? 180000 : 10000),
  });
  const result = await res.json();
  if (!res.ok && path === 'models') throw Error(result.error);
  if (!res.ok) throw Object.assign(Error(messages[result.error] || messages.unavailable), { code: result.error });
  return result;
}
function selectOptions(select, list, value) {
  const key = JSON.stringify(list);
  if (select.dataset.list !== key) {
    select.replaceChildren(...list.map(([id, name]) => new Option(name, id)));
    select.dataset.list = key;
  }
  select.value = list.some(([id]) => id === value) ? value : list[0]?.[0] || '';
}
function tab(group, target, focus = false) {
  const items = [...group.querySelectorAll('[role=tab]')];
  for (const item of items) {
    const active = item === target;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    el(item.getAttribute('aria-controls')).hidden = !active;
  }
  if (group.classList.contains('settings-tabs')) modal.querySelector('.vane-options-content').scrollTop = 0;
  if (focus) target.focus({ preventScroll: true });
  if (target.id === 'tab-log') showLog();
}
for (const group of document.querySelectorAll('[role=tablist]')) {
  for (const item of group.querySelectorAll('[role=tab]')) item.onclick = () => tab(group, item, true);
  group.onkeydown = (e) => {
    const items = [...group.querySelectorAll('[role=tab]:not([hidden])')];
    const index = items.indexOf(e.target);
    const next = {
      ArrowLeft: (index + items.length - 1) % items.length,
      ArrowRight: (index + 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[e.key];
    if (next != null) {
      e.preventDefault();
      tab(group, items[next], true);
    }
  };
}
function settings(which) {
  uiNotifications.dismiss();
  if (!modal.open) modal.showModal();
  tab(modal.querySelector('.settings-tabs'), el('tab-' + which), true);
}
el('open-settings').onclick = () => settings('general');
el('back-to-providers').onclick = () => modal.close();
el('go-gateway').onclick = () => settings('gateway');
modal.onclose = () => uiNotifications.dismiss();
function choose(id, view = 'general') {
  const change = selected !== id;
  selected = id;
  if (change) for (const button of document.querySelectorAll('.channel-toggle')) expand(button, false);
  render();
  if (view !== 'general') expand(el('channel-' + view), true);
}
function expand(button, on) {
  if (!button) return;
  on = on && !button.hidden;
  button.setAttribute('aria-expanded', String(on));
  el(button.getAttribute('aria-controls')).hidden = !on;
}
for (const b of document.querySelectorAll('.channel-toggle')) {
  b.onclick = () => expand(b, b.getAttribute('aria-expanded') !== 'true');
  b.parentElement.onkeydown = (e) => {
    if (e.key === 'Escape') {
      expand(b, false);
      b.focus();
    }
  };
}
function renderChannels() {
  const items = data.channels.map((p) => [p.id, p.name]);
  selectOptions(el('request-provider'), [['', '全部供应商'], ...items], el('request-provider').value);
}
function report(p) {
  const result = p.result;
  const busy = running.has(p.id) || (!!result && !result.complete);
  const model = el('check-model');
  selectOptions(
    model,
    p.models.length ? p.models.map((x) => [x, x]) : [['', '暂无已选模型']],
    p.preference?.model || result?.model,
  );
  el('check-mode').value = p.preference?.mode || result?.mode || 'trigger';
  model.disabled = busy || !p.models.length;
  el('check-mode').disabled = busy;
  el('run-check').disabled = busy || p.off || !model.value;
  el('cancel-check').hidden = !busy;
  const idle = result ? '未执行' : '未验证';
  const info = [
    ['认证方式', p.auth],
    ['已选模型', p.models.length + ' 个'],
    ['推理', result?.inference ? '响应完成' : result?.error ? '未通过' : idle],
  ];
  el('access-results').replaceChildren(
    ...info.map(([name, value]) => {
      const row = node('div');
      row.append(node('span', name), node('strong', value));
      return row;
    }),
  );
  const text = el('check-feedback');
  text.toggleAttribute('data-progress', busy);
  text.textContent = busy
    ? `正在验证 · ${result && !result.complete ? result.phase : '推理'}`
    : p.off
      ? '该供应商已停用。'
      : !model.value
        ? '请先在 Magpie 选择可用模型。'
        : result
          ? `${result.model} · ${result.phase} · ${result.error || '准确读回验证标记'}`
          : '使用临时测试对话。验证仅检查当前模型的请求，不能确认 PAT 登录。';
  el('last-checked').textContent = result ? time(result.time) : '尚未验证';
  el('configured-mode').textContent = p.native ? '供应商原生压缩' : 'Magpie 摘要';
  el('observed-mode').textContent =
    result?.product === 'native' ? '原生压缩项' : result?.product === 'summary' ? 'Magpie 摘要' : '暂无可核实记录';
  el('native-warning').hidden = !p.native;
  el('channel-check').toggleAttribute('data-hide-paths', !data.settings.paths);
  el('check-results').replaceChildren(
    ...[
      ['trigger', '按当前设置触发', 'compaction_trigger'],
      ['single', '单次原生接口', '/v1/responses/compact'],
    ].map(([key, title, path]) => {
      const hit = result?.mode === key ? result : null;
      const row = node('tr'),
        head = node('th', title);
      if (data.settings.paths) head.append(node('code', path));
      const ok = hit?.product;
      row.append(
        head,
        node('td', ok ? '已生成' : !hit ? '未验证' : hit.inference ? '未确认' : '未执行'),
        node('td', hit?.read ? '原样读回' : ok && hit.complete ? '未通过' : '未执行'),
      );
      for (const cell of [row.children[1], row.children[2]])
        cell.dataset.tone = ['已生成', '原样读回'].includes(cell.textContent) ? 'good' : '';
      return row;
    }),
  );
  el('check-reason').textContent = '每个渠道保留最近一次验证。更换线路或账号后需要重新验证。';
  const known = data.restrictions.filter((r) => r.provider === p.id);
  el('continuity-title').textContent = known.length ? `${known.length} 条对话需要原账号或 Key` : '接续条件';
  el('continuity-help').textContent = known.length
    ? '切换模型前请查看受限对话。同账号换模型仍取决于上游兼容性。'
    : '通用摘要可尝试跨供应商续聊。未记录到原生压缩项的对话，仍需核对实际来源。';
}
function records(p) {
  const rows = data.restrictions.filter((r) => r.provider === p.id);
  const list = el('restricted-list');
  const count = el('restricted-count');
  count.textContent = rows.length
    ? KcsCatalog.text('channel.restrictedCount', { count: rows.length })
    : KcsCatalog.text('channel.restrictedEmpty');
  count.dataset.tone = rows.length ? 'warn' : '';
  el('restricted-empty').hidden = !!rows.length;
  el('restricted-privacy').textContent = '仅显示近期可确认的记录，编号不包含对话标题。';
  if (list.dataset.rows === JSON.stringify(rows)) return;
  list.dataset.rows = JSON.stringify(rows);
  const expanded = [...list.querySelectorAll('details[open]')].map((item) => item.dataset.number);
  list.replaceChildren(
    ...rows.map((r) => {
      const item = node('details'),
        summary = node('summary'),
        name = node('span');
      item.dataset.number = r.number;
      item.open = expanded.includes(r.number);
      name.append(node('strong', '对话 ' + r.number), node('small', `${r.model} · 账号 ${r.account}`));
      summary.append(name, node('span', r.conflict ? '接续失败' : r.recovered ? '已恢复' : '需原账号'));
      const button = node('button', '查看此对话日志', 'vane-button');
      button.onclick = () => logs(p.id, r.number);
      item.append(
        summary,
        node(
          'p',
          time(r.at) +
            ' · ' +
            (r.conflict
              ? `尝试 ${label(r.conflict)} 时被拒绝。请回到原账号，或在 Codex 新开对话。`
              : '仍需保留生成压缩项的账号或 Key。'),
        ),
        button,
      );
      return item;
    }),
  );
}
function notifications() {
  for (const row of data.events) {
    if (lastEvent != null && row.id > lastEvent && row.notify) {
      eventTarget = row;
      el('event-bar').hidden = false;
      el('event-bar').firstElementChild.textContent = `${label(row.provider)} · 对话 ${row.number} · ${row.detail}`;
    }
  }
  lastEvent = data.events.at(-1)?.id || 0;
}
el('event-dismiss').onclick = () => (el('event-bar').hidden = true);
el('event-link').onclick = () => {
  if (!data.channels.some((p) => p.id === eventTarget.provider)) return logs('', eventTarget.number);
  window.kcsFocus(eventTarget.provider, 'restricted');
  const row = el('restricted-list').querySelector(`[data-number="${eventTarget.number}"]`);
  if (row) {
    row.open = true;
    row.scrollIntoView({ block: 'center' });
  }
  el('event-bar').hidden = true;
};
function render() {
  el('sync-state').textContent = '已刷新 ' + new Date().toLocaleTimeString();
  el('version').textContent = el('about-version').textContent = 'v' + data.version;
  el('main-port').textContent = data.port;
  el('provider-refresh').value = data.settings.refresh;
  el('show-paths').checked = data.settings.paths;
  window.setComponentTheme(data.settings.theme);
  document.querySelector(`[name=general-theme][value=${data.settings.theme}]`).checked = true;
  if (!current()) selected = data.channels[0]?.id;
  const p = current();
  el('no-providers').hidden = !!p;
  el('provider-workspace').hidden = !p;
  renderChannels();
  if (p) {
    el('provider-title').textContent = p.name;
    el('channel-endpoint').textContent = p.host;
    el('channel-warning').hidden = !p.native;
    el('channel-compression').textContent =
      (p.native ? '供应商原生压缩' : 'Magpie 摘要') +
      ' · ' +
      (p.result?.read ? '续聊通过' : p.result?.error ? '待查' : '未验证');
    el('channel-native-state').textContent = saved(p.id)?.enabled ? '已启用' : '未启用';
    el('alert-state').textContent = p.alerts.enabled ? '已开启' : '未开启';
    el('provider-icon').src = icon(p);
    el('provider-host').textContent = p.host;
    el('check-route').textContent = p.id + ' · ' + p.auth;
    el('channel-native').hidden = !p.krill;
    if (!p.krill && !el('view-native').hidden) expand(el('channel-native'), false);
    report(p);
    records(p);
    nativeForm(p);
    for (const input of document.querySelectorAll('[data-alert]')) {
      input.checked = !!p.alerts[input.dataset.alert];
      input.disabled = input.dataset.alert !== 'enabled' && !p.alerts.enabled;
    }
  }
  window.dispatchEvent(new Event('kcs-status'));
  gateway();
  notifications();
  showLog();
  syncVaneSelects(document);
}
async function refresh() {
  if (loading) return loading;
  const tag = ++generation;
  loading = api('overview')
    .then(async (next) => {
      if (tag !== generation) return;
      data = next;
      lastRefresh = Date.now();
      render();
      try {
        if (!window.kcsRefresh) await window.startKcs(await api('models', { action: 'list' }));
        else await window.kcsRefresh();
      } catch (e) {
        el('save-status').textContent = '模型读取失败，请刷新';
        console.error('Quill model workspace', e.message);
      }
      pluginStartup.ready();
    })
    .catch(() => {
      if (!data) pluginStartup.fail('无法读取供应商。请检查 Magpie 和 Quill 服务后重试。');
      else el('sync-state').textContent = '刷新失败，请重试';
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}
async function update(payload) {
  try {
    const next = await api('update', payload);
    generation++;
    data = next;
    render();
    return true;
  } catch (e) {
    notice(messages[e.code] || messages.updateFailed, 'warning');
    await refresh();
    return false;
  }
}
for (const id of ['check-model', 'check-mode'])
  el(id).onchange = () => {
    const model = el('check-model').value,
      mode = el('check-mode').value;
    if (model) {
      el('run-check').disabled = true;
      el('check-mode').disabled = el('check-model').disabled = true;
      update({ action: 'preference', ids: [selected], options: { model, mode } });
    }
  };
el('run-check').onclick = async () => {
  const id = selected;
  if (running.has(id)) return;
  const payload = {
    action: 'verify',
    id,
    stamp: current().stamp,
    model: el('check-model').value,
    mode: el('check-mode').value,
  };
  running.add(id);
  render();
  try {
    await update(payload);
  } finally {
    running.delete(id);
    render();
  }
};
el('cancel-check').onclick = () => update({ action: 'cancel', id: selected });
el('refresh-providers').onclick = async (e) => {
  if (loading) return;
  const release = beginButtonActivity(e.currentTarget, '刷新中', e.currentTarget);
  try {
    await refresh();
  } finally {
    release();
  }
};
function saveGeneral(theme = data.settings.theme) {
  return update({
    action: 'general',
    options: { theme, refresh: Number(el('provider-refresh').value), paths: el('show-paths').checked },
  });
}
for (const id of ['provider-refresh', 'show-paths']) el(id).onchange = () => saveGeneral();
for (const option of document.querySelectorAll('[name=general-theme]'))
  option.onchange = () => saveGeneral(option.value);
el('theme-picker').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-theme-choice]');
  if (btn) saveGeneral(btn.dataset.themeChoice);
});
function saved(id) {
  const rule = data.gateway.options.profiles.find((x) => x.providers.includes(id));
  return { enabled: !!rule?.enabled, endpoint: rule?.endpoint || 'inherit', address: rule?.address || '' };
}
function valid(p, option) {
  if (option.endpoint === 'inherit') return !!p.backend || !option.enabled;
  return /^https:\/\/(api-slb\.kbsfdxc\.net|api\.kbsfdxc\.(net|com))\/backend-api\/codex\/?$/.test(option.address);
}
function nativeForm(p) {
  const draft = drafts.get(p.id),
    value = draft?.value || saved(p.id);
  if (draft && JSON.stringify(draft.baseline) === JSON.stringify(saved(p.id)))
    draft.revision = data.gateway.revision;
  el('enabled').checked = value.enabled;
  el('endpoint').value = value.endpoint;
  el('custom-field').hidden = value.endpoint !== 'custom';
  el('address').value = value.address;
  el('address-info').textContent =
    value.endpoint === 'inherit'
      ? p.backend || '源地址不含原生工具路径。启用前请选择自定义地址。'
      : '使用 Krill 官方 HTTPS 后端，路径为 /backend-api/codex。';
  el('native-status').textContent = !valid(p, value) ? '后端地址不可用' : draft ? '有未保存的更改' : '已保存在 Quill';
  el('discard').disabled = !draft;
  el('apply').disabled = !draft || !valid(p, value);
  el('copy-native').disabled = !!draft || !data.channels.some((c) => c.krill && c.id !== selected);
  el('copy-alerts').disabled = data.channels.length < 2;
  el('native-reasons').textContent =
    `${data.gateway.running ? '实验网关正在监听' : '实验网关未启动，尚未转发'} · ${saved(p.id).enabled ? '已启用渠道规则' : '渠道规则已停用'}。请在日志中核对实际回执。`;
}
function edit() {
  const value = {
    enabled: el('enabled').checked,
    endpoint: el('endpoint').value,
    address: el('address').value.trim(),
  };
  if (JSON.stringify(value) === JSON.stringify(saved(selected))) drafts.delete(selected);
  else
    drafts.set(selected, {
      value,
      baseline: drafts.get(selected)?.baseline ?? saved(selected),
      revision: drafts.get(selected)?.revision ?? data.gateway.revision,
    });
  nativeForm(current());
  syncVaneSelects(document);
}
el('enabled').onchange = el('endpoint').onchange = el('address').oninput = edit;
el('discard').onclick = () => {
  drafts.delete(selected);
  render();
};
el('apply').onclick = async (e) => {
  e.preventDefault();
  const id = selected,
    draft = drafts.get(id);
  if (!draft) return;
  if (await update({ action: 'native', ids: [id], revision: draft.revision, options: draft.value })) {
    if (drafts.get(id) === draft) drafts.delete(id);
    render();
    notice('已保存原生工具设置。');
  }
};
for (const checkbox of document.querySelectorAll('[data-alert]'))
  checkbox.onchange = () => {
    const options = Object.fromEntries(
      [...document.querySelectorAll('[data-alert]')].map((i) => [i.dataset.alert, i.checked]),
    );
    update({ action: 'alerts', ids: [selected], options });
  };
// Build the picker off-document so a sandboxed frame never requests autofocus at startup.
const pickerHost = document.createElement('div');
const picker = mountVaneNodePicker(pickerHost, {
  role: 'copy-channel',
  label: '目标渠道',
  mode: 'multiple',
  selectedLabel: '已选择',
  entries: [],
  eligible: 'available',
  statuses: { available: '可选择', pending: '有未保存的更改' },
  sortOptions: { name: '名称升序' },
  getIcon: icon,
  onChange(_, ids) {
    batch.ids = ids;
    compare();
  },
});
pickerHost.querySelector('[autofocus]')?.removeAttribute('autofocus');
el('copy-picker').append(pickerHost);
function compare() {
  const { entries, ids, action, options } = batch;
  picker.update({ entries, selected: ids, limit: Infinity, tallies: new Map() });
  const diff = el('copy-diff');
  diff.replaceChildren();
  diff.hidden = !ids.length;
  batch.changes = [];
  const fieldNames = {
    enabled: '启用',
    first: '首次压缩',
    conflict: '接续失败',
    recovered: '恢复接续',
    endpoint: '后端',
    address: '地址',
  };
  const describe = (x) =>
    ({ true: '开', false: '关', inherit: '源供应商地址', custom: '自定义地址' })[x] || x || '未设置';
  let invalid = false;
  for (const id of ids) {
    const p = entries.find((p) => p.id === id),
      before = action === 'native' ? saved(id) : p.alerts;
    const fields = Object.keys(options).filter((key) => options[key] !== before[key]);
    const group = node('section');
    group.append(node('strong', p.name));
    if (!fields.length) group.append(node('p', '设置相同，将跳过。', 'helper'));
    else batch.changes.push(id);
    for (const field of fields)
      group.append(
        node('p', `${fieldNames[field]}　${describe(before[field])} → ${describe(options[field])}`, 'helper'),
      );
    if (action === 'native' && !valid(p, options)) {
      invalid = true;
      group.append(node('p', '此渠道的源地址不可用。', 'helper'));
    }
    diff.append(group);
  }
  el('copy-warning').textContent = invalid ? '请调整目标渠道。' : `将更新 ${batch.changes.length} 个渠道`;
  el('copy-confirm').disabled = invalid || !batch.changes.length;
}
for (const action of ['alerts', 'native'])
  el('copy-' + action).onclick = () => {
    const native = action === 'native';
    const entries = data.channels
      .filter((p) => p.id !== selected && (!native || p.krill))
      .map((p) => ({ ...p, key: p.id, status: native && drafts.has(p.id) ? 'pending' : 'available' }));
    batch = {
      action,
      entries,
      ids: [],
      options: native ? saved(selected) : current().alerts,
      revision: data.gateway.revision,
    };
    el('copy-summary').textContent =
      `从 ${current().name} 复制${native ? '原生工具设置' : '通知设置'}。不复制凭据、对话或验证记录。`;
    el('copy-picker').querySelector('[type=search]').value = '';
    compare();
    el('copy-dialog').showModal();
  };
el('copy-cancel').onclick = () => el('copy-dialog').close();
el('copy-confirm').onclick = async () => {
  const { action, changes: ids, options, revision } = batch;
  if (await update({ action, ids, options, revision })) {
    el('copy-dialog').close();
    notice('已应用渠道设置。');
  }
};
function gateway() {
  const g = data.gateway;
  el('gateway-state').textContent = g.running ? '运行中' : g.error ? messages[g.error] || '启动失败' : '已关闭';
  el('gateway-enabled').checked = g.running;
  el('gateway-autostart').checked = g.options.autoStart;
  el('connection-state').textContent = g.receivedAt ? time(g.receivedAt) : '暂无请求';
  el('connection-detail').textContent = '仅统计经实验地址接入的请求。';
  el('gateway-url').textContent = g.address;
  if (!el('gateway-port').dataset.edited) el('gateway-port').value = g.options.port;
  el('apply-gateway-port').disabled = Number(el('gateway-port').value) === g.options.port;
}
async function command(action, options) {
  if (data.gateway.running && (action === 'stop' || options?.port != null)) {
    const dialog = el('confirm-change');
    dialog.returnValue = '';
    dialog.showModal();
    await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
    if (dialog.returnValue !== 'ok') {
      gateway();
      return;
    }
  }
  try {
    data.gateway = await api('command', { action, options, revision: data.gateway.revision });
    delete el('gateway-port').dataset.edited;
    el('gateway-port-feedback').textContent = '';
    gateway();
    notice('网关状态已更新。');
  } catch (e) {
    el('gateway-port-feedback').textContent = messages[e.code] || messages.updateFailed;
    notice(messages[e.code] || messages.updateFailed, 'warning');
    await refresh();
  }
}
el('gateway-enabled').onchange = (e) => command(e.target.checked ? 'start' : 'stop');
el('gateway-autostart').onchange = (e) => command('save', { autoStart: e.target.checked });
el('gateway-port').oninput = (e) => {
  e.target.dataset.edited = '1';
  gateway();
};
el('apply-gateway-port').onclick = (e) => {
  e.preventDefault();
  command('save', { port: Number(el('gateway-port').value) });
};
el('check-gateway').onclick = async () => {
  await refresh();
  const state = await api('health').catch(() => ({}));
  el('gateway-state').textContent = { healthy: '运行中', stopped: '已关闭' }[state.health] || '未检测到响应';
};
el('copy-gateway-url').onclick = async () => {
  try {
    await navigator.clipboard.writeText(data.gateway.address);
    notice('已复制实验地址。');
  } catch {
    const range = document.createRange();
    range.selectNodeContents(el('gateway-url'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    notice('已选中地址，请手动复制。');
  }
};
function logs(id, number) {
  logThread = number;
  el('request-provider').value = id;
  el('request-filter').value = 'all';
  syncVaneSelects(modal);
  settings('log');
}
for (const id of ['check-log', 'native-log', 'restrictions-log']) el(id).onclick = () => logs(selected);
const scrollArea = el('request-scroll');
let follow = true;
function followLatest(value) {
  follow = value;
  el('request-follow').setAttribute('aria-pressed', String(follow));
  el('request-latest').hidden = follow;
  if (follow) scrollArea.scrollTop = scrollArea.scrollHeight;
}
function showLog() {
  if (!modal.open || el('panel-log').hidden) return;
  const provider = el('request-provider').value,
    kind = el('request-filter').value;
  const logs = [...data.events, ...data.legacy.map((r) => ({ ...r, kind: 'native', provider: r.provider }))]
    .sort((a, b) => a.time - b.time)
    .slice(-100);
  const filtered = logs.filter(
    (r) =>
      (!provider || provider === r.provider) &&
      (!logThread || logThread === r.number) &&
      (kind === 'all' ||
        kind === r.kind ||
        (kind === 'failed' && r.failed) ||
        (kind === 'compact' && ['first', 'conflict', 'recovered', 'unknown'].includes(r.kind))),
  );
  el('thread-filter').hidden = !logThread;
  el('thread-filter-label').textContent = '对话 ' + logThread;
  el('request-empty').hidden = !!filtered.length;
  el('request-empty').textContent = '暂无匹配的记录';
  el('request-rows').replaceChildren(
    ...filtered.map((r) => {
      const li = node('li', null, 'request-row'),
        info = node('span', r.operation || labels[r.kind], 'request-operation');
      info.append(
        node('small', [label(r.provider), r.number && '对话 ' + r.number, r.detail].filter(Boolean).join(' · ')),
      );
      const status = node('span', r.result || (r.failed ? '失败' : '已记录'), 'request-result');
      status.append(node('small', `${r.kind === 'check' ? 'HTTP' : '未知'} → ${r.transport || '未知'}`));
      li.append(node('time', time(r.time)), info, status);
      return li;
    }),
  );
  if (follow) scrollArea.scrollTop = scrollArea.scrollHeight;
}
el('request-provider').onchange = el('request-filter').onchange = () => {
  logThread = null;
  showLog();
};
el('clear-thread').onclick = () => {
  logThread = null;
  showLog();
};
el('request-follow').onclick = () => followLatest(!follow);
el('request-latest').onclick = () => followLatest(true);
scrollArea.onscroll = () => {
  if (follow && scrollArea.scrollHeight - scrollArea.scrollTop - scrollArea.clientHeight > 3) followLatest(false);
};
mountVaneSelects(document);
refresh();
setInterval(() => {
  if (!data || document.hidden || loading || (batch && el('copy-dialog').open)) return;
  const busy = running.size || data.channels.some((p) => p.result && !p.result.complete);
  const seconds = busy ? 1 : data.settings.refresh;
  if (seconds && Date.now() - lastRefresh >= seconds * 1000) refresh();
}, 1000);

for (const button of el('confirm-change').querySelectorAll('button'))
  button.onclick = () => el('confirm-change').close(button.value);
for (const [field, button] of [
  ['gateway-port', 'apply-gateway-port'],
  ['address', 'apply'],
])
  el(field).onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el(button).click();
    }
  };
