'use strict'

// Only the review document loads this adapter. The board also opens independently.
const boardUrl = new URL('board.html?v=motion-lifecycle', location.href)
const query = new URLSearchParams(location.search)
for (const key of ['design', 'scene', 'step', 'request', 'window', 'from', 'to', 'theme', 'options']) {
  if (query.has(key)) boardUrl.searchParams.set(key, query.get(key))
}
if (location.protocol === 'file:') location.replace(boardUrl.href)
else mountReview()

function mountReview() {
  const frame = document.getElementById('board')
  const componentFrame = document.getElementById('components')
  const workspace = document.getElementById('workspace')
  const host = document.getElementById('review-tools')
  const presets = { landscape: { width: 1100, height: 760 }, portrait: { width: 540, height: 960 } }
  const requested = query.get('viewport')
  const initialPreset = Object.hasOwn(presets, requested) ? requested : matchMedia('(max-width: 760px)').matches ? 'portrait' : 'landscape'
  const theme = ['light', 'system'].includes(query.get('theme')) ? query.get('theme') : 'dark'
  const baseAccent = '#96e1d1'
  const environment = PrototypeReview.createEnvironment({ viewportMode: 'fixed', ...presets[initialPreset], theme, accent: baseAccent })
  let fit = true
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
      control('repeat-sample').hidden = !model.concurrent
      control('phase-controls').hidden = !model.phase
      if (model.phase) phase.value = model.phase
      routes.hidden = !model.replies.length
      const key = route.value
      route.replaceChildren(...model.replies.map(flow => new Option(flow.name, flow.key)))
      if (model.replies.some(flow => flow.key === key)) route.value = key
      updateRate()
      const link = review?.getSlots().object.querySelector('a')
      if (link) {
        const url = new URL(boardUrl)
        for (const [key, value] of Object.entries({scene: model.scene, step: model.phase, window: model.period, from: model.from, to: model.to, request: model.request, theme: model.themeMode})) {
          if (value) url.searchParams.set(key, value)
          else url.searchParams.delete(key)
        }
        link.href = url.href
      }
    }
    scene.onchange = () => board.resetScene(scene.value)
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
  frame.src = boardUrl.href
  review = PrototypeReview.mount({
    layout: 'full', persistentSidebar: true, container: document.getElementById('review-layout'),
    workspace, viewport: document.getElementById('viewport'), frame, host, completeWindow: true,
    product: 'Vane · 请求流向', version: query.has('options') ? 'Vane 设置' : '水镜 · 离线样例', previewUrl: boardUrl.href,
    environment, platforms: ['web'], toolTheme: 'dark',
    expandedGroups: ['object', 'parameters', 'canvas'], groupOrder: ['object', 'parameters', 'canvas', 'navigation'],
    pages: [
      { id: 'routing', title: query.has('options') ? '概览与设置' : '请求流向', kind: 'functional' },
      { id: 'components', title: '组件风格', kind: 'nonfunctional' },
    ],
    onPageChange(page) { showPage(page.id) },
    sources: ['本页使用项目内的离线路由记录和输出采样。插件可读字段与原生路由页的对照见协作包。'],
    components: [{ name: '回传链路', description: '渠道在右，客户端在左。青色箭头指向收到应答的一侧。',
      render(sample) { sample.textContent = 'OpenCode　←　Magpie　←　NewAPI' } }],
    ready, renderParameters,
    reset(doc) {
      const board = doc?.defaultView.vanePreview
      if (board) board.resetScene(board.snapshot().scene)
    },
  })
  let componentLink
  function showPage(id) {
    const components = id === 'components'
    frame.hidden = components
    componentFrame.hidden = !components
    if (components && !componentFrame.hasAttribute('src')) componentFrame.src = 'components.html?v=motion-lifecycle'
    review.setPage(id, { frame: components ? componentFrame : frame })
    frame.contentWindow?.vanePreview?.setReviewVisible(!components)
    if (componentLink) componentLink.setAttribute('aria-pressed', String(components))
  }
  showPage(query.get('review') === 'components' ? 'components' : 'routing')
  const brandPreview = document.getElementById('brand-preview').content.cloneNode(true)
  brandPreview.querySelector('details').open = query.get('review') === 'icons'
  review.getSlots().object.append(brandPreview)
  mountIconTopic(review.getSlots().object)
  componentLink = document.createElement('button')
  componentLink.type = 'button'
  componentLink.className = 'icon-topic-open'
  componentLink.textContent = '组件风格专题'
  componentLink.setAttribute('aria-pressed', String(!componentFrame.hidden))
  componentLink.onclick = () => showPage(componentFrame.hidden ? 'components' : 'routing')
  review.getSlots().object.append(componentLink)
  const canvas = review.getSlots().canvas
  const presetsGroup = document.createElement('div')
  presetsGroup.className = 'viewport-presets'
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
  canvas.prepend(presetsGroup)
  canvas.addEventListener('change', () => { fit = false }, true)
  function updatePresets(state) {
    for (const [name, button] of buttons) {
      const { width, height } = presets[name]
      button.setAttribute('aria-pressed', String(state.viewportMode === 'fixed' && state.width === width && state.height === height))
    }
  }
  environment.subscribe(updatePresets)
  updatePresets(environment.getState())
  fitCanvas()
  new ResizeObserver(fitCanvas).observe(workspace)
}

function mountIconTopic(slot) {
  slot.append(document.getElementById('icon-topic').content.cloneNode(true))
  const open = slot.querySelector('.icon-topic-open'), dialog = slot.querySelector('.icon-topic')
  const group = dialog.querySelector('select'), search = dialog.querySelector('input')
  const grid = dialog.querySelector('.catalog-grid'), count = dialog.querySelector('.icon-topic-count')
  function render() {
    const entries = findNodeIcons(group.value, search.value)
    count.textContent = `${iconGroups[group.value]} · ${entries.length} 项`
    grid.dataset.group = group.value
    grid.replaceChildren(...entries.map(entry => {
      const tile = nodeIconTile(entry)
      tile.title = `${entry.name} · ${entry.id}${entry.supplierName ? ` · ${entry.supplierName}` : ''}${entry.aliases.length ? ` · ${entry.aliases.join(' / ')}` : ''}${entry.file ? '' : ' · 字标'}`
      return tile
    }))
    if (!entries.length) grid.textContent = '没有匹配图标'
    grid.scrollTop = 0
  }
  function show() { render(); dialog.showModal(); search.focus() }
  open.addEventListener('click', show)
  dialog.querySelector('header button').addEventListener('click', () => dialog.close())
  dialog.addEventListener('close', () => open.focus({ preventScroll: true }))
  group.addEventListener('change', render)
  search.addEventListener('input', render)
  if (query.get('review') === 'channels') group.value = 'configured'
}
