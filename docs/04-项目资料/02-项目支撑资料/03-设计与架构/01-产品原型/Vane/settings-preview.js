'use strict'

if (new URLSearchParams(location.search).has('options')) mountVaneSettings()

function mountVaneSettings() {
  document.documentElement.dataset.vaneSettings = ''
  const agents = ['codex', 'claude', 'opencode']
  const providers = ['krill', 'newapi', 'a6', 'gzgg']
  const targets = [...agents, ...providers]
  const optionsIcons = [['', '自动'], ['unidentified.svg', '通用链路'], ['prism.svg', '立方体'], ['shared.svg', '共享入口']]
  const original = Object.fromEntries(targets.map(id => [id, nodes[id].file]))
  const defaults = { period: '24', theme: 'system', motion: true, showIdle: false, limit: '4', icons: {} }
  const viewKeys = ['themeMode', 'motion', 'period', 'focus', 'focusPair', 'relatedOpen', 'inspect', 'attempt']
  const view = () => Object.fromEntries(viewKeys.map(key => [key, state[key]]))
  let saved = structuredClone(defaults), before, activeTab = 'display'
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.id = 'vane-settings-button'
  trigger.className = 'icon-button'
  trigger.title = '显示设置'
  trigger.setAttribute('aria-label', '显示设置')
  trigger.setAttribute('aria-haspopup', 'dialog')
  trigger.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m10 3-.6 2.4-2 .9-2.2-1.1-2 2 1.1 2.2-.9 2L1 12v2l2.4.6.9 2-1.1 2.2 2 2 2.2-1.1 2 .9L10 23h3l.6-2.4 2-.9 2.2 1.1 2-2-1.1-2.2.9-2L22 14v-2l-2.4-.6-.9-2 1.1-2.2-2-2-2.2 1.1-2-.9L13 3Z" transform="translate(1 0) scale(.92)"/><circle cx="12" cy="12" r="2.9"/></svg>'
  $('theme').after(trigger)
  const dialog = document.createElement('dialog')
  dialog.id = 'vane-options'
  dialog.setAttribute('aria-labelledby', 'vane-options-title')
  const iconRow = id => `
    <details class="vane-icon-row" name="vane-icon-picker" data-icon="${id}">
      <summary class="vane-setting-row">
        <span class="vane-icon-label"><img src="icons/${original[id]}" alt=""><strong>${nodes[id].name}</strong></span>
        <span class="vane-icon-mode"></span>
      </summary>
      <fieldset class="vane-icon-choices" aria-label="${nodes[id].name} 图标">
        ${optionsIcons.map(([file, label]) => `
          <label><input type="radio" name="icon-${id}" value="${file}"><span><img src="icons/${file || original[id]}" alt="">${label}</span></label>`).join('')}
      </fieldset>
    </details>`
  dialog.innerHTML = `
    <header class="vane-options-head vane-settings-width">
      <div class="vane-options-heading"><button type="button" class="vane-settings-back" data-action="dismiss" aria-label="返回看板">${icon('back')}</button><h2 id="vane-options-title">显示设置</h2></div>
      <div class="vane-options-tabs" role="tablist" aria-label="设置分类">
        <button type="button" id="vane-tab-display" role="tab" data-tab="display" aria-controls="vane-display">显示</button>
        <button type="button" id="vane-tab-icons" role="tab" data-tab="icons" aria-controls="vane-icons">节点图标</button>
      </div>
    </header>
    <div class="vane-options-content">
      <div class="vane-settings-columns vane-settings-width" id="vane-display" role="tabpanel" aria-labelledby="vane-tab-display">
        <section class="vane-settings-section">
          <h3>看板</h3>
          <label class="vane-setting-row"><span><strong>默认时间范围</strong><small>打开看板时使用</small></span><select name="period"><option value="1">近 1 小时</option><option value="6">近 6 小时</option><option value="24">近 24 小时</option><option value="today">今天</option><option value="yesterday">昨天</option><option value="7d">近 7 天</option><option value="30d">近 30 天</option><option value="all">全部</option></select></label>
          <label class="vane-setting-row"><strong>主题</strong><select name="theme"><option value="system">跟随系统</option><option value="dark">深色</option><option value="light">浅色</option></select></label>
          <label class="vane-setting-row"><span><strong>播放动效</strong><small>仍遵循系统的减少动态设置</small></span><input name="motion" type="checkbox" role="switch"></label>
        </section>
        <section class="vane-settings-section">
          <h3>拓扑布局</h3>
          <label class="vane-setting-row"><span><strong>显示空闲渠道</strong><small>加入已配置、当前无流量的渠道</small></span><input name="showIdle" type="checkbox" role="switch"></label>
          <label class="vane-setting-row"><span><strong>每侧直显节点</strong><small>超出的节点归入「其他」</small></span><select name="limit"><option value="3">3 个</option><option value="4">4 个</option><option value="6">6 个</option></select></label>
          <div class="vane-layout-sample" aria-label="渠道排列预览"></div>
        </section>
      </div>
      <div class="vane-settings-columns vane-settings-width" id="vane-icons" role="tabpanel" aria-labelledby="vane-tab-icons" hidden>
        <section class="vane-settings-section"><h3>Agent</h3>${agents.map(iconRow).join('')}</section>
        <section class="vane-settings-section"><h3>供应渠道</h3>${providers.map(iconRow).join('')}</section>
      </div>
    </div>
    <footer class="vane-options-actions vane-settings-width"><button type="button" data-action="reset">恢复默认</button><div><button type="button" data-action="dismiss">取消</button><button type="button" class="vane-apply" data-action="save">应用</button></div></footer>`
  document.body.append(dialog)
  const field = name => dialog.querySelector(`[name="${name}"]`)
  const iconRows = [...dialog.querySelectorAll('[data-icon]')]
  const iconValues = () => Object.fromEntries(iconRows.map(row => [row.dataset.icon, row.querySelector(':checked').value]))
  const read = () => ({ period: field('period').value, theme: field('theme').value, motion: field('motion').checked,
    showIdle: field('showIdle').checked, limit: field('limit').value, icons: iconValues() })
  function populate(settings) {
    for (const key of ['period', 'theme', 'limit']) field(key).value = settings[key]
    for (const key of ['motion', 'showIdle']) field(key).checked = settings[key]
    for (const row of iconRows) {
      const value = settings.icons[row.dataset.icon] || ''
      for (const input of row.querySelectorAll('input')) input.checked = input.value === value
    }
    applyIcons(settings.icons)
  }
  function updateLayout(settings) {
    const sample = dialog.querySelector('.vane-layout-sample')
    const channels = ['Krill-1', 'NewAPI', 'A6', 'GZGG-NewApi', '本地模型', ...(settings.showIdle ? ['备用渠道'] : [])]
    const max = Number(settings.limit)
    sample.replaceChildren(...channels.slice(0, max).map(name => Object.assign(document.createElement('span'), { textContent: name })))
    if (channels.length > max) {
      const other = document.createElement('span')
      other.dataset.grouped = ''
      other.textContent = `其他 ${channels.length - max}`
      sample.append(other)
    }
  }
  function applyIcons(icons) {
    for (const row of iconRows) {
      const id = row.dataset.icon, file = icons[id] || original[id]
      row.querySelector('summary img').setAttribute('src', `icons/${file}`)
      row.querySelector('.vane-icon-mode').textContent = optionsIcons.find(([value]) => value === (icons[id] || ''))[1]
      nodes[id].file = file
    }
  }
  function preview(settings) {
    applyIcons(settings.icons)
    setBoardTheme(settings.theme === saved.theme ? before.themeMode : settings.theme)
    state.motion = settings.motion === saved.motion ? before.motion : settings.motion
    const period = settings.period === saved.period ? before.period
      : settings.period === state.period.key ? state.period : readPeriod(settings.period)
    if (period !== state.period) applyPeriod(period)
    else render()
    schedulePlayback()
    updateLayout(settings)
  }
  function selectTab(id) {
    if (activeTab !== id) dialog.querySelector('.vane-options-content').scrollTop = 0
    activeTab = id
    for (const tab of dialog.querySelectorAll('[data-tab]')) {
      const selected = id === tab.dataset.tab
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
      dialog.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !selected
    }
  }
  function dismiss() {
    applyIcons(saved.icons)
    setBoardTheme(before.themeMode)
    state.motion = before.motion
    if (state.period !== before.period) applyPeriod(before.period)
    Object.assign(state, before)
    render()
    schedulePlayback()
    dialog.close()
  }
  trigger.addEventListener('click', () => {
    before = view()
    populate(saved)
    selectTab(activeTab)
    updateLayout(saved)
    dialog.showModal()
    dialog.querySelector('.vane-options-content').scrollTop = 0
    dialog.querySelector('[role="tab"][aria-selected="true"]').focus({ preventScroll: true })
  })
  dialog.addEventListener('change', () => preview(read()))
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss() })
  dialog.addEventListener('close', () => trigger.focus({ preventScroll: true }))
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.stopPropagation(); return }
    if (!event.target.matches('[data-tab]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? 'display' : event.key === 'End' ? 'icons' : activeTab === 'display' ? 'icons' : 'display'
    selectTab(next)
    dialog.querySelector(`[data-tab="${next}"]`).focus()
  })
  dialog.addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]')
    if (tab) selectTab(tab.dataset.tab)
    switch (event.target.closest('[data-action]')?.dataset.action) {
      case 'dismiss': dismiss(); break
      case 'reset': populate(defaults); preview(read()); break
      case 'save': {
        const settings = read()
        preview(settings)
        saved = settings
        dialog.close()
        say('显示设置已应用。')
        break
      }
    }
  })
  const selected = new URLSearchParams(location.search).get('options')
  if (selected === 'icons') iconRows[0].open = true
  if (['display', 'icons'].includes(selected)) { selectTab(selected); trigger.click() }
}
