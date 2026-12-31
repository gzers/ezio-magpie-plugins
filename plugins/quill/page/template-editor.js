'use strict';
window.createKcsEditor = ({
  workspace,
  persist,
  $,
  models,
  vendors,
  vendor,
  templates,
  grip,
  enableOrder,
  drawOrderRows,
  reorder,
  moved,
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
  openModel,
  selections,
  visibleModels,
  powerBlock,
  pickTargets,
  canDeclare,
  renderFields,
}) => {
  const { copy, defaults, condition, template, resolve, validate, matches, source } = KcsRules;
  let seq = 0,
    selected,
    dirty = false,
    draft,
    history = new Map();
  const reserve = (t) => ({ ...copy(t), uid: ++seq, rev: 1 });
  templates.push(...workspace.templates);
  history = new Map(workspace.history);
  seq = Math.max(0, ...templates.map((t) => t.uid));
  const plan = (m, set, options = {}) =>
    resolve(m, set, {
      powerBlock: powerBlock(m),
      declare: canDeclare(),
      provider: vendor(m.vendor).name,
      ...options,
    });
  function write(rows) {
    for (const r of rows)
      if (r.changed) {
        r.m.binding = r.binding;
        r.m.skipAuto = r.skipAuto;
        r.m.overrides = r.overrides;
      }
  }
  // Auto-matching changes inherited values only. Keep an undo limited to this batch.
  let lastAuto = [];
  function autoApply(targets) {
    const rows = targets.map((m) => plan(m, templates));
    const changed = rows.filter((r) => r.changed && !r.conflict);
    if (changed.length) {
      lastAuto = changed.map(({ m, binding }) => ({ m, before: m.binding, after: binding }));
      write(changed);
    }
    return { rows, count: changed.length, conflicts: rows.filter((r) => r.conflict).length };
  }
  const initialAuto = autoApply(models);
  const eligible = () => lastAuto.filter(({ m, after }) => models.includes(m) && m.binding === after);
  // A later manual value may depend on the new template, e.g. output > the original context.
  const undoIssue = ({ m, before }) => KcsRules.issue({ ...m.base, ...before?.patch, ...m.overrides });
  const reversible = () => eligible().filter((entry) => !undoIssue(entry));
  function undoAuto(batch = reversible()) {
    for (const { m, before } of batch) {
      m.binding = before;
      // Don't immediately reapply the same automatic changes on refresh.
      m.skipAuto = true;
    }
    lastAuto = lastAuto.filter((entry) => !batch.includes(entry));
  }
  const groups = [
    ['gpt', 'OpenAI', 'library/openai.svg'],
    ['claude', 'Claude', 'library/claude-color.svg'],
    ['deepseek', 'DeepSeek', 'library/deepseek-color.svg'],
    ['local', '国产模型', 'library/qwen-color.svg'],
    ['custom', '自定义模板', null],
  ];
  const initialGroups = groups.slice();
  const orderedTemplates = () => groups.flatMap(([id]) => templates.filter((t) => t.group === id));
  groups.sort((a, b) => workspace.groups.indexOf(a[0]) - workspace.groups.indexOf(b[0]));
  const folded = new Set();
  let view = 'detail';
  const choose = (t) => {
    view = 'detail';
    folded.delete(t.group);
    selected = t;
    draft = copy(t);
    dirty = false;
  };
  choose(templates[0] || template(''));
  const section = $('template-detail'),
    library = $('library-templates'),
    total = $('template-total');
  const doClick = (id, fn) => {
    const e = $(id);
    if (e) e.onclick = fn;
  };
  const banner = (s, bad = false) => {
    const el = $('tpl-status');
    el.textContent = s;
    el.dataset.bad = bad;
    el.setAttribute('role', 'status');
  };
  const reason = (r) =>
    [
      r.family,
      r.version,
      r.include,
      r.exclude && '排除 ' + r.exclude,
      r.exact,
      ...r.vendors.map((id) => vendor(id)?.name || id),
    ]
      .filter(Boolean)
      .join(' · ');
  const patchText = (p) =>
    Object.entries(p)
      .map(([k, v]) => labels[k] + ' ' + fmt(k, v))
      .join(' · ');
  const versions = () => history.get(selected.uid) || [];
  function snapshot() {
    const list = templates.slice(),
      h = new Map(history),
      target = selected,
      old = models.map((m) => [m, m.binding, m.skipAuto, m.overrides]);
    return () => {
      templates.splice(0, templates.length, ...list);
      history = h;
      choose(target?.uid ? target : templates[0] || template(''));
      for (const [m, b, skip, o] of old) {
        m.binding = b;
        m.skipAuto = skip;
        m.overrides = o;
      }
    };
  }
  function done(msg, restore) {
    dialog.close();
    render();
    notice(msg, restore);
  }
  function confirmDiscard(cb) {
    if (!dirty) return cb();
    open(
      '未保存的模板修改',
      '<p>离开后将丢弃当前模板草稿。</p>',
      button('继续编辑', 'keep-draft') + button('放弃修改', 'drop-draft'),
    );
    doClick('keep-draft', () => dialog.close());
    doClick('drop-draft', () => {
      dialog.close();
      cb();
    });
  }
  function visit(t) {
    choose(t);
    $('template-search').value = '';
    draw();
    window.scrollTo(0, 0);
    if (!t.uid) $('tpl-name').focus();
  }
  const linked = (t) => (t.uid ? models.filter((m) => m.binding?.uid === t.uid) : []);
  const exceptions = () => {
    const unmatched = [],
      conflicts = [];
    for (const m of models) {
      const r = plan(m, templates);
      if (r.conflict) conflicts.push(r);
      else if (!m.binding && !m.skipAuto && !r.binding) unmatched.push(r);
    }
    return { unmatched, conflicts };
  };
  const filterTitles = { all: '全部模板', unmatched: '未匹配模型', conflicts: '匹配冲突' };
  const entry = (type, name, n, active) =>
    `<button type="button" class="${type}" aria-pressed="${active}"><strong>${esc(name)}</strong><small>${n}</small></button>`;
  function applyOrder(nextGroups, nextTemplates) {
    const priorGroups = groups.slice(),
      priorTemplates = templates.slice();
    function replace(g, t) {
      groups.splice(0, groups.length, ...g);
      templates.splice(0, templates.length, ...t);
    }
    replace(nextGroups, nextTemplates);
    draw();
    notice('已调整模板顺序，模型顺序和匹配优先级保持不变。', () => replace(priorGroups, priorTemplates));
  }
  function wireOrder(rows, items, source) {
    enableOrder(
      library,
      source,
      rows,
      items,
      (from, to, keyboard) => {
        const next = reorder(source, items, moved(items, from, to));
        const selector = source === groups ? '.tpl-sort-group' : '.tpl-sort-row';
        const key = rows[from].dataset.key;
        const pos = [library.scrollTop, library.scrollLeft];
        applyOrder(source === groups ? next : groups, source === templates ? next : templates);
        library.scrollTo(pos[1], pos[0]);
        const grip = library.querySelector(selector + '[data-key="' + key + '"] > .order-grip');
        if (keyboard) grip.focus({ preventScroll: true });
        grip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      },
      library,
    );
  }
  const familyMark = (file) =>
    file
      ? `<img alt="" width="16" height="16" src="${esc(iconUrl(file))}">`
      : '<span class="custom-mark" aria-hidden="true">◇</span>';
  doClick('sort-templates', () => {
    let nextGroups = groups.slice(),
      nextTemplates = templates.slice();
    const collapsed = new Set();
    open(
      '模板排序',
      '<p class="model-hint order-intro">拖动厂商可整组移动，模型族只能在组内排序。应用后不会自动重排模型。</p><div id="order-list" class="tpl-order-tree"></div>',
      button('恢复默认', 'default-order') + button('取消', 'model-discard') + button('应用排序', 'commit', true),
    );
    const root = $('order-list');
    const same = (a, b) => a.every((v, i) => v === b[i]);
    const within = (id) => nextTemplates.filter((t) => t.group === id);
    function updateActions() {
      $('commit').disabled = same(groups, nextGroups) && same(templates, nextTemplates);
      $('default-order').disabled =
        same(initialGroups, nextGroups) &&
        nextGroups.every(([id]) => within(id).every((t, i, items) => !i || items[i - 1].uid < t.uid));
    }
    function familyRows(container, id) {
      const items = within(id);
      drawOrderRows(
        container,
        templates,
        items,
        (t) => ({ name: t.name, hint: linked(t).length + ' 个关联模型' }),
        (from, to) => {
          nextTemplates = reorder(nextTemplates, items, moved(items, from, to));
          familyRows(container, id);
          updateActions();
        },
        {
          prefix: 'family-' + id + '-',
          decorate(entry, t) {
            entry.dataset.uid = t.uid;
            entry.querySelector('strong').title = t.name;
            const count = entry.querySelector('small');
            count.title = count.textContent;
            count.setAttribute('aria-label', count.title);
            count.textContent = linked(t).length;
            return entry;
          },
        },
      );
    }
    function groupBlock(header, [id, title, file]) {
      const block = document.createElement('section');
      block.dataset.group = id;
      const children = document.createElement('div');
      children.id = 'order-children-' + id;
      children.className = 'tpl-order-children';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'tpl-order-toggle';
      toggle.innerHTML = familyMark(file) + `<strong>${esc(title)}</strong>`;
      toggle.setAttribute('aria-controls', children.id);
      const sync = () => {
        children.hidden = collapsed.has(id);
        toggle.setAttribute('aria-expanded', String(!children.hidden));
      };
      toggle.onclick = () => {
        collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
        sync();
      };
      sync();
      header.querySelector('.order-label').replaceWith(toggle);
      block.append(header, children);
      familyRows(children, id);
      return block;
    }
    function refreshOrder() {
      const visible = nextGroups.filter(([id]) => within(id).length);
      drawOrderRows(
        root,
        groups,
        visible,
        (g) => ({ name: g[1], hint: '' }),
        (from, to) => {
          nextGroups = reorder(nextGroups, visible, moved(visible, from, to));
          refreshOrder();
        },
        { prefix: 'group-', decorate: groupBlock },
      );
      if (!visible.length) root.innerHTML = '<p class="tpl-empty">暂无模板可排序</p>';
      updateActions();
    }
    $('default-order').onclick = () => {
      nextGroups = initialGroups.slice();
      for (const [id] of nextGroups) {
        const items = within(id);
        nextTemplates = reorder(
          nextTemplates,
          items,
          items.slice().sort((a, b) => a.uid - b.uid),
        );
      }
      refreshOrder();
    };
    $('model-discard').onclick = () => dialog.close();
    $('commit').onclick = () => {
      dialog.close();
      applyOrder(nextGroups, nextTemplates);
    };
    refreshOrder();
  });
  function list() {
    const term = $('template-search').value.trim().toLowerCase();
    const issues = exceptions();
    const nav = $('template-nav');
    nav.innerHTML = Object.entries(filterTitles)
      .map(([key, title]) =>
        entry('tpl-filter', title, key === 'all' ? templates.length : issues[key].length, view === key),
      )
      .join('');
    Object.keys(filterTitles).forEach(
      (key, i) =>
        (nav.children[i].onclick = () =>
          confirmDiscard(() => {
            if (dirty) choose(selected.uid ? selected : templates[0] || template(''));
            view = key;
            $('template-search').value = '';
            if (key === 'all') folded.clear();
            draw();
            window.scrollTo(0, 0);
            nav.children[i].focus({ preventScroll: true });
          })),
    );
    library.replaceChildren();
    let count = 0;
    const visibleGroups = [];
    for (const [id, title, file] of groups) {
      const subset = templates.filter(
        (t) =>
          t.group === id &&
          [title, t.name, patchText(t.patch), reason(t.rule)].join(' ').toLowerCase().includes(term),
      );
      if (!subset.length) continue;
      count += subset.length;
      visibleGroups.push(groups.find((g) => g[0] === id));
      const outer = document.createElement('div');
      outer.className = 'tpl-sort-group';
      outer.dataset.key = id;
      outer.innerHTML = grip(title);
      const group = document.createElement('details');
      group.open = !!term || !folded.has(id);
      group.className = 'tpl-family';
      group.dataset.group = id;
      group.innerHTML = `<summary>${familyMark(file)}${title}</summary>`;
      group.ontoggle = () => {
        if (!term && group.isConnected) group.open ? folded.delete(id) : folded.add(id);
      };
      for (const t of subset) {
        const line = document.createElement('div');
        line.className = 'tpl-sort-row';
        line.dataset.key = t.uid;
        line.innerHTML =
          grip(t.name) + entry('tpl-entry', t.name, linked(t).length, view === 'detail' && selected.uid === t.uid);
        group.append(line);
        const b = line.lastElementChild;
        b.dataset.uid = t.uid;
        b.title = `${t.name} · ${t.enabled ? '自动匹配' : '仅手动套用'} · ${linked(t).length} 个关联模型`;
        b.onclick = () => showTemplate(t);
      }
      outer.append(group);
      library.append(outer);
      wireOrder([...group.querySelectorAll('.tpl-sort-row')], subset, templates);
    }
    wireOrder([...library.children], visibleGroups, groups);
    total.textContent = term ? count + ' / ' + templates.length : templates.length;
    const active = library.querySelector('[aria-pressed=true]');
    if (active && active.getClientRects().length && !term && !$('template-page').hidden) {
      const box = library.getBoundingClientRect(),
        item = active.getBoundingClientRect();
      if (item.top < box.top || item.bottom > box.bottom) library.scrollTop += item.top - box.top - 36;
      if (item.left < box.left || item.right > box.right) library.scrollLeft += item.left - box.left - 8;
    }
    if (!count) {
      library.innerHTML = '<p class="model-hint">暂无匹配模板</p>' + button('清除搜索', 'clear-template-search');
      doClick('clear-template-search', () => {
        $('template-search').value = '';
        list();
      });
    }
  }
  function showTemplate(t) {
    if (t.uid !== selected.uid) return confirmDiscard(() => visit(t));
    view = 'detail';
    folded.delete(t.group);
    draw();
    window.scrollTo(0, 0);
  }
  function rematch(targets) {
    const { count, conflicts } = autoApply(targets);
    if (count) render();
    const message =
      (count ? '已自动更新 ' + count + ' 个模型' : '配置没有变化') +
      (conflicts ? ' · 跳过 ' + conflicts + ' 项冲突' : '');
    notice(message, count ? undoAuto : null);
  }
  function modelTable(targets, title, issues) {
    const area = document.createElement('section');
    area.className = 'vane-settings-section tpl-related';
    area.id = 'tpl-related';
    area.innerHTML = `<div class="tpl-row"><h2 tabindex="-1">${title} · ${targets.length}</h2>${button('重新匹配', 'tpl-rematch')}</div><small class="model-hint">${issues ? (view === 'conflicts' ? '保留当前配置。调整规则优先级或直接指定模板。' : '可指定已有模板，或调整模型族的匹配条件。') : '按已保存的关联显示。点击模型 ID 前往渠道编辑，点击配置来源查看各字段。'}</small>`;
    section.append(area);
    $('tpl-rematch').disabled = !targets.length;
    doClick('tpl-rematch', () => rematch(targets));
    if (!targets.length) {
      area.insertAdjacentHTML(
        'beforeend',
        `<p class="tpl-empty">${issues ? (view === 'conflicts' ? '当前没有匹配冲突' : '没有未匹配的模型') : '暂无关联模型'}</p>`,
      );
      return;
    }
    const table = document.createElement('table');
    table.className = 'tpl-models';
    table.innerHTML = `<thead><tr><th>渠道</th><th>模型 ID</th><th>模型版本</th><th>${issues ? '匹配状态' : '配置来源'}</th></tr></thead><tbody></tbody>`;
    targets.forEach((m, i) => {
      const v = vendor(m.vendor),
        b = m.binding;
      const version = KcsRules.versionOf(m) || '—';
      const origin = issues
        ? issues[i].reason
        : Object.keys(m.overrides).length
          ? '手动覆盖'
          : Object.keys(b.origins).length
            ? '条件覆盖'
            : '模板继承';
      const status = issues
        ? origin
        : `${origin} · ${b.manual ? '指定 ' : ''}v${b.rev}${b.rev !== selected.rev ? '（旧版）' : ''}`;
      const tr = table.tBodies[0].insertRow();
      tr.innerHTML = `<td><span title="${esc(v.name)}"><img alt="" width="16" height="16" src="${esc(iconUrl(iconFile(v)))}">${esc(v.name)}</span></td><td><button type="button" class="tpl-locate" title="${esc(full(m))}">${esc(m.id)}</button></td><td>${esc(version)}</td><td><button type="button" class="tpl-inspect" title="${esc(status)} · 查看字段与关联">${esc(status)}${issues && view === 'unmatched' ? ' · 指定模板' : ''}</button></td>`;
      tr.querySelector('.tpl-locate').onclick = () => openModel(m);
      tr.querySelector('.tpl-inspect').onclick = () => inspect(m);
    });
    area.append(table);
  }
  function overview() {
    section.innerHTML = `<section class="vane-settings-section"><div class="tpl-row"><h2>全部模板 · ${templates.length}</h2><small>已关联 ${models.filter((m) => m.binding).length} / ${models.length} 个模型</small></div><div id="tpl-overview"></div></section>`;
    for (const t of orderedTemplates()) {
      const b = document.createElement('button');
      b.className = 'condition-line';
      b.innerHTML = `<b>${esc(t.name)}</b><span>${esc(groups.find((g) => g[0] === t.group)[1])} · ${t.enabled ? '自动匹配' : '手动套用'} · v${t.rev}</span><span>${linked(t).length} 个关联模型 ›</span>`;
      b.onclick = () => showTemplate(t);
      $('tpl-overview').append(b);
    }
  }
  function ruleMarkup(r, base) {
    const text = (label, k, hint) =>
      `<div class="rule-scope">${KcsCopy.caption('template.' + k, `<label for="${base ? 'rule' : 'cond-rule'}-${k}">${label}</label>`)}<input id="${base ? 'rule' : 'cond-rule'}-${k}" class="vane-input" value="${esc(r[k])}" data-rule="${k}" placeholder="${hint}"></div>`;
    return `<div class="rule-grid"><div class="rule-scope">${KcsCopy.caption('template.vendors')}<div class="tpl-picker" id="${base ? 'tpl-picker' : 'cond-picker'}"></div></div>${text('模型族', 'family', '例如 gpt')}${text('版本', 'version', '6.2 或 6.x')}${text('包含全部片段', 'include', '例如 astra')}${text('排除任一片段', 'exclude', '用逗号分隔')}${base ? `<div class="rule-scope">${KcsCopy.caption('template.priority', '<label for="rule-priority">匹配优先级</label>')}<input class="vane-input" id="rule-priority" type="number" min="0" max="999" value="${draft.priority}"></div>` : text('精确模型 ID', 'exact', '含前缀，可选')}</div>${base ? `<details class="rule-exact" ${r.exact ? 'open' : ''}><summary>精确匹配与规则说明</summary>${text('完整模型 ID', 'exact', '含前缀，区分大小写')}<p class="model-hint">同一条规则的条件需同时满足。按模型 ID 末段的完整片段匹配，版本中的点和短横线等价。6.x 包含 6 和该主版本下的小版本。优先级数字越大越优先，同级冲突保留原值。</p></details>` : ''}`;
  }
  function wireRules(host, r, cb) {
    const holder = host.querySelector('.tpl-picker'),
      node = document.createElement('div');
    const picker = mountVaneNodePicker(node, {
      role: 'template',
      label: '适用渠道',
      entries: [],
      eligible: 'available',
      statuses: { available: '可选择' },
      sortOptions: { name: '名称升序' },
      selectedLabel: '已选择',
      getIcon: (n) => iconUrl(iconFile(n)),
      onChange(_, ids) {
        r.vendors = ids;
        update();
        cb();
      },
    });
    function update() {
      picker.update({
        entries: vendors.map((v) => ({ ...v, key: v.id, status: 'available' })),
        selected: r.vendors,
        limit: Infinity,
        tallies: new Map(),
      });
      node.querySelector('.vane-node-picker-count').hidden = !r.vendors.length;
      if (!r.vendors.length) node.querySelector('.vane-node-picker-summary').textContent = '全部渠道';
      node
        .querySelector('.vane-node-picker-trigger')
        .setAttribute(
          'aria-label',
          '适用渠道 · ' +
            (r.vendors.length ? r.vendors.map((id) => vendor(id)?.name || id).join('、') : '全部渠道'),
        );
    }
    update();
    node.querySelector('.vane-node-picker-label').hidden = true;
    node.querySelectorAll('[autofocus]').forEach((el) => el.removeAttribute('autofocus'));
    holder.append(node);
    for (const e of host.querySelectorAll('[data-rule]'))
      e.oninput = () => {
        r[e.dataset.rule] = e.value.trim();
        cb();
      };
  }
  function patchForm(el, patch, prefix, cb) {
    el.innerHTML = renderFields(patch, prefix);
    mountVaneSelects(el);
    for (const line of el.querySelectorAll('[data-prop]')) {
      const k = line.dataset.prop,
        check = line.querySelector('.include-field'),
        ctrl = line.querySelector('[data-control]'),
        values = [...line.querySelectorAll('[data-effort]')];
      const read = () => {
        if ((k === 'fast' || k === 'ultra') && ctrl.value === 'inherit') {
          check.checked = false;
          sync();
        }
        if (!check.checked) delete patch[k];
        else if (k === 'effort')
          patch[k] = values
            .filter((x) => x.checked)
            .map((x) => x.value)
            .join(',');
        else if (k === 'fast' || k === 'ultra') patch[k] = ctrl.value === 'true';
        else patch[k] = ctrl.type === 'number' && ctrl.value !== '' ? Number(ctrl.value) : ctrl.value.trim();
        cb();
      };
      const sync = () => {
        line.dataset.on = check.checked;
        for (const c of ctrl ? [ctrl] : values) c.disabled = !check.checked;
        syncVaneSelects(line);
      };
      check.onchange = () => {
        if (k === 'fast' || k === 'ultra') ctrl.value = check.checked ? 'true' : 'inherit';
        sync();
        read();
      };
      if (ctrl) ctrl[ctrl.tagName === 'SELECT' ? 'onchange' : 'oninput'] = read;
      for (const box of values) box.onchange = read;
      sync();
    }
    for (const b of el.querySelectorAll('[data-limit]'))
      b.onclick = () => {
        const line = el.querySelector('[data-prop=context]');
        if (!line.querySelector('input').checked) line.querySelector('input').click();
        const c = line.querySelector('[data-control]');
        c.value = b.dataset.limit;
        c.oninput();
      };
  }
  function candidate() {
    return {
      ...copy(draft),
      name: draft.name.trim(),
      uid: selected.uid || seq + 1,
      rev: (selected.rev || 0) + (dirty || !selected.uid ? 1 : 0),
    };
  }
  function simulate(t) {
    const set = templates.filter((x) => x.uid !== t.uid).concat(t);
    return models
      .filter((m) => (t.enabled && matches(m, t.rule)) || m.binding?.uid === t.uid)
      .map((m) => {
        const r = plan(m, set);
        if (m.binding?.uid === t.uid && m.binding.manual)
          return { ...r, reason: '手动指定 · 保留 v' + m.binding.rev };
        return r;
      });
  }
  function changed() {
    dirty = !selected.uid || JSON.stringify(draft) !== JSON.stringify(selected);
    refresh();
  }
  function refresh() {
    const t = candidate(),
      rows = simulate(t),
      count = rows.filter(
        (r) => t.enabled && matches(r.m, t.rule) && r.binding?.uid === t.uid && !r.binding.manual && !r.conflict,
      ).length,
      conflicts = rows.filter((r) => r.conflict).length;
    $('tpl-count').textContent = '查看匹配 · ' + count + ' / ' + models.length;
    $('tpl-count').dataset.tone = conflicts ? 'warn' : 'primary';
    $('tpl-save').disabled = !dirty;
    $('tpl-reset').disabled = !dirty;
    $('tpl-manual').disabled = dirty || !selected.uid;
    banner(
      (dirty ? '草稿未保存 · ' : '') +
        (conflicts
          ? conflicts + ' 项冲突，将保留原值'
          : !draft.enabled
            ? '仅手动套用'
            : rows.length
              ? rows.filter((r) => r.changed).length +
                ' 项待更新 · ' +
                rows.filter((r) => r.locked?.length).length +
                ' 项保留手动值'
              : '暂无命中'),
      !!conflicts,
    );
    $('tpl-rules').hidden = !draft.enabled;
  }
  function conditionForm(index) {
    const entry = copy(draft.conditions[index] || condition({}, {}));
    open(
      index < 0 ? '添加条件覆盖' : '编辑条件覆盖',
      '<p class="model-hint">只影响已匹配此模板的模型。多个条件对同一字段给出不同值时保留原配置。</p><div id="cond-rule">' +
        ruleMarkup(entry.rule, false) +
        '</div><div id="cond-patch"></div>',
      (index >= 0 ? button('删除条件', 'cond-delete') : '') +
        button('取消', 'cond-cancel') +
        button('确认条件', 'cond-save', true),
    );
    wireRules($('cond-rule'), entry.rule, () => {});
    patchForm($('cond-patch'), entry.patch, 'cond', () => {});
    doClick('cond-cancel', () => dialog.close());
    doClick('cond-delete', () => {
      draft.conditions.splice(index, 1);
      dialog.close();
      changed();
      conditions();
    });
    doClick('cond-save', () => {
      const err = validate({ ...template('条件'), conditions: [entry] });
      if (err) {
        $('model-error').hidden = false;
        $('model-error').textContent = err;
        return;
      }
      draft.conditions[index < 0 ? draft.conditions.length : index] = entry;
      dialog.close();
      changed();
      conditions();
    });
  }
  function conditions() {
    const root = $('tpl-conditions');
    root.innerHTML =
      draft.conditions
        .map(
          (c, i) =>
            `<button type="button" class="condition-line"><b>${esc(reason(c.rule))}</b><span>${esc(patchText(c.patch))}</span><span>编辑 ›</span></button>`,
        )
        .join('') || '<p class="model-hint">可按版本或渠道单独覆盖通用值。</p>';
    [...root.querySelectorAll('button')].forEach((b, i) => (b.onclick = () => conditionForm(i)));
  }
  function draw() {
    list();
    if ($('template-page').hidden) return;
    if (view !== 'detail') {
      section.replaceChildren();
      if (view === 'all') return overview();
      const issues = exceptions()[view];
      return modelTable(
        issues.map((r) => r.m),
        filterTitles[view],
        issues,
      );
    }
    const n = selections.size;
    section.innerHTML = `<section class="vane-settings-section tpl-main"><header class="tpl-head"><input id="tpl-name" class="vane-input" aria-label="模板名称" placeholder="填写模板名称" value="${esc(draft.name)}"><div>${selected.uid ? button('版本 v' + selected.rev, 'tpl-history') + button('复制', 'tpl-copy') + button('删除', 'tpl-delete') : ''}${button(n ? '套用至已选 ' + n + ' 项' : '手动套用', 'tpl-manual')}${button('保存模板', 'tpl-save', true)}</div></header>
 <div class="tpl-row tpl-owner"><div>${KcsCopy.caption('template.group')}${select(
   'tpl-group',
   '模板分组',
   groups.map(([id, label]) => [id, label]),
   draft.group,
 )}</div>${button(KcsCopy.text('template.linked', { count: linked(selected).length }), 'tpl-jump')}</div>
 <div class="tpl-row"><div class="vane-setting-row">${KcsCopy.caption('template.auto', '<label for="tpl-auto">自动匹配</label>')}<input type="checkbox" role="switch" id="tpl-auto" ${draft.enabled ? 'checked' : ''}></div><div><small id="tpl-status"></small>${button('撤销编辑', 'tpl-reset')}${button('查看匹配', 'tpl-count')}</div></div><div id="tpl-rules">${ruleMarkup(draft.rule, true)}</div></section>
 ${draft.holdRequestTier ? '<p class="model-hint">同步模板的请求速度在本机暂停。启用并保存后，匹配的模型可能额外计费。' + button('在本机启用请求速度', 'enable-request-tier') + '</p>' : ''}
 <section class="vane-settings-section"><div class="tpl-row"><h2>${KcsCopy.caption('template.patch')}</h2><small>${KcsCopy.text('template.scope')}</small></div><div id="tpl-patch"></div></section>
 <section class="vane-settings-section"><div class="tpl-row"><h2>${KcsCopy.caption('template.condition')}</h2>${button('＋ 添加条件', 'tpl-add')}</div><div id="tpl-conditions"></div></section>`;
    if ($('enable-request-tier'))
      $('enable-request-tier').onclick = () => {
        delete draft.holdRequestTier;
        changed();
        draw();
      };
    mountVaneSelects(section.querySelector('.tpl-owner'));
    $('tpl-group').onchange = (e) => {
      draft.group = e.target.value;
      changed();
    };
    modelTable(linked(selected), '关联模型');
    doClick('tpl-jump', () => {
      $('tpl-related').scrollIntoView({ block: 'start' });
      $('tpl-related').querySelector('h2').focus({ preventScroll: true });
    });
    $('tpl-auto').onchange = (e) => {
      draft.enabled = e.target.checked;
      changed();
    };
    $('tpl-name').oninput = (e) => {
      draft.name = e.target.value;
      changed();
    };
    $('rule-priority').oninput = (e) => {
      draft.priority = e.target.value === '' ? '' : +e.target.value;
      changed();
    };
    wireRules($('tpl-rules'), draft.rule, changed);
    patchForm($('tpl-patch'), draft.patch, 'tpl', changed);
    conditions();
    refresh();
    doClick('tpl-add', () => conditionForm(-1));
    doClick('tpl-reset', () => (selected.uid ? visit(selected) : visit(templates[0] || template(''))));
    doClick('tpl-copy', () => {
      const c = copy(draft);
      delete c.uid;
      delete c.rev;
      c.name += ' 副本';
      c.enabled = false;
      confirmDiscard(() => {
        visit(c);
        changed();
      });
    });
    doClick('tpl-history', historyView);
    doClick('tpl-delete', () => confirmDiscard(remove));
    doClick('tpl-manual', () => pickTargets(selected));
    doClick('tpl-save', () => review(true));
    doClick('tpl-count', () => review(false));
  }

  function result(r) {
    const { m, binding: b } = r;
    const info =
      b && !r.conflict
        ? `<details class="tpl-misses"><summary>字段来源 · ${Object.keys(b.patch).length} 项</summary>${Object.keys(
            b.patch,
          )
            .map((k) =>
              row(
                labels[k],
                Object.hasOwn(r.overrides, k) ? '手动设置' : esc(source(m, k, b)),
                esc(fmt(k, r.after[k])),
              ),
            )
            .join('')}</details>`
        : '';
    return `<section class="vane-settings-section tpl-result"><strong>${esc(vendor(m.vendor).name)} · ${esc(m.id)}</strong><p class="${r.conflict ? 'problem' : 'model-hint'}">${esc(r.reason)}</p>${r.delta.map((k) => row(labels[k], esc(fmt(k, r.before[k])) + ' → ' + esc(fmt(k, r.after[k])), `<small>${esc(source(m, k, b))}</small>`)).join('')}${r.locked?.length ? `<p class="model-hint">保留手动值 · ${esc(r.locked.map((k) => labels[k] + ' ' + fmt(k, r.after[k])).join('、'))}</p>` : ''}${r.skipped?.length ? `<p class="model-hint">跳过 ${esc(r.skipped.map((k) => labels[k]).join('、'))} · 速度声明待宿主支持，状态仅手动套用</p>` : ''}${r.changed && !r.delta.length ? '<small>仅更新关联与字段来源</small>' : ''}${info}</section>`;
  }
  function preview(title, rows, action, commit, extra = '') {
    open(
      title,
      extra +
        `<p class="model-hint">${rows.length} 个模型 · ${rows.filter((r) => r.changed).length} 个变更 · ${rows.filter((r) => r.conflict).length} 个冲突</p>` +
        (rows.some((r) => r.delta.includes('state'))
          ? '<p class="model-hint copy-warning">' + KcsCopy.text('model.powerImpact') + '</p>'
          : '') +
        rows.map(result).join(''),
      button('返回', 'prev') + (commit ? button(action, 'commit', true) : ''),
    );
    doClick('prev', () => dialog.close());
    if (commit)
      doClick('commit', () => {
        if (rows.some((r) => r.changed && r.delta.includes('state') && powerBlock(r.m))) {
          $('model-error').hidden = false;
          $('model-error').textContent = '全局启停权限已变化，请返回重新预览。';
          $('commit').disabled = true;
          return;
        }
        commit();
      });
  }
  function save(t) {
    if (!selected.uid) {
      seq++;
      templates.push(t);
    } else templates[templates.indexOf(selected)] = t;
    history.set(t.uid, [...versions(), copy(t)]);
    choose(t);
    $('template-search').value = '';
  }
  function review(persist) {
    const t = candidate(),
      issue = validate(t) || (templates.some((x) => x.uid !== t.uid && x.name === t.name) && '已有同名模板');
    if (issue) {
      banner(issue, true);
      $('tpl-status').scrollIntoView({ block: 'center' });
      return;
    }
    const rows = simulate(t),
      count = rows.filter((r) => r.changed).length;
    if (persist) {
      const undo = snapshot();
      const conflicts = rows.filter((r) => r.conflict).length;
      pickTargets(null);
      save(t);
      write(rows);
      done(
        '已保存 ' +
          t.name +
          ' v' +
          t.rev +
          ' · 更新 ' +
          count +
          ' 个模型' +
          (conflicts ? ' · 跳过 ' + conflicts + ' 项冲突' : ''),
        undo,
      );
      return;
    }
    const unmatched = models.filter((m) => !rows.some((r) => r.m === m));
    const why = (m) =>
      !t.enabled
        ? '未开启自动匹配'
        : t.rule.vendors.length && !t.rule.vendors.includes(m.vendor)
          ? '渠道不符'
          : t.rule.exact && t.rule.exact !== m.id
            ? 'ID 不符'
            : '模型名称或版本不符';
    const summary = `<p>${esc(t.name)} · v${t.rev}</p><p class="model-hint">${t.enabled ? '匹配条件 · ' + esc(reason(t.rule)) : '仅手动套用'}。手动指定与未命中项保留原版本，同级冲突跳过。</p>${unmatched.length ? `<details class="tpl-misses"><summary>未命中 ${unmatched.length} 个模型</summary>${unmatched.map((m) => `<p>${esc(full(m))} · ${why(m)}</p>`).join('')}</details>` : ''}`;
    preview('匹配预览', rows, '', null, summary);
  }
  function historyView() {
    open(
      '模板版本',
      versions()
        .slice()
        .reverse()
        .map(
          (t) =>
            `<section class="vane-settings-section tpl-result"><div class="tpl-row"><strong>v${t.rev} · ${esc(t.name)}</strong>${t.rev === selected.rev ? '当前版本' : button('恢复为草稿', 'restore-' + t.rev)}</div><p>${esc(t.enabled ? reason(t.rule) : '手动套用')} · 优先级 ${t.priority}</p><small>${esc(patchText(t.patch))}</small>${t.conditions.map((c) => `<p>${esc(reason(c.rule))} → ${esc(patchText(c.patch))}</p>`).join('')}</section>`,
        )
        .join(''),
    );
    for (const t of versions())
      doClick('restore-' + t.rev, () => {
        dialog.close();
        confirmDiscard(() => {
          draft = copy(t);
          dirty = true;
          draw();
        });
      });
  }
  function remove() {
    const rows = models.filter((m) => m.binding?.uid === selected.uid).map((m) => plan(m, [], { reset: true }));
    preview(
      '删除模板',
      rows,
      '确认删除',
      () => {
        const undo = snapshot();
        pickTargets(null);
        templates.splice(templates.indexOf(selected), 1);
        history.delete(selected.uid);
        write(rows);
        choose(templates[0] || template(''));
        done('已删除模板，手动字段已保留。', undo);
      },
      '<p>删除「' + esc(selected.name) + '」及其版本，移除下列关联。下次刷新再按其余规则匹配。</p>',
    );
    if (rows.some((r) => r.conflict)) $('commit').disabled = true;
  }
  function apply(t, targets, force = false) {
    const rows = targets.map((m) => plan(m, [], { manual: t, force }));
    const shown = new Set(visibleModels());
    const outside = targets.filter((m) => !shown.has(m)).length;
    const conflicted = rows.some((r) => r.conflict);
    const allow = force || rows.some((r) => r.locked?.length || (r.conflict && Object.keys(r.m.overrides).length));
    preview(
      '预览差异',
      rows,
      '确认套用',
      () => {
        const undo = snapshot();
        write(rows);
        selections.clear();
        pickTargets(null);
        switchWorkspace('models');
        done('已手动关联 ' + t.name + ' v' + t.rev, undo);
      },
      `<p>${esc(t.name)} · 手动指定 v${t.rev}${outside ? ' · 含筛选外 ' + outside + ' 项' : ''}</p><p class="model-hint">手动套用不受自动匹配范围限制。${conflicted ? '存在冲突，整批未应用。' : ''}</p>` +
        (allow ? flag('tpl-force', '覆盖模板涉及的单模型手动值', force) : ''),
    );
    $('commit').disabled = conflicted || !rows.some((r) => r.changed);
    if (allow) $('tpl-force').onchange = (e) => apply(t, targets, e.target.checked);
  }
  function inspect(m) {
    const b = m.binding;
    const t = templates.find((x) => x.uid === b?.uid);
    const next = plan(m, templates, { reset: true });
    const noMatch = !!b && !next.binding && !next.conflict;
    open(
      '模板关联',
      `<strong>${esc(full(m))}</strong><p>${b ? esc(b.name) + ' v' + b.rev + ' · ' + (m.skipAuto ? '已暂停自动关联' : b.manual ? '手动指定' : '自动匹配') : m.skipAuto ? '已暂停自动关联' : '未关联'}</p><p class="model-hint">恢复自动匹配后 · ${esc(noMatch ? '未命中，保留原关联' : next.reason)}</p><div class="check-actions">${t ? button('查看模板', 'link-view') + button('解除关联', 'link-remove') : ''}${button('重新匹配', 'link-auto')}</div>` +
        row(
          '指定模板',
          '锁定所选版本',
          select(
            'link-template',
            '指定模板',
            orderedTemplates().map((x) => [x.uid, x.name]),
            b?.uid,
          ),
        ) +
        Object.keys(labels)
          .map((k) =>
            row(
              labels[k],
              Object.hasOwn(m.overrides, k) ? '手动设置' : esc(source(m, k)),
              `<strong>${esc(fmt(k, { ...KcsRules.inherited(m), ...m.overrides }[k]))}</strong>`,
            ),
          )
          .join(''),
      button('关闭', 'link-close') + button('预览指定', 'link-assign', true),
    );
    doClick('link-view', () => {
      dialog.close();
      switchWorkspace('templates');
      showTemplate(t);
    });
    doClick('link-close', () => dialog.close());
    doClick('link-assign', () =>
      apply(
        templates.find((x) => x.uid === +$('link-template').value),
        [m],
      ),
    );
    $('link-assign').disabled = !templates.length;
    const change = (r) => {
      preview('关联变更', [r], '应用更改', () => {
        const undo = snapshot();
        write([r]);
        done('已更新模型关联', undo);
      });
      $('commit').disabled = !r.changed;
    };
    doClick('link-remove', () => change(plan(m, [], { detach: true })));
    doClick('link-auto', () => {
      if (noMatch || !next.changed) {
        dialog.close();
        notice(
          noMatch
            ? '没有匹配的模板，已保留原关联。'
            : next.conflict
              ? '已跳过冲突，保留原配置。'
              : '已是当前匹配结果。',
        );
        return;
      }
      const undo = snapshot();
      write([next]);
      done('已恢复自动匹配。', undo);
    });
  }
  function read(targets) {
    if (dialog.open || !$('template-page').hidden || $('provider-workspace').hidden) return;
    const { count, conflicts } = autoApply(targets);
    if (!count) return;
    render();
    notice('已自动更新 ' + count + ' 个模型' + (conflicts ? ' · 跳过 ' + conflicts + ' 项冲突' : ''), undoAuto);
  }
  function matchStatus(targets) {
    const active = targets.filter((m) => m.binding).length;
    const conflicts = targets.filter((m) => plan(m, templates).conflict).length;
    const trigger = $('model-matches');
    trigger.textContent = conflicts ? '匹配冲突 ' + conflicts : '已关联 ' + active + ' / ' + targets.length;
    trigger.dataset.conflict = !!conflicts;
    trigger.disabled = !targets.length;
    trigger.onclick = () => {
      const rows = targets.map((m) => plan(m, templates));
      const recent = eligible().filter(({ m }) => targets.includes(m));
      const batch = recent.filter((entry) => !undoIssue(entry));
      const blocked = recent.filter(undoIssue);
      const undo = batch.length
        ? () => {
            undoAuto(batch);
            done('已撤销 ' + batch.length + ' 个模型的自动匹配并暂停关联，手动值已保留。');
          }
        : null;
      const summary =
        '<p class="model-hint">当前范围共 ' +
        targets.length +
        ' 个模型，已关联 ' +
        active +
        ' 个，匹配冲突 ' +
        conflicts +
        ' 个。保留手动值，跳过冲突。</p>' +
        blocked
          .map(
            (entry) => '<p class="problem">' + esc(full(entry.m)) + ' 暂不撤销 · ' + esc(undoIssue(entry)) + '</p>',
          )
          .join('') +
        (batch.length
          ? '<p class="model-hint">撤销只影响本范围内上次自动匹配的模型，并暂停自动关联。点模型 ID 可恢复匹配。</p>'
          : '');
      open(
        '模板关联详情',
        summary + rows.map(result).join(''),
        button('返回', 'prev') + (undo ? button('撤销自动匹配 · ' + batch.length, 'commit') : ''),
      );
      doClick('prev', () => dialog.close());
      if (undo) doClick('commit', undo);
    };
  }
  function capture(data, back) {
    const t = reserve(template(data.name, data.patch));
    if (templates.some((x) => x.name === t.name)) return false;
    templates.push(t);
    history.set(t.uid, [copy(t)]);
    if (!dirty) choose(t);
    draw();
    persist();
    back();
    return true;
  }
  $('template-search').oninput = list;
  doClick('make-template', () =>
    confirmDiscard(() => {
      visit(template('', { context: 524288, output: 32768 }));
      changed();
    }),
  );
  return {
    initialAuto,
    exportState: () => ({ history: [...history], groups: groups.map((g) => g[0]), templates }),
    dirty: () => dirty,
    draw,
    apply,
    inspect,
    read,
    capture,
    orderedTemplates,
    autoApply,
    matchStatus,
  };
};
