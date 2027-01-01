'use strict';

function createVisibility({ models, current, vendor, render, notice, esc, flush, writable, api, reasonText }) {
  const $ = (id) => document.getElementById(id);
  const target = $('visibility-client');
  const client = () => target.value;
  const key = (m) => m.vendor + '/' + m.id;
  const agent = () => ({ Codex: 'codex', 'Claude Code': 'claude', OpenCode: 'opencode' })[client()];
  let busy = false,
    state;
  const empty = { channels: new Set(), exceptions: new Set(), reasons: new Map() };
  const profile = () => (state?.agent === agent() ? state : empty);
  const put = (data) => {
    state = {
      ...data,
      exceptions: new Set(data.exceptions),
      channels: new Set(data.channels),
      reasons: new Map(data.reasons),
    };
  };
  const reason = (id) => (!id ? null : profile() === empty ? 'unknown' : profile().reasons.get(id));
  const included = () => true;
  const powerBlock = (m) => (m.disabled || !writable ? '请在 Magpie 检查渠道与全局启停权限。' : '');
  async function refresh() {
    if (busy) return false;
    const a = agent(),
      old = state;
    let data;
    try {
      data = await api('models', { action: 'visibility', agent: a });
      if (busy || old !== state || agent() !== a) return false;
      if (data.pending)
        data = await api('models', { action: 'visibilityRefresh', agent: a, listRevision: data.revision });
    } catch {
      if (old === state && agent() === a) state = null;
      return !!old;
    }
    if (!busy && old === state && agent() === a) {
      put(data);
      return old?.revision !== data.revision;
    }
    return false;
  }
  async function save(change, message, focus, undoRevision) {
    if (busy || !state) return;
    const a = agent(),
      previous = state;
    busy = true;
    const area = $('model-page');
    area.inert = true;
    $('save-status').textContent = '正在更新 ' + client() + ' 列表…';
    try {
      await flush();
      const data = await api('models', {
        action: undoRevision ? 'visibilityUndo' : 'visibilityApply',
        agent: a,
        listRevision: undoRevision || previous.revision,
        ...change,
      });
      put(data);
      render();
      $('save-status').textContent = 'Magpie 已读回';
      notice(
        message,
        undoRevision ? null : () => save({}, client() + ' · 已撤销列表更改', null, data.revision),
        $('model-table'),
      );
    } catch (e) {
      try {
        put(await api('models', { action: 'visibility', agent: a }));
      } catch {
        state = null;
      }
      render();
      $('save-status').textContent = '请核对列表';
      notice(reasonText(e), null, $('model-table'));
    } finally {
      busy = false;
      area.inert = false;
      focus?.()?.focus({ preventScroll: true });
    }
  }
  const paths = {
    shown: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    hidden:
      '<path d="m3 3 18 18M9.6 5.3Q10.8 5 12 5c6.4 0 10 7 10 7s-.8 1.6-2.4 3.2M6.2 6.5C3.6 8.4 2 12 2 12s3.6 7 10 7c2 0 3.6-.5 5-1.4M10 10a3 3 0 0 0 4 4"/>',
    stopped: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
    unknown: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 3h.01"/>',
    locked: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    partial:
      '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><path fill="currentColor" stroke="none" d="M12 8a4 4 0 0 0 0 8Z"/>',
  };
  const icon = (name) =>
    `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
  function batch(selections, visible, applying) {
    const group = $('batch-list');
    group.hidden = applying || !selections.size;
    if (group.hidden) return;
    const selected = visible.filter((m) => selections.has(m));
    const eligible = selected.filter((m) => !reason(m.vendor) && ['shown', 'hidden'].includes(result(m)));
    const skipped = selected.length - eligible.length;
    const outside = selections.size - selected.length;
    $('batch-client').textContent = client();
    for (const hide of [false, true]) {
      const button = $(hide ? 'batch-hide' : 'batch-show');
      const action = hide ? '隐藏' : '显示';
      const count = eligible.filter((m) => result(m) === (hide ? 'shown' : 'hidden')).length;
      button.textContent = action + ' ' + count;
      button.disabled = !count;
      button.title =
        '仅在 ' +
        client() +
        ' 列表' +
        action +
        '当前结果中的 ' +
        count +
        ' 个模型。' +
        (outside ? '筛选外 ' + outside + ' 项不变。' : '') +
        (skipped ? '跳过 ' + skipped + ' 项受限或不可用模型。' : '');
      button.setAttribute('aria-label', button.title);
      button.onclick = () => {
        const changed = eligible
          .filter((m) => selections.has(m) && !reason(m.vendor) && result(m) === (hide ? 'shown' : 'hidden'))
          .map(key);
        if (!changed.length) return;
        save(
          { keys: changed, hide },
          client() +
            ' · 已' +
            action +
            ' ' +
            changed.length +
            ' 项' +
            (skipped ? '，跳过 ' + skipped + ' 项' : '') +
            (outside ? '，筛选外 ' + outside + ' 项不变' : ''),
        );
      };
    }
    return skipped;
  }
  const blocked = {
    get locked() {
      return profile().hasProfiles
        ? '已有 Magpie 配置档，列表只读。请在 Magpie 的客户端设置中调整。'
        : '当前列表只读，请在 Magpie 的客户端设置中调整。';
    },
    stopped: '渠道已停用，请先在 Magpie 中启用渠道。',
    unknown: '暂时无法读取列表状态，已保留原设置。',

    empty: '此渠道还没有模型。',
  };
  function result(m) {
    const id = m.vendor,
      state = reason(id),
      manual = profile().exceptions.has(key(m));
    if (state === 'stopped') return 'stopped';
    if (current(m).state === '禁用') return 'disabled';
    if (state === 'unknown') return 'unknown';
    if (profile().channels.has(id)) return 'channel';
    return manual ? 'hidden' : 'shown';
  }
  const mutedChannel = (status) => ['channel', 'disabled', 'none', 'stopped'].includes(status);
  function summary(id) {
    const rows = models.filter((m) => included(m) && (!id || m.vendor === id)),
      total = rows.length;
    const n = rows.filter((m) => result(m) === 'shown').length;
    const why = reason(id),
      hidden = profile().channels.has(id),
      unknown = rows.some((m) => result(m) === 'unknown');
    const ratio = unknown ? '—/' + total : total ? n + '/' + total : '—';
    const status =
      why ||
      (hidden
        ? 'channel'
        : !total
          ? 'empty'
          : unknown
            ? 'unknown'
            : n === total
              ? 'shown'
              : n
                ? 'partial'
                : rows.every((m) => result(m) === 'disabled')
                  ? 'disabled'
                  : 'none');
    const restoreCount = rows.filter(
      (m) => current(m).state !== '禁用' && !profile().exceptions.has(key(m)),
    ).length;
    const title = {
      shown: '全部可见',
      partial: '部分可见',
      none: rows.every((m) => result(m) === 'hidden') ? '全部单独隐藏' : '逐项隐藏或禁用',
      channel: '渠道已隐藏',
      disabled: '全部已禁用',
      unknown: '未读回',
      empty: '无模型',
      stopped: '已停用',
      locked: '只读',
    }[status];
    const symbol = { channel: 'hidden', none: 'hidden', disabled: 'stopped', empty: 'unknown' }[status] || status;
    return {
      status,
      muted: mutedChannel(status),
      why,
      hidden,
      ratio,
      title,
      symbol,
      restoreCount,
      total,
      description: `${client()} · ${title} ${ratio}`,
    };
  }
  function setHidden(set, id, hide, message, restoreFocus) {
    return save(set === profile().channels ? { channel: id, hide } : { keys: [id], hide }, message, restoreFocus);
  }
  function toggleChannel(id, focus) {
    const s = summary(id);
    if (s.why) return;
    setHidden(
      profile().channels,
      id,
      !s.hidden,
      `${client()} · ${vendor(id).name} ${s.hidden ? '已恢复原有模型选择' : '已隐藏，保留单独选择'}`,
      focus,
    );
  }
  function rail(id) {
    const s = summary(id);
    if (!id) return `<small title="${esc(s.description)}">${s.ratio}</small>`;
    return `<button type="button" class="vane-button visibility-rail" data-row-action data-id="${esc(id)}" data-status="${s.status}" ${s.why ? 'disabled' : ''} title="${esc(s.description + ' · ' + (blocked[s.why] || (s.hidden ? '恢复渠道' : '隐藏渠道')))}" aria-label="${esc(vendor(id).name + ' · ' + s.description + ' · ' + (s.hidden ? '恢复渠道' : '隐藏渠道'))}" aria-pressed="${!s.hidden}">${icon(s.symbol)}<small>${s.status === 'empty' || s.status === 'stopped' ? s.title : s.ratio}</small></button>`;
  }
  function connectRail(btn, id) {
    btn.closest('.vendor-line').classList.toggle('visibility-muted', mutedChannel(btn.dataset.status));
    btn.onclick = () =>
      toggleChannel(id, () =>
        Array.from(document.querySelectorAll('.visibility-rail')).find((b) => b.dataset.id === id),
      );
  }
  function channel(id) {
    const s = summary(id),
      toggle = $('visibility-toggle');
    toggle.closest('.channel-basics').classList.toggle('visibility-muted', s.muted);
    $('visibility-label').textContent = `在 ${client()} 中显示`;
    $('visibility-summary').textContent = `${s.title} ${s.ratio}`;
    $('visibility-summary').dataset.status = s.status;
    $('visibility-hint').textContent =
      blocked[s.why] ||
      (s.hidden
        ? `恢复后显示 ${s.restoreCount}/${s.total} 个模型，保留单独选择。`
        : '隐藏只影响列表，按完整 ID 仍可能调用。');
    toggle.checked = !s.hidden && !['empty', 'stopped', 'unknown'].includes(s.why);
    toggle.disabled = !!s.why;
    toggle.hidden = ['unknown', 'empty'].includes(s.why);
    toggle.setAttribute('aria-label', `${vendor(id).name} · 在 ${client()} 中显示`);
    toggle.onchange = () => toggleChannel(id, () => toggle);
  }
  function row(m, button, enable) {
    const state = result(m),
      why = state === 'disabled' ? powerBlock(m) : reason(m.vendor),
      individual = profile().exceptions.has(key(m));
    const [glyph, label, info] = {
      shown: ['shown', '可见', '单独隐藏此模型'],
      hidden: ['hidden', '隐藏', '已单独隐藏，点击重新显示'],
      channel: ['hidden', '随渠道', individual ? '随渠道隐藏，恢复渠道后仍单独隐藏' : '随渠道隐藏，先恢复渠道显示'],
      disabled: ['stopped', '禁用', '点击为所有客户端重新启用，保留原有列表选择'],
      stopped: ['stopped', '停用', blocked.stopped],
      unknown: ['unknown', '未知', blocked.unknown],
    }[state];
    button.dataset.status = state;
    button.innerHTML = icon(why === 'locked' ? 'locked' : glyph);
    button.title = `${client()} · ${blocked[why] || why || info}`;
    button.setAttribute('aria-label', `${vendor(m.vendor).name} · ${m.id} · ${label} · ${button.title}`);
    if (state === 'shown' || state === 'hidden') button.setAttribute('aria-pressed', String(state === 'shown'));
    else button.removeAttribute('aria-pressed');
    button.disabled = !!why;
    const line = button.closest('.model-line');
    line.dataset.visibility = state;
    line.classList.toggle('visibility-muted', ['hidden', 'channel', 'stopped', 'disabled'].includes(state));
    if (state === 'disabled') {
      button.onclick = enable;
      return;
    }
    if (state === 'channel') {
      button.onclick = () =>
        notice(client() + ' · ' + vendor(m.vendor).name + ' 已隐藏，请先在渠道栏恢复显示。', null, line);
      return;
    }
    button.onclick = () =>
      setHidden(
        profile().exceptions,
        key(m),
        !individual,
        `${client()} · ${current(m).name} ${individual ? '已显示' : '已隐藏'}，其他客户端不变`,
        () => (button.isConnected ? button : $('model-filters').querySelector('.vane-select-trigger')),
      );
  }
  target.onchange = async () => {
    $('model-message').hidden = true;
    await refresh();
    render();
  };
  return {
    result,
    summary,
    rail,
    connectRail,
    channel,
    row,
    included,
    client,
    reason,
    powerBlock,
    batch,
    refresh,
  };
}
