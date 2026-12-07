'use strict'

mountVaneSettings()

function mountVaneSettings() {
  const filters = {
    agent: { all: '全部', observed: '已接入', custom: '已自定义' },
    provider: { all: '全部', enabled: '已启用', disabled: '已停用', unknown: '状态未知', custom: '已自定义' },
  }
  const endpointStatus = { observed: '已接入', enabled: '已启用', disabled: '已停用', unknown: '状态未知' }
  const endpoints = { agent: [], provider: [] }
  const endpointByKey = new Map(), automatic = Object.create(null)
  let draftIcons = {}, draftColors = {}
  let directoryState = 'loading', directoryRead, lastEndpoints = ''
  const directoryMessages = {
    loading: '正在读取供应商目录…',
    partial: '供应商目录暂不完整，已显示可读取和已观测的渠道。',
  }
  const roleFor = group => group === 'agent' ? 'client' : group
  function unpack(options) {
    const icons = {}, colors = {}
    for (const { role, id, source, value, color } of options.overrides) {
      const key = `${role === 'client' ? 'agent' : role}:${id}`
      if (source) icons[key] = { mode: source, value }
      if (color) colors[key] = color
    }
    return { ...options, period: options.window, icons, colors }
  }
  function pack(settings) {
    const { window, schemaVersion, overrides, ...fields } = vaneOptions.defaultOptions
    const values = Object.fromEntries(Object.keys(fields).map(key => [key, settings[key]]))
    const rows = [...new Set([...Object.keys(settings.icons), ...Object.keys(settings.colors)])].map(key => {
      const separator = key.indexOf(':')
      const role = roleFor(key.slice(0, separator)), id = key.slice(separator + 1)
      const icon = settings.icons[key], color = settings.colors[key]
      return { role, id, ...(icon && { source: icon.mode, value: icon.value }), ...(color && { color }) }
    })
    return { ...values, schemaVersion, window: settings.period, overrides: rows }
  }
  const defaults = unpack(vaneOptions.defaultOptions)
  const maxNodePadding = 12
  const settingsTabs = ['general', 'nodes', 'icons', 'about']
  const view = () => ({ themeMode: state.themeMode, motion: state.motion, period: state.period })
  let saved = unpack(preferences), before, activeTab = 'general', activeRole = 'agent'
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.id = 'vane-settings-button'
  trigger.className = 'icon-button'
  trigger.title = '设置'
  trigger.setAttribute('aria-label', '设置')
  trigger.setAttribute('aria-haspopup', 'dialog')
  trigger.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m10 3-.6 2.4-2 .9-2.2-1.1-2 2 1.1 2.2-.9 2L1 12v2l2.4.6.9 2-1.1 2.2 2 2 2.2-1.1 2 .9L10 23h3l.6-2.4 2-.9 2.2 1.1 2-2-1.1-2.2.9-2L22 14v-2l-2.4-.6-.9-2 1.1-2.2-2-2-2.2 1.1-2-.9L13 3Z" transform="translate(1 0) scale(.92)"/><circle cx="12" cy="12" r="2.9"/></svg>'
  const standalone = $('open-standalone')
  const embedded = Boolean(vaneHost)
  const writable = embedded || document.querySelector('meta[name="vane-options-writable"]')?.content === 'true'
  const address = $('standalone-address')
  const apiURL = document.querySelector('meta[name="vane-service"]')?.content
  let settingsKey = apiKey
  const serviceRequest = (path, options = {}, key = settingsKey) => fetch(`api/${path}`, {
    cache: 'no-store', signal: AbortSignal.timeout(8000), ...options, headers: { 'X-Vane-Key': key, 'Content-Type': 'application/json' },
  })
  const sameOptions = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  async function readPersisted(signal) {
    if (embedded) return vaneOptions.normalizeOptions(await vaneHost.options())
    const response = await serviceRequest('options', signal ? { signal } : {})
    if (response.ok) return vaneOptions.validateOptions(await response.json())
    if (response.status !== 401) throw Error('无法读取已保存的配置。')
    // A host restart replaces the service token. Read the new bootstrap without losing the draft.
    const url = new URL(location.href)
    url.search = url.hash = ''
    const page = await fetch(url, { cache: 'no-store', signal: signal || AbortSignal.timeout(4000) })
    if (!page.ok) throw Error('无法读取已保存的配置。')
    const bootstrap = new DOMParser().parseFromString(await page.text(), 'text/html')
    const key = bootstrap.querySelector('meta[name="vane-api"]')?.content
    if (!key) throw Error('无法读取已保存的配置。')
    const refreshed = await serviceRequest('options', signal ? { signal } : {}, key)
    if (!refreshed.ok) throw Error('无法读取已保存的配置。')
    const persisted = vaneOptions.validateOptions(await refreshed.json())
    settingsKey = key
    return persisted
  }
  async function confirmPersisted(canonical) {
    let lastError
    const signal = AbortSignal.timeout(5500)
    for (const delay of [0, 200, 450, 800, 1200, 1600]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      if (signal.aborted) break
      try {
        const value = await readPersisted(signal)
        if (sameOptions(value, canonical)) return value
        lastError = Error('保存后回读的配置不一致。')
      } catch (error) { lastError = error }
    }
    throw lastError
  }
  standalone.addEventListener('click', async () => {
    try {
      if (location.origin !== apiURL) throw Error('Remote Magpie')
      const response = await serviceRequest('open-browser', { method: 'POST' })
      if (!response.ok) throw Error('Unavailable')
    } catch {
      const field = address.querySelector('input')
      field.value = `${apiURL}/`
      address.showPopover()
      field.select()
    }
  })
  standalone.after(trigger)
  standalone.hidden = !embedded || !saved.showStandaloneShortcut
  const dialog = document.createElement('dialog')
  dialog.id = 'vane-options'
  dialog.setAttribute('aria-labelledby', 'vane-options-title')
  const iconRow = (role, { id, name, supplierName, status }) => `
    <details class="vane-icon-row" name="vane-icon-picker-${role}" data-icon="${imageAttr(id)}" data-icon-key="${role}:${imageAttr(id)}">
      <summary class="vane-setting-row">
        <span class="vane-icon-label"><img alt="" loading="lazy"><span><strong>${imageAttr(name)}</strong>${supplierName && supplierName !== name ? `<small>${imageAttr(supplierName)}</small>` : ''}</span></span>
        <span class="vane-endpoint-status" data-status="${status}">${endpointStatus[status] || ''}</span>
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
        <div class="vane-setting-row vane-color-row">
          <span><strong>节点配色</strong><small>默认取图标色，用于节点光环、连线和反光</small></span>
          <div class="vane-color-tools">
            <input type="color" data-node-color aria-label="${imageAttr(name)} 节点配色">
            <button type="button" data-action="auto-color">跟随图标</button>
          </div>
        </div>
      </div>
    </details>`
  const rolePanel = (role, label) => `
    <section id="vane-icon-pane-${role}" class="vane-icon-pane" role="tabpanel" aria-labelledby="vane-icon-tab-${role}" hidden>
      <div class="vane-icon-controls">
        <div class="vane-icon-filters" role="group" aria-label="筛选${label}">
          ${Object.entries(filters[role]).map(([id, name]) => `<button type="button" data-filter="${id}" aria-pressed="${id === 'all'}">${name}</button>`).join('')}
        </div>
        <label class="catalog-controls vane-endpoint-search">
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="4.75"/><path d="m11.5 11.5 4 4"/></svg>
          <input type="search" aria-label="搜索${label}" placeholder="搜索${label}或 ID">
        </label>
      </div>
      <div class="vane-endpoint-results" tabindex="0" role="region" aria-label="${label}列表">
        ${role === 'provider' ? '<p class="vane-directory-status" role="status" hidden></p>' : ''}
        <div class="vane-endpoint-list-head"><span>${role === 'provider' ? '渠道' : '客户端'}</span><span class="vane-endpoint-count" role="status"></span></div>
        <div class="vane-endpoint-rows">${endpoints[role].map(entry => iconRow(role, entry)).join('')}</div>
        <p class="vane-endpoint-empty" hidden>没有符合条件的条目</p>
      </div>
    </section>`
  dialog.innerHTML = `
    <header class="vane-options-head vane-settings-width">
      <div class="vane-options-heading"><button type="button" class="vane-settings-back" data-action="dismiss" aria-label="返回看板">${icon('back')}</button><h2 id="vane-options-title">设置</h2></div>
      <div class="vane-options-tabs" role="tablist" aria-label="设置分类">
        <button type="button" id="vane-tab-general" role="tab" data-tab="general" aria-controls="vane-general">常规</button>
        <button type="button" id="vane-tab-nodes" role="tab" data-tab="nodes" aria-controls="vane-nodes">节点展示</button>
        <button type="button" id="vane-tab-icons" role="tab" data-tab="icons" aria-controls="vane-icons">节点图标</button>
        <button type="button" id="vane-tab-about" role="tab" data-tab="about" aria-controls="vane-about">关于</button>
      </div>
    </header>
    <div class="vane-options-content">
      <div class="vane-settings-stack vane-settings-width" id="vane-general" role="tabpanel" aria-labelledby="vane-tab-general">
        <section class="vane-settings-section">
          <h3>外观</h3>
          <div class="vane-setting-row vane-choice-row" role="group" aria-labelledby="vane-theme-label">
            <strong id="vane-theme-label">主题</strong>
            <div class="vane-setting-choices">
              <label><input type="radio" name="theme" value="system"><span>跟随系统</span></label>
              <label><input type="radio" name="theme" value="light"><span>浅色</span></label>
              <label><input type="radio" name="theme" value="dark"><span>深色</span></label>
            </div>
          </div>
          ${vaneMaterialRow('canvasMaterial', '背景材质')}
          ${vaneMaterialRow('controlMaterial', '控件材质')}
          <div class="vane-setting-row vane-color-row">
            <span><strong>看板文字颜色</strong><small>适用于标题、数值和辅助文字</small></span>
            <div class="vane-color-tools"><input type="color" name="textColor" aria-label="看板文字颜色"><button type="button" data-action="auto-text">跟随主题</button></div>
          </div>
          <div class="vane-setting-row vane-padding-row" role="group" aria-labelledby="vane-padding-label">
            <span><strong id="vane-padding-label">图标留白</strong><small>图标到节点外圈的距离</small></span>
            <div class="vane-padding-controls">
              <input name="nodePadding" type="range" min="0" max="${maxNodePadding}" step="1" aria-label="图标留白" aria-valuetext="0 像素">
              <label class="vane-padding-number"><input name="nodePaddingNumber" type="number" min="0" max="${maxNodePadding}" step="1" inputmode="numeric" aria-label="图标留白像素值"><span aria-hidden="true">px</span></label>
            </div>
          </div>
          <div class="vane-appearance-sample"><span class="vane-appearance-icon"><img src="magpie.svg" alt=""></span><span>Magpie</span></div>
          <div class="vane-setting-row vane-choice-row" role="group" aria-labelledby="vane-ambient-label">
            <strong id="vane-ambient-label">背景光</strong>
            <div class="vane-setting-choices">
              <label><input type="radio" name="ambient" value="standard"><span>标准</span></label>
              <label><input type="radio" name="ambient" value="soft"><span>柔和</span></label>
              <label><input type="radio" name="ambient" value="off"><span>关闭</span></label>
            </div>
          </div>
        </section>
        <section class="vane-settings-section">
          <h3>动效</h3>
          <label class="vane-setting-row"><span><strong>播放动效</strong><small>遵循系统的减少动态设置</small></span><input name="motion" type="checkbox" role="switch"></label>
          <label class="vane-setting-row"><span><strong>动画倍率</strong><small>调节流光、漂移和背景光的速度</small></span><select name="motionScale"><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
          <div class="vane-motion-sample" aria-hidden="true"><i></i></div>
        </section>
        <section class="vane-settings-section">
          <h3>看板</h3>
          <label class="vane-setting-row"><span><strong>默认时间范围</strong><small>打开看板时使用</small></span><select name="period"><option value="1">近 1 小时</option><option value="6">近 6 小时</option><option value="24">近 24 小时</option><option value="today">今天</option><option value="yesterday">昨天</option><option value="7d">近 7 天</option><option value="30d">近 30 天</option><option value="all">全部</option></select></label>
          <div class="vane-setting-row"><span><strong>配置文件</strong><small>${writable ? '导入后应用，导出已保存的设置' : '在 Magpie 中应用配置，或在此导出已保存的设置'}</small></span><div class="vane-transfer"><button type="button" data-action="export">导出</button>${writable ? '<button type="button" data-action="import">导入</button>' : ''}<input type="file" accept=".json,application/json" hidden></div></div>

          <label class="vane-setting-row"${embedded ? '' : ' hidden'}><span><strong>显示独立网页快捷入口</strong><small>从看板右上角打开独立网页</small></span><input name="showStandaloneShortcut" type="checkbox" role="switch" aria-label="显示独立网页快捷入口"></label>
        </section>
      </div>
      <div class="vane-settings-stack vane-settings-width" id="vane-nodes" role="tabpanel" aria-labelledby="vane-tab-nodes" hidden>
        <section class="vane-settings-section">
          <h3>节点数量与排序</h3>
          <label class="vane-setting-row vane-limit-row"><span><strong>每侧直显数量</strong><small>含固定节点，超出部分可在「其他节点」查看</small></span>
            <span class="vane-limit-controls"><input type="range" name="limit" min="1" max="6" step="1" value="4" aria-label="每侧直显数量"><output id="vane-limit-count" aria-hidden="true"></output></span>
          </label>
          <label class="vane-setting-row"><span><strong>排序方式</strong><small>按当前时段排序，固定节点优先</small></span><select name="nodeSort"><option value="requests">请求数最多</option><option value="tokens">Token 最多</option><option value="recent">最近有请求</option><option value="name">名称升序</option></select></label>
          <label class="vane-setting-row"><span><strong>显示空闲供应商</strong><small>加入已启用、当前时段无请求的供应商</small></span><input name="showIdle" type="checkbox" role="switch"></label>
        </section>
        <section class="vane-settings-section">
          <h3>固定节点</h3>
          <p class="vane-pin-note">勾选后，即使当前时段没有请求也会保留。</p>
          <p class="vane-pin-note vane-directory-status" role="status" hidden></p>
          <div data-pin-picker="client"></div>
          <div data-pin-picker="provider"></div>
        </section>
      </div>
      <div class="vane-settings-width" id="vane-icons" role="tabpanel" aria-labelledby="vane-tab-icons" hidden>
        <div class="vane-icon-tabs" role="tablist" aria-label="节点类型">
          <button type="button" id="vane-icon-tab-agent" role="tab" data-role-tab="agent" aria-controls="vane-icon-pane-agent">Agent</button>
          <button type="button" id="vane-icon-tab-provider" role="tab" data-role-tab="provider" aria-controls="vane-icon-pane-provider">供应商</button>
        </div>
        ${rolePanel('agent', 'Agent')}
        ${rolePanel('provider', '供应商')}
      </div>
      <section class="vane-settings-width" id="vane-about" role="tabpanel" aria-labelledby="vane-tab-about" hidden>
        <div class="vane-settings-section vane-about-card">
          <span class="vane-about-mark" aria-hidden="true"></span>
          <div><h3>Vane</h3><p>当前版本 <span>0.3.0</span></p></div>
          <details><summary>发行说明</summary><p>在请求原行展开路由尝试、耗时、模型和用量，实时更新时保留阅读位置。</p>${embedded ? '' : '<a href="https://github.com/gzers/ezio-magpie-plugins/releases/tag/vane-v0.3.0" target="_blank" rel="noopener">Vane 0.3.0 ↗</a>'}</details>
        </div>
      </section>
    </div>
    <div class="vane-settings-footer"><p class="vane-settings-status vane-settings-width" role="status"></p>
    <footer class="vane-options-actions vane-settings-width"><button type="button" data-action="reset">恢复默认</button><div><button type="button" data-action="refresh" hidden>读取已保存设置</button><button type="button" class="vane-apply" data-action="save"${writable ? '' : ' hidden'}>应用</button></div></footer></div>`
  document.body.append(dialog)
  for (const id of ['vane-general', 'vane-nodes']) mountVaneSelects(dialog.querySelector(`#${id}`))
  const field = name => dialog.querySelector(`[name="${name}"]`)
  const selectedValue = name => dialog.querySelector(`input[name="${name}"]:checked`).value
  const paddingSlider = field('nodePadding'), paddingNumber = field('nodePaddingNumber')
  const shell = $('chart').closest('.shell')
  const appearanceSample = dialog.querySelector('.vane-appearance-sample')
  let paddingFrame = 0
  function updateNodePadding(value) {
    paddingSlider.setAttribute('aria-valuetext', `${value} 像素`)
    const padding = `${value}px`
    if (shell.style.getPropertyValue('--node-padding') === padding) return
    for (const surface of [shell, appearanceSample]) surface.style.setProperty('--node-padding', padding)
    if (!paddingFrame) paddingFrame = requestAnimationFrame(() => {
      paddingFrame = 0
      drawWires()
    })
  }
  function commitPaddingNumber() {
    const value = paddingNumber.valueAsNumber
    if (Number.isFinite(value)) paddingSlider.value = String(Math.max(0, Math.min(maxNodePadding, Math.round(value))))
    paddingNumber.value = paddingSlider.value
    updateNodePadding(paddingSlider.value)
  }
  paddingSlider.addEventListener('input', () => {
    paddingNumber.value = paddingSlider.value
    updateNodePadding(paddingSlider.value)
  })
  paddingNumber.addEventListener('input', () => {
    if (paddingNumber.value && paddingNumber.validity.valid) {
      paddingSlider.value = paddingNumber.value
      updateNodePadding(paddingSlider.value)
    }
  })
  paddingNumber.addEventListener('blur', commitPaddingNumber)
  paddingNumber.addEventListener('keydown', event => {
    if (event.key === 'Enter') commitPaddingNumber()
  })
  const previewDot = dialog.querySelector('.vane-motion-sample i')
  const sampleMotion = previewDot.animate([
    { left: '0%', opacity: .2, offset: 0 }, { opacity: 1, offset: .14 },
    { opacity: 1, offset: .85 }, { left: '100%', opacity: .1, offset: 1 },
  ], { duration: 2250, iterations: Infinity })
  sampleMotion.pause()
  function updateMotionSample(settings) {
    const available = settings.motion && !reducedMotion
    field('motionScale').disabled = !available
    syncVaneSelects(dialog)
    sampleMotion.updatePlaybackRate(settings.motionScale)
    if (available && dialog.open && activeTab === 'general') sampleMotion.play()
    else sampleMotion.pause()
  }
  let iconRows = []
  const panes = Object.fromEntries(Object.keys(endpoints).map(role => [role, dialog.querySelector(`#vane-icon-pane-${role}`)]))
  function filterEndpoints(role, scrollToTop = false) {
    const pane = panes[role], search = pane.querySelector('input[type="search"]')
    const term = search.value.trim().toLowerCase()
    const filter = pane.querySelector('[data-filter][aria-pressed="true"]').dataset.filter
    let visible = 0
    for (const row of pane.querySelectorAll('.vane-icon-row')) {
      const key = row.dataset.iconKey, entry = endpointByKey.get(key)
      const matchesStatus = filter === 'all' || (filter === 'custom' ? Boolean(draftIcons[key] || draftColors[key]) : entry.status === filter)
      const matchesSearch = [entry.name, entry.id, entry.supplierName || '', ...entry.aliases]
        .some(value => value.toLowerCase().includes(term))
      row.hidden = !matchesStatus || !matchesSearch
      if (!row.hidden) visible++
    }
    pane.querySelector('.vane-endpoint-count').textContent = `${visible} 项`
    pane.querySelector('.vane-endpoint-empty').hidden = visible > 0
    if (scrollToTop) pane.querySelector('.vane-endpoint-results').scrollTop = 0
  }
  function selectFilter(role, id) {
    for (const button of panes[role].querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button.dataset.filter === id))
    filterEndpoints(role, true)
  }
  function selectRole(role) {
    activeRole = role
    for (const tab of dialog.querySelectorAll('[data-role-tab]')) {
      const selected = tab.dataset.roleTab === role
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
      panes[tab.dataset.roleTab].hidden = !selected
    }
  }
  for (const [role, pane] of Object.entries(panes)) {
    pane.querySelector('.vane-endpoint-search input').addEventListener('input', () => filterEndpoints(role, true))
  }
  let draftPins = structuredClone(defaults.nodeDisplay.pins)
  const pinRoles = {
    client: { group: 'agent', label: 'Agent', eligible: 'observed', statuses: { observed: '已接入', unobserved: '未接入' } },
    provider: { group: 'provider', label: '供应商', eligible: 'enabled', statuses: { enabled: '已启用', disabled: '已停用', unknown: '状态未知' } },
  }
  const pinPickers = Object.fromEntries(Object.entries(pinRoles).map(([role, options]) => {
    const { group } = options
    const entries = []
    const picker = mountVaneNodePicker(dialog.querySelector(`[data-pin-picker="${role}"]`), { ...options, role, entries,
      emptyMessage(status, term) {
        if (term || status === 'fixed') return ''
        if (group === 'agent' && status === 'observed') {
          if (archiveState === 'loading') return '正在读取 Agent 请求记录…'
          if (archiveState === 'error') return '暂时无法读取请求记录，可切到全部状态。'
          return '尚未观测到已接入的 Agent，可切到全部状态。'
        }
        if (group === 'provider') {
          if (directoryMessages[directoryState]) return directoryMessages[directoryState]
          if (status === 'enabled' && endpoints.provider.some(entry => entry.status === 'unknown')) return '部分渠道启停状态未知，可切到全部状态。'
          if (status === 'enabled') return '暂未找到已启用的供应商，可切到全部状态。'
        }
        return ''
      },
      getIcon: entry => effectiveIcon(`${group}:${entry.id}`, draftIcons).src,
      onChange(changedRole, selected) {
        draftPins[changedRole] = selected
        previewNodeDisplay()
      },
    })
    return [role, picker]
  }))
  const nodeDisplay = () => ({ limit: Number(field('limit').value), sort: field('nodeSort').value,
    showIdle: field('showIdle').checked, pins: structuredClone(draftPins) })
  const read = () => ({ canvasMaterial: selectedValue('canvasMaterial'), controlMaterial: selectedValue('controlMaterial'), period: field('period').value, theme: selectedValue('theme'), ambient: selectedValue('ambient'),
    motion: field('motion').checked, motionScale: Number(field('motionScale').value),
    showStandaloneShortcut: field('showStandaloneShortcut').checked,
    nodeDisplay: nodeDisplay(),
    icons: structuredClone(draftIcons), colors: structuredClone(draftColors),
    textColor: field('textColor').dataset.custom || '', nodePadding: Number(paddingSlider.value) })
  function populate(settings) {
    for (const key of ['period', 'motionScale']) field(key).value = settings[key]
    const display = settings.nodeDisplay
    field('limit').min = '1'
    field('limit').value = display.limit
    field('nodeSort').value = display.sort
    field('showIdle').checked = display.showIdle
    draftPins = structuredClone(display.pins)
    paddingSlider.value = settings.nodePadding
    paddingNumber.value = paddingSlider.value
    for (const key of ['theme', 'ambient', 'canvasMaterial', 'controlMaterial']) dialog.querySelector(`input[name="${key}"][value="${settings[key]}"]`).checked = true
    field('motion').checked = settings.motion
    field('showStandaloneShortcut').checked = settings.showStandaloneShortcut
    draftIcons = structuredClone(settings.icons)
    draftColors = structuredClone(settings.colors)
    field('textColor').dataset.custom = settings.textColor
    updateAppearance(settings)
    for (const row of iconRows) {
      const choice = draftIcons[row.dataset.iconKey]
      const url = row.querySelector('input[type="url"]')
      url.value = choice?.mode === 'url' ? choice.value : ''
      url.removeAttribute('aria-invalid')
      row.querySelector('.vane-url-status').textContent = ''
      row.querySelector('.vane-icon-library select').value = automatic[row.dataset.iconKey].group === 'generic'
        ? 'generic' : automatic[row.dataset.iconKey].group
      setIconMode(row, choice?.mode || 'auto')
    }
    applyIcons(draftIcons)
    for (const role of Object.keys(panes)) filterEndpoints(role)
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
    mountVaneSelects(library)
    syncVaneSelects(library)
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
    filterEndpoints(activeRole)
    render()
  }
  function readNodeUrl(row) {
    const field = row.querySelector('input[type="url"]'), status = row.querySelector('.vane-url-status')
    const value = field.value.trim()
    const valid = vaneOptions.validImageUrl(value)
    field.setAttribute('aria-invalid', String(!valid))
    if (!valid) { status.textContent = '请输入不含用户名或密码的 HTTPS 图片地址。'; return }
    const url = new URL(value).href
    return url
  }
  function previewNodeUrl(row) {
    const url = readNodeUrl(row)
    if (!url) return
    setNodeIcon(row.dataset.iconKey, { mode: 'url', value: url })
    const status = row.querySelector('.vane-url-status')
    const probe = new Image()
    probe.referrerPolicy = 'no-referrer'
    probe.src = url
    status.textContent = '正在加载图片…'
    probe.decode().then(
      () => { if (draftIcons[row.dataset.iconKey]?.value === url) status.textContent = '图片已加载。' },
      () => { if (draftIcons[row.dataset.iconKey]?.value === url) status.textContent = '图片不可用，已显示默认图标。' },
    )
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
        const role = id.split(':')[0]
        selectTab('icons')
        selectRole(role)
        if (row.hidden) {
          panes[role].querySelector('.vane-endpoint-search input').value = ''
          selectFilter(role, 'all')
        }
        row.open = true
        field.focus()
        return null
      }
      icons[id] = { mode: 'url', value: url }
    }
    return icons
  }
  function syncNodeDisplayControls(display) {
    const limit = field('limit')
    limit.min = String(Math.max(1, display.pins.client.length, display.pins.provider.length))
    limit.setAttribute('aria-valuetext', `${display.limit} 个`)
    dialog.querySelector('#vane-limit-count').textContent = `${display.limit} 个`
    const banks = nodeBanks(ledger(), liveFlows(), display)
    for (const [role, bank] of Object.entries(banks)) {
      const group = pinRoles[role].group
      const entries = endpoints[group].filter(entry => entry.group === group || display.pins[role].includes(entry.id)).map(entry => ({ ...entry,
        key: entry.id, status: entry.status || 'unobserved',
      }))
      const tallies = new Map(entries.map(entry => [entry.id, bank.tallies.get(dynamicNodes.get(`${role}:${entry.id}`))]))
      pinPickers[role].update({ entries, selected: display.pins[role], limit: display.limit, tallies })
    }
  }
  function effectiveIcon(key, icons) {
    const choice = icons[key], fallback = automatic[key]
    const entry = choice?.mode === 'library' ? iconsByKey.get(choice.value) || fallback : fallback
    const file = iconFile(entry)
    return { choice, entry, file, fallback: glyphSrc(file), src: choice?.mode === 'url' ? choice.value : glyphSrc(file) }
  }
  function applyIcons(icons) {
    const palette = getComputedStyle(document.documentElement)
    setIconOverrides(pack({ ...defaults, icons, colors: draftColors }).overrides)
    for (const row of iconRows) {
      const key = row.dataset.iconKey
      const image = effectiveIcon(key, icons)
      setNodeImage(row.querySelector('summary img'), image)
      row.querySelector('.vane-icon-mode').textContent = image.choice?.mode === 'url' ? '图片地址' : image.choice ? image.entry.name : '自动'
      const color = draftColors[key]
      const picker = row.querySelector('[data-node-color]')
      if (document.activeElement !== picker) picker.value = color || palette.getPropertyValue(`--${nodeIconAccent(image.file)}`).trim()
      row.querySelector('[data-action="auto-color"]').disabled = !color
    }
  }
  function refreshEndpoints(settings, keepEditing = false) {
    const agents = new Map(findNodeIcons('agent', '').map(entry => [entry.id, entry.name]))
    agents.set('shared', '共用入口')
    agents.set('unknown', '来源未识别')
    const providers = new Map(providerDirectory)
    for (const node of Object.values(nodes)) {
      if (node.role === 'client' && !agents.has(node.stable)) agents.set(node.stable, node.name)
      if (node.role === 'provider' && node.stable && !providers.has(node.stable)) providers.set(node.stable, { name: node.name, status: 'unknown' })
    }
    for (const role of ['client', 'provider']) {
      const ids = [...settings.nodeDisplay.pins[role], ...Object.keys(settings.icons).concat(Object.keys(settings.colors))
        .filter(key => key.startsWith(`${role === 'client' ? 'agent' : role}:`)).map(key => key.slice(key.indexOf(':') + 1))]
      for (const id of ids) {
        if (role === 'client' && !agents.has(id)) agents.set(id, id)
        if (role === 'provider' && !providers.has(id)) providers.set(id, { name: id, status: 'unknown' })
      }
    }
    // A directory refresh can remove the channel whose URL is still being entered.
    if (keepEditing) for (const row of iconRows) {
      const key = row.dataset.iconKey
      const entry = endpointByKey.get(key)
      if (!key.startsWith('provider:') || !entry || providers.has(entry.id) || row.dataset.mode !== 'url') continue
      if (row.querySelector('input[type="url"]').value !== (draftIcons[key]?.value || '')) {
        providers.set(entry.id, { name: entry.name, status: 'unknown' })
      }
    }
    endpoints.agent = [...agents].map(([id, name]) => ({ id, name, status: observedAgents.has(id) ? 'observed' : '', group: ['shared', 'unknown'].includes(id) ? 'generic' : 'agent' }))
    endpoints.provider = [...providers].map(([id, row]) => ({ id, ...row, group: 'provider' }))
    const order = { observed: 0, enabled: 0, disabled: 1, unknown: 2, '': 2 }
    endpointByKey.clear()
    for (const [group, entries] of Object.entries(endpoints)) {
      const container = panes[group].querySelector('.vane-endpoint-rows')
      const previous = new Map([...container.children].map(row => [row.dataset.iconKey, row]))
      for (const entry of entries) {
        const entryIcon = entryFor(roleFor(group), entry.id, entry.name)
        const key = `${group}:${entry.id}`
        entry.aliases = entryIcon.aliases
        entry.supplierName = group === 'provider' && entryIcon.group === 'provider' ? entryIcon.name : ''
        automatic[key] = entryIcon
        endpointByKey.set(key, entry)
      }
      entries.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name))
      for (const row of previous.values()) if (!endpointByKey.has(row.dataset.iconKey)) row.remove()
      const focused = document.activeElement
      entries.forEach((entry, index) => {
        const key = `${group}:${entry.id}`
        let row = previous.get(key)
        const stamp = JSON.stringify([entry.name, entry.supplierName, entry.status, automatic[key].key])
        if (row?.dataset.endpoint !== stamp) {
          const template = document.createElement('template')
          template.innerHTML = iconRow(group, entry)
          const fresh = template.content.firstElementChild
          const hint = document.createElement('small')
          hint.textContent = automatic[key].file ? '默认匹配' : '默认字标'
          if (row) {
            row.querySelector('.vane-icon-label > span').replaceChildren(...fresh.querySelector('.vane-icon-label > span').childNodes)
            const status = row.querySelector('.vane-endpoint-status')
            status.textContent = endpointStatus[entry.status] || ''
            status.dataset.status = entry.status
            row.querySelector('[data-node-color]').setAttribute('aria-label', `${entry.name} 节点配色`)
          } else {
            row = fresh
            bindIconRow(row)
            const choice = settings.icons[key]
            row.querySelector('input[type="url"]').value = choice?.mode === 'url' ? choice.value : ''
            setIconMode(row, choice?.mode || 'auto')
          }
          row.querySelector('.vane-icon-auto').replaceChildren(nodeIconTile(automatic[key]), hint)
          row.dataset.endpoint = stamp
        }
        if (container.children[index] !== row) container.insertBefore(row, container.children[index] || null)
      })
      if (container.contains(focused) && document.activeElement !== focused) focused.focus({ preventScroll: true })
    }
    iconRows = [...dialog.querySelectorAll('[data-icon]')]
  }
  function bindIconRow(row) {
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
  function refreshOpenEndpoints(force = false) {
    const version = `${endpointRevision}:${archiveState}:${directoryState}`
    if (!dialog.open || (!force && version === lastEndpoints)) return
    lastEndpoints = version
    const settings = read()
    refreshEndpoints(settings, true)
    applyIcons(draftIcons)
    for (const role of Object.keys(panes)) filterEndpoints(role)
    syncNodeDisplayControls(settings.nodeDisplay)
    for (const status of dialog.querySelectorAll('.vane-directory-status')) {
      status.textContent = directoryMessages[directoryState] || ''
      status.hidden = !status.textContent
    }
  }
  function paletteColor(token) {
    return getComputedStyle(document.documentElement).getPropertyValue(token).trim()
  }
  function updateAppearance(settings) {
    applyVaneMaterials(settings)
    document.documentElement.dataset.ambient = settings.ambient
    updateNodePadding(settings.nodePadding)
    const color = settings.textColor
    shell.style.color = color
    for (const surface of [shell, appearanceSample]) surface.style.setProperty('--text', color || null)
    shell.style.setProperty('--soft', color ? `color-mix(in srgb, ${color} 88%, var(--page))` : null)
    shell.style.setProperty('--muted', color ? `color-mix(in srgb, ${color} 78%, var(--page))` : null)
    field('textColor').value = color || paletteColor('--text')
    dialog.querySelector('[data-action="auto-text"]').disabled = !color
  }
  function preview(settings) {
    state.themeMode = settings.theme === saved.theme ? before.themeMode : settings.theme
    applyTheme()
    applyIcons(settings.icons)
    updateAppearance(settings)
    state.motion = settings.motion === saved.motion ? before.motion : settings.motion
    state.motionScale = settings.motionScale
    state.ambient = settings.ambient
    state.nodeDisplay = settings.nodeDisplay
    updateMotionSample(settings)
    const period = settings.period === saved.period ? before.period
      : settings.period === state.period.key ? state.period : readPeriod(settings.period)
    if (period !== state.period) applyPeriod(period, { updateURL: false })
    else render()
    schedulePlayback()
    syncNodeDisplayControls(settings.nodeDisplay)
  }
  function selectTab(id) {
    const content = dialog.querySelector('.vane-options-content')
    if (activeTab !== id) content.scrollTop = 0
    if (id !== 'nodes') for (const picker of Object.values(pinPickers)) picker.close()
    content.dataset.panel = id
    activeTab = id
    dialog.querySelector('.vane-options-actions').hidden = id === 'about'
    if (dialog.open) updateMotionSample(read())
    for (const tab of dialog.querySelectorAll('[data-tab]')) {
      const selected = id === tab.dataset.tab
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
      dialog.querySelector(`#${tab.getAttribute('aria-controls')}`).hidden = !selected
    }
  }
  let opening = false
  function acceptSettings(canonical) {
    const settings = unpack(canonical)
    preview(settings)
    // A new default takes precedence over a carried-over temporary URL override.
    if (settings.theme !== saved.theme || settings.period !== saved.period) {
      const url = new URL(location.href)
      if (settings.theme !== saved.theme) url.searchParams.delete('theme')
      if (settings.period !== saved.period) for (const name of ['window', 'from', 'to']) url.searchParams.delete(name)
      try { history.replaceState(null, '', url) } catch { /* The host can forbid history updates. */ }
    }
    preferences = canonical
    saved = settings
    standalone.hidden = !embedded || !saved.showStandaloneShortcut
  }
  async function reloadSaved() {
    const canonical = await readPersisted()
    if (!sameOptions(canonical, preferences)) acceptSettings(canonical)
    before = view()
    refreshEndpoints(saved)
    populate(saved)
    syncNodeDisplayControls(nodeDisplay())
    dialog.querySelector('[data-action="refresh"]').hidden = true
  }
  trigger.addEventListener('click', async () => {
    if (dialog.open || saving || opening) return
    opening = true
    before = view()
    message('')
    try { await reloadSaved() }
    catch {
      refreshEndpoints(saved)
      populate(saved)
      message('暂时无法读取最新设置。')
    } finally { opening = false }
    selectTab('general')
    dialog.showModal()
    if (!writable) message('此入口无法保存设置。请在 Magpie 的 Vane 概览中修改。')
    updateMotionSample(saved)
    dialog.querySelector('.vane-options-content').scrollTop = 0
    dialog.querySelector('[data-tab][aria-selected="true"]').focus({ preventScroll: true })
    refreshOpenEndpoints(true)
    void loadProviders()
  })
  function previewNodeDisplay() {
    state.nodeDisplay = nodeDisplay()
    render()
    syncNodeDisplayControls(state.nodeDisplay)
  }
  dialog.addEventListener('change', event => {
    if (event.target === field('showStandaloneShortcut')) return
    if (event.target === paddingSlider || event.target === paddingNumber || event.target === field('limit') || event.target.closest('.vane-node-picker')) return
    if (event.target.closest('#vane-nodes')) previewNodeDisplay()
    else if (event.target.closest('#vane-general')) preview(read())
  })
  dialog.addEventListener('input', event => {
    const control = event.target
    if (control === field('limit')) {
      previewNodeDisplay()
    } else if (control === field('textColor')) {
      control.dataset.custom = control.value
      updateAppearance(read())
    } else if (control.matches('[data-node-color]')) {
      const key = control.closest('.vane-icon-row').dataset.iconKey
      draftColors[key] = control.value
      setNodeIcon(key, draftIcons[key])
    }
  })
  dialog.addEventListener('cancel', event => { event.preventDefault(); saveSettings() })
  dialog.addEventListener('close', () => {
    for (const picker of Object.values(pinPickers)) picker.close()
    sampleMotion.pause()
    trigger.focus({ preventScroll: true })
  })
  motionPreference.addEventListener('change', () => { if (dialog.open) updateMotionSample(read()) })
  systemDark.addEventListener('change', () => {
    if (dialog.open && state.themeMode === 'system') {
      updateAppearance(read())
      applyIcons(draftIcons)
    }
  })
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.stopPropagation(); return }
    if (!event.target.matches('[data-tab], [data-role-tab]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    if (event.target.matches('[data-role-tab]')) {
      event.preventDefault()
      const next = event.key === 'Home' ? 'agent' : event.key === 'End' ? 'provider' : activeRole === 'agent' ? 'provider' : 'agent'
      selectRole(next)
      dialog.querySelector(`[data-role-tab="${next}"]`).focus()
      return
    }
    event.preventDefault()
    const index = settingsTabs.indexOf(activeTab)
    const offset = event.key === 'ArrowLeft' ? -1 : 1
    const next = event.key === 'Home' ? settingsTabs[0] : event.key === 'End' ? settingsTabs.at(-1)
      : settingsTabs[(index + offset + settingsTabs.length) % settingsTabs.length]
    selectTab(next)
    dialog.querySelector(`[data-tab="${next}"]`).focus()
  })
  dialog.addEventListener('click', async event => {
    const roleTab = event.target.closest('[data-role-tab]')
    if (roleTab) return selectRole(roleTab.dataset.roleTab)
    const filter = event.target.closest('[data-filter]')
    if (filter) return selectFilter(activeRole, filter.dataset.filter)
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
      case 'auto-color': {
        const key = row.dataset.iconKey
        delete draftColors[key]
        setNodeIcon(key, draftIcons[key])
        break
      }
      case 'auto-text':
        field('textColor').dataset.custom = ''
        updateAppearance(read())
        break
      case 'dismiss': await saveSettings(); break
      case 'reset': if (writable) { populate(defaults); preview(read()) } break
      case 'refresh':
        try { await reloadSaved(); message('已读取保存的设置。') }
        catch { message('暂时无法读取已保存的设置，草稿已保留。') }
        break
      case 'import': fileInput.click(); break
      case 'export': exportSettings(); break
      case 'save': await saveSettings(); break
    }
  })
  let saving = false
  async function saveSettings() {
    if (saving) return
    if (!writable) { dialog.close(); return }
    commitPaddingNumber()
    const icons = readIconChoices()
    if (!icons) return
    const apply = dialog.querySelector('[data-action="save"]')
    const refresh = dialog.querySelector('[data-action="refresh"]')
    const content = dialog.querySelector('.vane-options-content')
    const reset = dialog.querySelector('[data-action="reset"]')
    saving = apply.disabled = reset.disabled = refresh.disabled = content.inert = true
    message('正在保存设置…')
    try {
      const canonical = vaneOptions.validateOptions(pack({ ...read(), icons }))
      const current = await readPersisted()
      if (!sameOptions(current, preferences) && !sameOptions(current, canonical)) {
        refresh.hidden = false
        throw Error('其他入口已更新设置。可读取最新配置后重新修改。')
      }
      let persisted = current
      if (!sameOptions(current, canonical)) {
        savingHostSettings = true
        visibilityChanged()
        try {
          if (embedded) {
            const ack = await vaneHost.save(canonical)
            if (!sameOptions(vaneOptions.normalizeOptions(ack), canonical)) throw Error('Magpie 保存回执不一致。')
          } else {
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(current)))
            const revision = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
            const response = await serviceRequest('options', { method: 'POST', body: JSON.stringify({ settings: canonical, revision }) })
            if (response.status === 409) { refresh.hidden = false; throw Error('其他入口正在保存或已更新设置。') }
            if (!response.ok) {
              const error = Error('服务未能保存配置。')
              error.rejected = true
              throw error
            }
          }
        } catch (error) {
          // A host restart can interrupt the reply after the write has committed.
          if (!refresh.hidden || error.rejected) throw error
          persisted = await confirmPersisted(canonical).catch(() => { throw error })
        }
        if (!sameOptions(persisted, canonical)) persisted = await confirmPersisted(canonical)
      }
      acceptSettings(persisted)
      refresh.hidden = true
      dialog.close()
      say('设置已应用。')
    } catch (error) { message(`保存失败，草稿已保留。${error.message}`) }
    finally {
      saving = apply.disabled = reset.disabled = refresh.disabled = content.inert = false
      if (savingHostSettings) { savingHostSettings = false; visibilityChanged() }
    }
  }
  const fileInput = dialog.querySelector('input[type="file"]')
  const message = text => { dialog.querySelector('.vane-settings-status').textContent = text }
  if (!writable) for (const panel of dialog.querySelectorAll('[role=tabpanel]:not(#vane-about)')) panel.inert = true
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0]
    fileInput.value = ''
    if (!file || !writable || saving) return
    try {
      if (file.size > 65536) throw Error('配置文件超过 64 KiB。')
      const incoming = unpack(vaneOptions.importOptions(await file.text()))
      refreshEndpoints(incoming)
      populate(incoming)
      preview(read())
      message('已读取配置，点「应用」保存。')
    } catch (error) { message(`无法导入配置。${error.message}`) }
  })
  function exportSettings() {
    const text = JSON.stringify({ plugin: 'ezio-magpie-page-vane', options: preferences }, null, 2)
    if (!embedded) {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      const download = document.createElement('a')
      download.href = url
      download.download = 'vane-settings.json'
      download.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      return
    }
    const exportDialog = document.createElement('dialog')
    exportDialog.className = 'vane-export'
    exportDialog.innerHTML = '<h3>Vane 配置</h3><textarea aria-label="Vane 配置 JSON" readonly></textarea><button type="button">关闭</button>'
    const data = exportDialog.querySelector('textarea')
    data.value = text
    exportDialog.querySelector('button').onclick = () => exportDialog.close()
    exportDialog.addEventListener('close', () => exportDialog.remove(), { once: true })
    dialog.append(exportDialog)
    exportDialog.showModal()
    data.select()
  }
  function loadProviders() {
    if (directoryRead) return directoryRead
    directoryRead = (async () => {
      try {
        const response = await serviceRequest('providers')
        if (!response.ok) throw Error('Provider directory unavailable')
        const data = await response.json()
        if (!Array.isArray(data.providers)) throw Error('Invalid provider directory')
        providerDirectory.clear()
        for (const provider of data.providers) {
          if (typeof provider.id !== 'string' || !provider.id || typeof provider.name !== 'string') continue
          const status = provider.enabled === true ? 'enabled' : provider.enabled === false ? 'disabled' : 'unknown'
          providerDirectory.set(provider.id, { name: provider.name, status })
        }
        directoryState = data.complete ? 'ready' : 'partial'
      } catch {
        providerDirectory.clear()
        directoryState = 'partial'
      }
      refreshOpenEndpoints(true)
      render()
    })().finally(() => { directoryRead = null })
    return directoryRead
  }
  async function refreshViewSettings() {
    if (dialog.open || saving || opening) return
    try {
      const canonical = await readPersisted()
      if (!dialog.open && !saving && !opening && !sameOptions(canonical, preferences)) {
        before = view()
        acceptSettings(canonical)
      }
    } catch { /* The next settings opening retries the authoritative read. */ }
  }
  window.addEventListener('focus', refreshViewSettings)
  window.addEventListener('message', event => {
    if (embedded && event.source === parent && event.data?.magpie === 1 && event.data?.event === 'visibility' && event.data.data?.visible === true) void refreshViewSettings()
  })
  window.addEventListener('vane-viewchange', () => refreshOpenEndpoints())
  void loadProviders()
  setIconOverrides(preferences.overrides)
  updateAppearance(saved)
  render()
  selectRole('agent')
  selectTab('general')
}
