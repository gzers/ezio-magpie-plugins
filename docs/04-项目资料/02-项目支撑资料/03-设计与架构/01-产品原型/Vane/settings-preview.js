'use strict'

mountVaneSettings()

function mountVaneSettings() {
  const agents = ['codex', 'claude', 'opencode', 'shared', 'unknown']
  const providers = [...channelsById.keys(), 'newapi']
  const sampleUrl = 'https://example.com/vane/node-icon.png'
  const missingUrl = 'https://example.com/vane/missing.png'
  const automatic = Object.fromEntries([
    ...agents.map(id => [`agent:${id}`, ['shared', 'unknown'].includes(id)
      ? iconsByKey.get(`generic:${id}`) : defaultNodeIcon('agent', id)]),
    ...providers.map(id => [`provider:${id}`, defaultNodeIcon('provider', id)]),
  ])
  let draftIcons = {}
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
  const channelName = id => channelsById.get(id)?.name || automatic[`provider:${id}`].name
  const iconRow = (role, id) => `
    <details class="vane-icon-row" name="vane-icon-picker" data-icon="${id}" data-icon-key="${role}:${id}">
      <summary class="vane-setting-row">
        <span class="vane-icon-label"><img alt=""><strong>${role === 'provider' ? channelName(id) : automatic[`agent:${id}`].name}</strong></span>
        <span class="vane-icon-mode"></span>
      </summary>
      <div class="vane-icon-editor">
        <div class="vane-icon-modes" role="group" aria-label="图标来源">
          <button type="button" data-source="auto">自动</button>
          <button type="button" data-source="library">图标库</button>
          <button type="button" data-source="url">图片地址</button>
        </div>
        <div class="vane-icon-auto"></div>
        <div class="vane-icon-library" hidden>
          <div class="catalog-controls">
            <select aria-label="图标库分类"><option value="agent">Agent</option><option value="provider">供应商图标</option><option value="generic">通用图标</option></select>
            <input type="search" aria-label="搜索图标" placeholder="搜索图标">
          </div>
          <div class="catalog-grid"></div>
        </div>
        <div class="vane-icon-url" hidden>
          <label>HTTPS 图片地址 <input type="url" placeholder="https://…" spellcheck="false" autocomplete="off"></label>
          <div class="vane-url-actions"><button type="button" data-action="preview-url">预览</button></div>
          <p class="vane-url-status" role="status"></p>
        </div>
      </div>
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
        <section class="vane-settings-section"><h3>Agent</h3>${agents.map(id => iconRow('agent', id)).join('')}</section>
        <section class="vane-settings-section">
          <h3>供应渠道</h3>
          <div class="catalog-controls vane-channel-filter"><input type="search" aria-label="搜索渠道" placeholder="搜索渠道"></div>
          <div class="vane-channel-rows">${providers.map(id => iconRow('provider', id)).join('')}</div>
          <p class="vane-channel-empty" role="status" hidden>没有匹配的渠道</p>
        </section>
      </div>
    </div>
    <footer class="vane-options-actions vane-settings-width"><button type="button" data-action="reset">恢复默认</button><div><button type="button" data-action="dismiss">取消</button><button type="button" class="vane-apply" data-action="save">应用</button></div></footer>`
  document.body.append(dialog)
  const field = name => dialog.querySelector(`[name="${name}"]`)
  const iconRows = [...dialog.querySelectorAll('[data-icon]')]
  const channelSearch = dialog.querySelector('.vane-channel-filter input')
  const channelRows = dialog.querySelectorAll('.vane-channel-rows [data-icon]')
  function filterChannels() {
    const matches = new Set(findNodeIcons('configured', channelSearch.value).map(entry => entry.id))
    if (findNodeIcons('provider', channelSearch.value).some(entry => entry.id === 'newapi')) matches.add('newapi')
    for (const row of channelRows) row.hidden = !matches.has(row.dataset.icon)
    dialog.querySelector('.vane-channel-empty').hidden = providers.some(id => matches.has(id))
  }
  channelSearch.addEventListener('input', filterChannels)
  const read = () => ({ period: field('period').value, theme: field('theme').value, motion: field('motion').checked,
    showIdle: field('showIdle').checked, limit: field('limit').value, icons: structuredClone(draftIcons) })
  function populate(settings) {
    for (const key of ['period', 'theme', 'limit']) field(key).value = settings[key]
    for (const key of ['motion', 'showIdle']) field(key).checked = settings[key]
    draftIcons = structuredClone(settings.icons)
    for (const row of iconRows) {
      const choice = draftIcons[row.dataset.iconKey]
      const url = row.querySelector('input[type="url"]')
      url.value = choice?.mode === 'url' ? choice.value : ''
      url.removeAttribute('aria-invalid')
      row.querySelector('.vane-url-status').textContent = choice?.mode === 'url' ? urlMessage(choice.value) : ''
      row.querySelector('.vane-icon-library select').value = automatic[row.dataset.iconKey].group === 'generic'
        ? 'generic' : automatic[row.dataset.iconKey].group
      setIconMode(row, choice?.mode || 'auto')
    }
    applyIcons(draftIcons)
  }
  function urlMessage(url) {
    if (url === sampleUrl) return '图片已加载。'
    if (url === missingUrl) return '图片不可用，已显示默认图标。'
    return '地址已记录，暂时显示默认图标。'
  }
  function setIconMode(row, mode) {
    row.dataset.mode = mode
    for (const button of row.querySelectorAll('[data-source]')) {
      button.setAttribute('aria-pressed', String(button.dataset.source === mode))
    }
    for (const source of ['auto', 'library', 'url']) row.querySelector(`.vane-icon-${source}`).hidden = source !== mode
    if (mode === 'library' && row.open) updateLibrary(row)
  }
  function updateLibrary(row) {
    const library = row.querySelector('.vane-icon-library')
    const list = library.querySelector('.catalog-grid')
    const group = library.querySelector('select').value, search = library.querySelector('input').value
    const entries = findNodeIcons(group, search)
    const defaultEntry = automatic[row.dataset.iconKey]
    if (!search.trim() && entries.includes(defaultEntry)) {
      entries.splice(entries.indexOf(defaultEntry), 1)
      entries.unshift(defaultEntry)
    }
    list.replaceChildren(...entries.map(entry => {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.chooseIcon = entry.key
      button.title = entry.name
      button.setAttribute('aria-pressed', String(draftIcons[row.dataset.iconKey]?.value === entry.key))
      button.append(nodeIconTile(entry))
      return button
    }))
    if (!entries.length) list.textContent = '没有匹配图标'
    list.scrollTop = 0
  }
  function setNodeIcon(id, choice) {
    if (choice) draftIcons[id] = choice
    else delete draftIcons[id]
    applyIcons(draftIcons)
    render()
  }
  function readNodeUrl(row) {
    const field = row.querySelector('input[type="url"]'), status = row.querySelector('.vane-url-status')
    const value = field.value.trim()
    let address
    try { address = new URL(value) } catch { /* Input validation is shown beside the field. */ }
    const valid = address?.protocol === 'https:' && !address.username && !address.password
    field.setAttribute('aria-invalid', String(!valid))
    if (!valid) { status.textContent = '请输入不含用户名或密码的 HTTPS 图片地址。'; return }
    const url = address.href
    status.textContent = urlMessage(url)
    return url
  }
  function previewNodeUrl(row) {
    const url = readNodeUrl(row)
    if (url) setNodeIcon(row.dataset.iconKey, { mode: 'url', value: url })
  }
  function readIconChoices() {
    const icons = structuredClone(draftIcons)
    for (const row of iconRows) {
      if (row.dataset.mode !== 'url') continue
      const field = row.querySelector('input[type="url"]'), id = row.dataset.iconKey
      if (!field.value.trim()) {
        if (icons[id]?.mode === 'url') delete icons[id]
        continue
      }
      const url = readNodeUrl(row)
      if (!url) {
        selectTab('icons')
        row.open = true
        field.focus()
        return null
      }
      icons[id] = { mode: 'url', value: url }
    }
    return icons
  }
  function updateLayout(settings) {
    const sample = dialog.querySelector('.vane-layout-sample')
    const channels = ['krill-1', 'maofei', 'a6api', 'gzgg-newapi', 'newapi', ...(settings.showIdle ? ['krill-2'] : [])]
      .map(channelName)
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
      const { icon: id, iconKey: key } = row.dataset
      const choice = icons[key], fallback = automatic[key]
      const entry = choice?.mode === 'library' ? iconsByKey.get(choice.value) : fallback
      const file = choice?.mode === 'url' && choice.value === sampleUrl ? 'custom-preview.svg' : iconFile(entry || fallback)
      const image = row.querySelector('summary img')
      image.src = glyphSrc(file)
      row.querySelector('.vane-icon-mode').textContent = choice?.mode === 'url' ? '图片地址' : choice && entry ? entry.name : '自动'
      const node = key.startsWith('provider:') ? providerNodes[id] : nodes[id]
      if (node) node.file = file
    }
  }
  for (const row of iconRows) {
    const entry = automatic[row.dataset.iconKey]
    const tile = nodeIconTile(entry)
    const hint = document.createElement('small')
    hint.textContent = entry.file ? '默认匹配' : '默认字标'
    row.querySelector('.vane-icon-auto').append(tile, hint)
    row.addEventListener('toggle', () => { if (row.open && row.dataset.mode === 'library') updateLibrary(row) })
    row.querySelector('.vane-icon-library input').addEventListener('input', () => updateLibrary(row))
    row.querySelector('.vane-icon-library select').addEventListener('change', () => updateLibrary(row))
    const url = row.querySelector('input[type="url"]')
    url.addEventListener('input', () => {
      url.removeAttribute('aria-invalid')
      row.querySelector('.vane-url-status').textContent = ''
    })
    url.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); previewNodeUrl(row) }
    })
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
    channelSearch.value = ''
    filterChannels()
    populate(saved)
    selectTab(activeTab)
    updateLayout(saved)
    dialog.showModal()
    dialog.querySelector('.vane-options-content').scrollTop = 0
    dialog.querySelector('[role="tab"][aria-selected="true"]').focus({ preventScroll: true })
  })
  dialog.addEventListener('change', event => { if (event.target.closest('#vane-display')) preview(read()) })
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
    const row = event.target.closest('.vane-icon-row')
    const source = event.target.closest('[data-source]')?.dataset.source
    if (row && source) {
      setIconMode(row, source)
      if (source === 'auto') setNodeIcon(row.dataset.iconKey, null)
      return
    }
    const glyph = event.target.closest('[data-choose-icon]')
    if (row && glyph) {
      setNodeIcon(row.dataset.iconKey, { mode: 'library', value: glyph.dataset.chooseIcon })
      for (const button of row.querySelectorAll('[data-choose-icon]')) button.setAttribute('aria-pressed', String(button === glyph))
      return
    }
    const tab = event.target.closest('[data-tab]')
    if (tab) selectTab(tab.dataset.tab)
    switch (event.target.closest('[data-action]')?.dataset.action) {
      case 'preview-url': previewNodeUrl(row); break
      case 'dismiss': dismiss(); break
      case 'reset': populate(defaults); preview(read()); break
      case 'save': {
        const icons = readIconChoices()
        if (!icons) break
        const settings = { ...read(), icons }
        preview(settings)
        saved = settings
        dialog.close()
        say('显示设置已应用。')
        break
      }
    }
  })
  applyIcons(defaults.icons)
  render()
  const selected = new URLSearchParams(location.search).get('options')
  if (selected === 'icons') iconRows[0].open = true
  selectTab(selected === 'icons' ? 'icons' : 'display')
}
