'use strict'

// Only the review document loads this adapter. The board also opens independently.
const boardUrl = new URL('board.html', location.href)
const query = new URLSearchParams(location.search)
for (const key of ['scene', 'step', 'request', 'node', 'window', 'from', 'to', 'theme', 'options']) {
  if (query.has(key)) boardUrl.searchParams.set(key, query.get(key))
}
const legacyRouting = ['routing-inline', 'routing-workspace', 'routing-detail'].includes(query.get('review'))
if (!query.has('scene') && !query.has('request') && !query.has('node')) {
  boardUrl.searchParams.set('scene', legacyRouting || !query.size ? 'normal' : 'model-compare')
  if ((legacyRouting || !query.size) && !query.has('options')) boardUrl.searchParams.set('request', 'fallback')
}
const pages = [
  { id: 'routing', frame: 'board', group: 'Vane', title: 'Vane 概览', url: boardUrl, kind: 'functional' },
  { id: 'superba', group: 'Superba for Magpie', title: '插件设置', path: 'superba/settings.html', kind: 'functional' },
  { id: 'components', group: '公共资源', title: '公共组件', path: 'components.html?v=unified-live-toolbar', kind: 'nonfunctional' },
  { id: 'icons', group: '公共资源', title: '图标库', path: 'library.html', kind: 'nonfunctional' },
  { id: 'diagnostics', group: '评审资料', title: 'Krill 渠道实测', path: 'review-materials/krill.html', kind: 'nonfunctional' },
]
for (const page of pages) {
  page.url ||= new URL(page.path, location.href)
  if (query.has('theme')) page.url.searchParams.set('theme', query.get('theme'))
}
if (query.get('review') === 'channels') pages.find(page => page.id === 'icons').url.searchParams.set('group', 'configured')
const initialPage = query.get('review') === 'channels' ? 'icons' : query.get('review')
const initial = pages.find(page => page.id === initialPage) || pages[0]
if (location.protocol === 'file:') location.replace(initial.url.href)
else mountReview()

function mountReview() {
  const frame = document.getElementById('board')
  const workspace = document.getElementById('workspace')
  const host = document.getElementById('review-tools')
  const presets = { landscape: { width: 1100, height: 760 }, portrait: { width: 540, height: 960 } }
  const requested = query.get('viewport')
  const initialPreset = Object.hasOwn(presets, requested) ? requested : matchMedia('(max-width: 760px)').matches ? 'portrait' : 'landscape'
  const theme = ['light', 'dark'].includes(query.get('theme')) ? query.get('theme') : 'system'
  const baseAccent = '#96e1d1'
  const environment = PrototypeReview.createEnvironment({ viewportMode: 'fixed', ...presets[initialPreset], theme, accent: baseAccent })
  let fit = true
  let standaloneView = false
  let review

  function fitZoom({ width, height }) {
    const scale = Math.min(workspace.clientWidth / width, workspace.clientHeight / height, 1)
    return Math.max(.1, Math.floor(scale * 100) / 100)
  }
  function fitCanvas() {
    const state = environment.getState()
    if (fit && state.viewportMode === 'fixed') environment.set({ zoom: fitZoom(state) })
  }
  function ready(doc) {
    const view = doc.defaultView, board = view.vanePreview
    if (view.setComponentTheme) {
      const apply = state => view.setComponentTheme(state.theme)
      apply(environment.getState())
      return environment.subscribe(apply)
    }
    if (!board) throw new Error('看板加载失败，请刷新重试。')
    board.setStandaloneView(standaloneView)
    function apply(state) {
      board.setBoardTheme(state.theme)
      if (state.accent === baseAccent) doc.documentElement.style.removeProperty('--accent')
      else doc.documentElement.style.setProperty('--accent', state.accent)
    }
    const fromBoard = () => {
      const chosen = board.snapshot().themeMode
      if (chosen !== environment.getState().theme) environment.set({ theme: chosen })
    }
    apply(environment.getState())
    const unsub = environment.subscribe(apply)
    view.addEventListener('vane-themechange', fromBoard)
    return () => {
      unsub()
      view.removeEventListener('vane-themechange', fromBoard)
    }
  }
  function renderParameters(slot, context) {
    const view = context.doc.defaultView, board = view.vanePreview
    if (!board) return
    let reopen
    if (view.vaneRouteDetail) {
      const picker = document.createElement('label')
      picker.className = 'prototype-field rd-review-examples'
      picker.textContent = '请求样例'
      const select = document.createElement('select')
      select.setAttribute('aria-label', '请求样例')
      select.add(new Option('选择请求', ''))
      for (const [id, name] of [['single','首次答复'],['fallback','429 后改道'],['partial','仅有账本'],['reported','厂商回报差异与上下文']]) select.add(new Option(name,id))
      select.onchange = () => view.vaneRouteDetail.showExample(select.value)
      picker.append(select)
      slot.append(picker)
      if (view.vaneRouteDetail.reopen) {
        reopen = document.createElement('button')
        reopen.type = 'button'
        reopen.textContent = '重新打开上次请求'
        reopen.onclick = () => view.vaneRouteDetail.reopen()
        slot.append(reopen)
      }
    }
    slot.append(document.getElementById('route-parameters').content.cloneNode(true))
    const control = id => slot.querySelector(`#${id}`)
    const scene = control('scenario'), phase = control('phase-step'), route = control('speed-route')
    const routes = control('speed-controls'), reading = control('speed-reading')
    const rateButtons = [...routes.querySelectorAll('[data-rate]')]
    for (const name of new Set(board.phases.map(step => step.group))) {
      const group = document.createElement('optgroup')
      group.label = name
      for (const step of board.phases.filter(step => step.group === name)) group.append(new Option(step.label, step.id))
      phase.append(group)
    }
    function updateRate() {
      if (document.hidden || routes.hidden) return
      const { override, output } = board.rate(route.value)
      for (const button of rateButtons) {
        const pressed = String(button.dataset.rate === String(override ?? 'auto'))
        if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed)
      }
      const value = override ?? output
      const text = value == null ? '采样不足 · 中性节奏' : `${override == null ? '样例采样' : '指定'} · ${Math.round(value)} tok/s`
      if (reading.textContent !== text) reading.textContent = text
    }
    function sync() {
      const model = board.snapshot()
      scene.value = model.scene
      control('compare-models').setAttribute('aria-pressed', String(model.scene === 'model-compare'))
      control('repeat-sample').hidden = !model.concurrent
      control('phase-controls').hidden = !model.phase
      if (model.phase) phase.value = model.phase
      routes.hidden = !model.replies.length
      const key = route.value
      route.replaceChildren(...model.replies.map(flow => new Option(flow.name, flow.key)))
      if (model.replies.some(flow => flow.key === key)) route.value = key
      updateRate()
      const url = new URL(view.location.href)
      const example = slot.querySelector('.rd-review-examples select')
      if (example) example.value = model.request || ''
      if (reopen) reopen.hidden = !view.vaneRouteDetail.reopenableRequest()
      url.searchParams.delete('options')
      const reviewUrl = new URL(location.href)
      reviewUrl.searchParams.set('review', context.page)
      for (const [key, value] of Object.entries({scene: model.scene, step: model.phase, window: model.period, from: model.from, to: model.to, request: model.request, node: model.node, theme: model.themeMode})) {
        for (const address of [url, reviewUrl]) {
          if (value) address.searchParams.set(key, value)
          else address.searchParams.delete(key)
        }
      }
      if (reviewUrl.href !== location.href) history.replaceState(null, '', reviewUrl)
      const link = review?.getSlots().navigation.querySelector('a')
      if (link) link.href = url.href
      view.document.getElementById('open-standalone').href = url.href
    }
    function selectScene(value) {
      board.resetScene(value)
    }
    scene.onchange = () => selectScene(scene.value)
    control('compare-models').onclick = () => selectScene('model-compare')
    phase.onchange = () => board.setPhase(phase.value)
    control('phase-next').onclick = () => board.setPhase(phase.options[(phase.selectedIndex + 1) % phase.length].value)
    control('repeat-sample').onclick = () => {
      board.restartConcurrent()
      updateRate()
    }
    route.onchange = updateRate
    for (const button of rateButtons) button.onclick = () => {
      board.setRate(route.value, button.dataset.rate === 'auto' ? 'auto' : Number(button.dataset.rate))
      updateRate()
    }
    sync()
    view.addEventListener('vane-viewchange', sync)
    view.addEventListener('vane-themechange', sync)
    const timer = setInterval(updateRate, 300)
    return () => {
      clearInterval(timer)
      view.removeEventListener('vane-viewchange', sync)
      view.removeEventListener('vane-themechange', sync)
    }
  }
  review = PrototypeReview.mount({
    layout: 'full', persistentSidebar: true, container: document.getElementById('review-layout'),
    workspace, viewport: document.getElementById('viewport'), frame, host, completeWindow: true,
    product: 'Vane · 请求流向', version: query.has('options') ? 'Vane 设置' : '水镜 · 离线样例', previewUrl: boardUrl.href,
    environment, platforms: ['web'], toolTheme: 'dark',
    expandedGroups: ['navigation', 'parameters'], groupOrder: ['navigation', 'parameters', 'canvas', 'appearance', 'annotations', 'sources', 'object'],
    pages,
    onPageChange(page) { showPage(page.id) },
    sources: ['Vane 使用离线路由记录和输出采样。Superba 使用协作包 EVD-EMP-20261205-02 收录的 Krill 分项实测回执。'],
    components: [{ name: '回传链路', description: '渠道在右，客户端在左。青色箭头指向收到应答的一侧。',
      render(sample) { sample.textContent = 'OpenCode　←　Magpie　←　GZGG-NewApi' } }],
    ready, renderParameters,
    reset(doc) {
      const board = doc?.defaultView.vanePreview
      doc?.defaultView.resetBindingsPreview?.()
      doc?.defaultView.resetChannelPreview?.()
      if (board) board.resetScene(board.snapshot().scene)
    },
  })
  const slots = review.getSlots()
  const nav = document.createElement('nav')
  nav.className = 'review-directory'
  nav.setAttribute('aria-label', '原型目录')
  const pageButtons = new Map()
  for (const group of new Set(pages.map(page => page.group))) {
    const heading = document.createElement('h2')
    heading.textContent = group
    nav.append(heading)
    for (const page of pages.filter(item => item.group === group)) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = page.title
      button.onclick = () => showPage(page.id)
      nav.append(button)
      pageButtons.set(page.id, button)
    }
  }
  slots.navigation.replaceChildren(nav)
  slots.navigation.closest('details').querySelector('summary').textContent = '原型目录'
  const pureLink = slots.object.querySelector('a')
  slots.navigation.append(pureLink)
  slots.object.closest('details').hidden = true
  function showPage(id) {
    const page = pages.find(item => item.id === id)
    const active = document.getElementById(page.frame || id)
    for (const entry of pages) {
      document.getElementById(entry.frame || entry.id).hidden = entry !== page
      const button = pageButtons.get(entry.id)
      if (entry === page) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
    pureLink.href = page.url.href
    pureLink.textContent = page.kind === 'functional' ? '打开纯产品预览' : '独立打开此页'
    if (!active.hasAttribute('src')) active.src = page.url.href
    review.setPage(id, { frame: active })
    frame.contentWindow?.vanePreview?.setReviewVisible(active === frame)
    presentationGroup.hidden = active !== frame
    slots.parameters.closest('details').hidden = !['routing', 'superba', 'diagnostics'].includes(id)
    const url = new URL(location.href)
    url.searchParams.set('review', id)
    if (id === 'routing') {
      url.searchParams.delete('detail')
      url.searchParams.delete('design')
    }
    history.replaceState(null, '', url)
  }
  const canvas = review.getSlots().canvas
  const presentationGroup = document.createElement('div')
  presentationGroup.className = 'canvas-choices'
  presentationGroup.setAttribute('role', 'group')
  presentationGroup.setAttribute('aria-label', 'Vane 预览方式')
  const presentationButtons = new Map()
  for (const [standalone, label] of [[false, 'Magpie 内嵌'], [true, '独立网页']]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.setAttribute('aria-pressed', String(standalone === standaloneView))
    button.addEventListener('click', () => {
      standaloneView = standalone
      frame.contentWindow?.vanePreview?.setStandaloneView(standalone)
      for (const [mode, control] of presentationButtons) control.setAttribute('aria-pressed', String(mode === standalone))
    })
    presentationButtons.set(standalone, button)
    presentationGroup.append(button)
  }
  const presetsGroup = document.createElement('div')
  presetsGroup.className = 'canvas-choices'
  presetsGroup.setAttribute('role', 'group')
  presetsGroup.setAttribute('aria-label', '视口预设')
  const buttons = new Map()
  for (const [name, label] of [['landscape', '横屏'], ['portrait', '竖屏 9∶16']]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    const dimensions = presets[name]
    button.title = `${dimensions.width} × ${dimensions.height}`
    button.addEventListener('click', () => {
      fit = true
      environment.set({ viewportMode: 'fixed', ...dimensions, zoom: fitZoom(dimensions) })
    })
    buttons.set(name, button)
    presetsGroup.append(button)
  }
  canvas.prepend(presentationGroup, presetsGroup)
  canvas.addEventListener('change', () => { fit = false }, true)
  function updatePresets(state) {
    for (const [name, button] of buttons) {
      const { width, height } = presets[name]
      button.setAttribute('aria-pressed', String(state.viewportMode === 'fixed' && state.width === width && state.height === height))
    }
  }
  environment.subscribe(updatePresets)
  updatePresets(environment.getState())
  showPage(initial.id)
  fitCanvas()
  // Lay out the board at its final logical size before its first animation frame.
  const { width, height, zoom } = environment.getState()
  frame.style.width = `${width}px`
  frame.style.height = `${height}px`
  frame.style.transformOrigin = 'top left'
  frame.style.transform = `scale(${zoom})`
  if (!frame.hidden) {
    frame.parentElement.style.width = `${width * zoom}px`
    frame.parentElement.style.height = `${height * zoom}px`
  }
  new ResizeObserver(fitCanvas).observe(workspace)
}
