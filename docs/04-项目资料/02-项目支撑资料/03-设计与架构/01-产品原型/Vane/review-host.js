'use strict'

// Only the review document loads this adapter. The board also opens independently.
const boardUrl = new URL('board.html', location.href)
const query = new URLSearchParams(location.search)
for (const key of ['design', 'scene', 'step', 'request', 'window', 'from', 'to', 'theme', 'options']) {
  if (query.has(key)) boardUrl.searchParams.set(key, query.get(key))
}
if (location.protocol === 'file:') location.replace(boardUrl.href)
else mountReview()

function mountReview() {
  const frame = document.getElementById('board')
  const workspace = document.getElementById('workspace')
  const host = document.getElementById('review-tools')
  const narrow = matchMedia('(max-width: 760px)')
  const systemDark = matchMedia('(prefers-color-scheme: dark)')
  const theme = query.get('theme') === 'light' ? 'light' : 'dark'
  const baseAccent = '#96e1d1'
  const environment = PrototypeReview.createEnvironment({ viewportMode: 'fill', theme, accent: baseAccent })
  let fitPortrait = narrow.matches
  let review

  function fitCanvas() {
    if (fitPortrait) {
      const zoom = Math.min(workspace.clientWidth / 540, workspace.clientHeight / 960, 1)
      environment.set({ viewportMode: 'fixed', width: 540, height: 960, zoom: Math.max(.1, zoom) })
    }
  }
  function ready(doc) {
    const view = doc.defaultView, board = view.vanePreview
    if (!board) throw new Error('看板加载失败，请刷新重试。')
    function apply(state) {
      const effectiveTheme = state.theme === 'system' ? (systemDark.matches ? 'dark' : 'light') : state.theme
      board.setBoardTheme(effectiveTheme)
      if (state.accent === baseAccent) doc.documentElement.style.removeProperty('--accent')
      else doc.documentElement.style.setProperty('--accent', state.accent)
    }
    const fromBoard = () => {
      const chosen = board.snapshot().theme, current = environment.getState().theme
      const resolved = current === 'system' ? (systemDark.matches ? 'dark' : 'light') : current
      if (chosen !== resolved) environment.set({ theme: chosen })
    }
    const fromSystem = () => apply(environment.getState())
    apply(environment.getState())
    const unsub = environment.subscribe(apply)
    view.addEventListener('vane-themechange', fromBoard)
    systemDark.addEventListener('change', fromSystem)
    return () => {
      unsub()
      view.removeEventListener('vane-themechange', fromBoard)
      systemDark.removeEventListener('change', fromSystem)
    }
  }
  function renderParameters(slot, context) {
    const view = context.doc.defaultView, board = view.vanePreview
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
        for (const [key, value] of Object.entries({scene: model.scene, step: model.phase, window: model.period, from: model.from, to: model.to, request: model.request, theme: model.theme})) {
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
    product: 'Vane · 请求流向', version: query.has('options') ? '显示与图标设置' : '水镜 · 离线样例', previewUrl: boardUrl.href,
    environment, platforms: ['web'], toolTheme: 'dark',
    expandedGroups: ['object', 'parameters'], groupOrder: ['object', 'parameters', 'canvas', 'navigation'],
    pages: [{ id: 'routing', title: query.has('options') ? '概览与显示设置' : '请求流向', kind: 'functional' }],
    sources: ['本页使用项目内的离线路由记录和输出采样。插件可读字段与原生路由页的对照见协作包。'],
    components: [{ name: '回传链路', description: '渠道在右，客户端在左。青色箭头指向收到应答的一侧。',
      render(sample) { sample.textContent = 'OpenCode　←　Magpie　←　NewAPI' } }],
    ready, renderParameters,
    reset(doc) {
      const board = doc?.defaultView.vanePreview
      if (board) board.resetScene(board.snapshot().scene)
    },
  })
  review.setPage('routing')
  review.getSlots().canvas.addEventListener('change', () => { fitPortrait = false }, true)
  narrow.addEventListener('change', () => {
    fitPortrait = narrow.matches
    if (fitPortrait) fitCanvas()
    else environment.set({ viewportMode: 'fill' })
  })
  fitCanvas()
  new ResizeObserver(fitCanvas).observe(workspace)
}
