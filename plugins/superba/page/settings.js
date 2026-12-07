'use strict';

if (parent !== window) {
  const main = document.querySelector('main');
  const resize = new ResizeObserver(() => {
    if (!main.offsetWidth) return;
    // Magpie uses the content height for settings panels and ignores this for full pages.
    const height = Math.ceil(main.getBoundingClientRect().bottom + window.scrollY);
    parent.postMessage({ magpie: 1, method: 'size', params: { height } }, '*');
  });
  resize.observe(main);
  resize.observe(document.querySelector('.appbar'));
}

async function startSuperbaSettings() {
  // The host bridge returns only supplier names and IDs. Credentials stay in the host process.
  const el = id => document.getElementById(id)
  const keys = ['enabled', 'endpoint', 'address']
  let saved = [], draft = [], selected = null, nextId = 1
  const apiKey = document.querySelector('meta[name="superba-control"]').content
  async function api(path, data) {
    const response = await fetch(`api/${path}`, { method: data ? 'POST' : 'GET', headers: {
      'X-Superba-Control': apiKey, ...(data && { 'Content-Type': 'application/json' }),
    }, body: data && JSON.stringify(data), cache: 'no-store', signal: AbortSignal.timeout(5000) })
    const result = await response.json()
    if (!response.ok) throw Object.assign(Error(result.error), { status: result.status })
    return result
  }
  const [initial, providerRows] = await Promise.all([api('status'), api('providers')])
  let gateway = initial
  let profileRevision = initial.revision
  const channelsById = new Map(providerRows.map(({ id, name }) => [id, { id, name }]));
  for (const group of initial.options.profiles || []) {
    for (const id of group.providers) {
      if (!channelsById.has(id)) channelsById.set(id, { id, name: id, missing: true });
    }
  }
  const nodes = [...channelsById.values()].map(channel => ({ ...channel, key: channel.id, aliases: [], status: 'available' }));
  let saving = false;
  const picker = mountVaneNodePicker(el('provider'), {
    role: 'profile-provider', label: '供应商', mode: 'multiple', selectedLabel: '已选择', entries: nodes,
    sortOptions: { name: '名称升序' },
    eligible: 'available', statuses: { available: '可选择', used: '其他配置已使用', missing: '供应商已移除' },
    getIcon: node => glyphSrc(iconFile(defaultNodeIcon('provider', node.id, node.name))),
    onChange(role, providers) {
      const entry = current()
      if (!entry) return
      entry.providers = providers
      render()
    },
  })
  const pickerTrigger = el('provider').querySelector('.vane-node-picker-trigger')
  mountVaneSelects(el('profiles'))
  function focusEditor() {
    pickerTrigger.focus({ preventScroll: true })
    const editor = el('editor').getBoundingClientRect()
    if (editor.top < 0 || editor.bottom > window.innerHeight - 12) {
      window.scrollBy(0, editor.top - 12)
    }
  }
  function storedProfiles(profiles = []) {
    return profiles.map(({ providers, enabled, endpoint, address }) => ({ providers, enabled, endpoint, address: address || '' }));
  }
  function newProfile() {
    return { id: nextId++, providers: [], enabled: false, endpoint: 'inherit', address: '' }
  }
  function current() { return draft.find(entry => entry.id === selected) }
  function nameOf(entry) {
    const names = entry.providers.map(id => channelsById.get(id).name)
    if (names.length > 2) return `${names.slice(0, 2).join('、')} 等 ${names.length} 个供应商`
    return names.join('、') || '新配置'
  }
  function addressValid(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && ['api-slb.kbsfdxc.net', 'api.kbsfdxc.net', 'api.kbsfdxc.com'].includes(url.hostname) &&
        !url.port && !url.username && !url.password && !url.search && !url.hash && url.pathname.replace(/\/$/, '') === '/backend-api/codex';
    } catch { return false; }
  }
  function issue(entry) {
    if (!entry.providers.length) return '请至少选择一个供应商'
    if (entry.endpoint === 'custom' && !addressValid(entry.address)) return '请输入受支持的 Krill HTTPS 后端基址，以 /backend-api/codex 结尾'
    if (entry.enabled && entry.providers.some(id => channelsById.get(id).missing)) return '请移除已删除的供应商或停用这组配置';
    return ''
  }
  const cards = new Map()
  const editor = el('editor')
  function createProfileCard(id) {
    const card = document.createElement('article')
    card.className = 'profile-card'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'profile-summary'
    button.setAttribute('aria-controls', 'editor')
    const heading = document.createElement('span')
    heading.className = 'profile-summary-heading'
    const name = document.createElement('strong')
    const state = document.createElement('span')
    state.className = 'profile-state'
    const backend = document.createElement('small')
    heading.append(name, state)
    button.append(heading, backend)
    button.onclick = () => {
      selected = selected === id ? null : id
      render()
      if (selected !== null) focusEditor()
      else button.focus({ preventScroll: true })
    }
    card.append(button)
    el('entries').append(card)
    return { card, button, name, state, backend }
  }
  function renderList() {
    const ids = new Set(draft.map(entry => entry.id))
    for (const [id, { card }] of cards) {
      if (ids.has(id)) continue
      if (card.contains(editor)) el('profiles').append(editor)
      card.remove()
      cards.delete(id)
    }
    for (const entry of draft) {
      if (!cards.has(entry.id)) cards.set(entry.id, createProfileCard(entry.id))
      const { card, button, name, state, backend } = cards.get(entry.id)
      const expanded = entry.id === selected
      button.setAttribute('aria-expanded', String(expanded))
      card.toggleAttribute('data-expanded', expanded)
      name.textContent = nameOf(entry)
      state.textContent = entry.providers.length ? (entry.enabled ? (!gateway.running ? '已启用 · 网关未运行' : '已启用') : '已停用') : '待选择'
      state.toggleAttribute('data-enabled', entry.enabled)
      backend.textContent = entry.endpoint === 'custom' ? (entry.address || '待填写自定义地址') : '源供应商地址'
      if (expanded && editor.parentElement !== card) card.append(editor)
    }
    el('empty').hidden = draft.length > 0
  }
  function renderDetails(entry) {
    el('address-info').textContent = entry.endpoint === 'custom' ? '此 HTTPS 原生后端地址适用于本配置中的所有供应商。需要不同地址时，请分别配置。' : '各供应商使用自身的地址。源地址为 /codex/v1 时，请填写该账号的 /backend-api/codex 基址。'
    el('custom-field').hidden = entry.endpoint !== 'custom'
    el('client-info').hidden = !entry.enabled

  }
  function renderStatus(message) {
    const dirty = JSON.stringify(saved) !== JSON.stringify(draft)
    const invalid = draft.find(entry => issue(entry))
    el('apply').disabled = saving || busy || !dirty || Boolean(invalid)
    el('discard').disabled = saving || !dirty
    el('status').textContent = invalid ? `${nameOf(invalid)} · ${issue(invalid)}` : message || (dirty ? '有未应用的更改' : `已保存 · ${saved.length} 条配置`)
  }
  function render(message) {
    renderList()
    const entry = current()
    el('editor').hidden = !entry
    el('add').disabled = draft.some(profile => !profile.providers.length) || draft.flatMap(profile => profile.providers).length >= nodes.length
    if (entry) {
      el('editor-title').textContent = nameOf(entry)
      const used = new Set(draft.filter(other => other.id !== entry.id).flatMap(other => other.providers))
      for (const node of nodes) node.status = node.missing ? 'missing' : used.has(node.id) ? 'used' : 'available'
      picker.update({ selected: entry.providers, limit: Infinity, tallies: new Map() })
      for (const key of keys) {
        const input = el(key)
        if (input.type === 'checkbox') input.checked = entry[key]
        else input.value = entry[key]
        input.disabled = !entry.providers.length || (key === 'address' && entry.endpoint !== 'custom')
      }
      syncVaneSelects(el('profiles'))
      renderDetails(entry)
    }
    renderStatus(message)
  }
  el('add').onclick = () => {
    const entry = newProfile()
    draft.push(entry)
    selected = entry.id
    render()
    focusEditor()
  }
  el('remove').onclick = () => {
    const index = draft.findIndex(entry => entry.id === selected)
    draft.splice(index, 1)
    selected = (draft[index] || draft.at(-1))?.id
    render()
    if (selected) focusEditor()
    else el('add').focus()
  }
  for (const key of keys) {
    const input = el(key)
    input.addEventListener(key === 'address' ? 'input' : 'change', () => {
      const entry = current()
      entry[key] = input.type === 'checkbox' ? input.checked : input.value
      if (key === 'address') {
        cards.get(entry.id).backend.textContent = entry.address || '待填写自定义地址'
        renderStatus()
      }
      else render()
    })
  }
  el('profiles').onsubmit = event => event.preventDefault();
  el('apply').onclick = async () => {
    if (busy || saving || el('provider').querySelector('dialog').open || draft.some(entry => issue(entry))) return;
    saving = true;
    refreshGeneration++;
    const snapshot = structuredClone(draft);
    const profiles = storedProfiles(snapshot);
    renderStatus('正在应用…');
    paintGateway();
    let message;
    try {
      gateway = await api('command', { action: 'save', revision: profileRevision, options: { profiles } })
      profileRevision = gateway.revision
      saved = snapshot
      paintGateway()
      message = '已应用。通过本地网关的新会话使用这组规则。'
    } catch (error) {
      message = error.message === 'configuration_changed' ? '配置已在其他窗口更改。请重新打开设置。' : '应用失败，请核对供应商和后端地址。'
    }
    finally { saving = false; paintGateway(); render(message); }
  }
  el('discard').onclick = () => {
    draft = structuredClone(saved)
    if (!current()) selected = draft[0]?.id
    render('已撤销更改')
  }
  saved = (initial.options.profiles || []).map(profile => ({ ...newProfile(), ...profile }));
  draft = structuredClone(saved);
  selected = draft[0]?.id;
  el('load-status').hidden = true;
  el('profiles').hidden = false;
  const tablist = document.querySelector('.settings-tabs')
  const tabs = [...tablist.querySelectorAll('[role="tab"]')]
  function showSettingsTab(tab) {
    if (tab.getAttribute('aria-selected') === 'true') return
    for (const item of tabs) {
      const active = item === tab
      item.setAttribute('aria-selected', String(active))
      item.tabIndex = active ? 0 : -1
      el(item.getAttribute('aria-controls')).hidden = !active
    }
    window.scrollTo(0, 0)
    window.dispatchEvent(new CustomEvent('superba-settings-tab', { detail: tab.id }))
  }
  for (const tab of tabs) tab.onclick = () => showSettingsTab(tab)
  tablist.onkeydown = event => {
    const index = tabs.indexOf(event.target)
    if (index < 0) return
    const destinations = { Home: 0, End: tabs.length - 1, ArrowLeft: (index + tabs.length - 1) % tabs.length, ArrowRight: (index + 1) % tabs.length }
    if (!Object.hasOwn(destinations, event.key)) return
    event.preventDefault()
    const tab = tabs[destinations[event.key]]
    showSettingsTab(tab)
    tab.focus()
  }
  const port = el('gateway-port'), total = el('gateway-enabled'), auto = el('gateway-autostart')
  const portFeedback = el('gateway-port-feedback'), address = el('gateway-url')
  let busy = false, savedPort = initial.options.port, refreshGeneration = 0
  let readFailed = false, commandFeedback = ''
  const reasons = { port_in_use: '端口已占用', invalid_port: '请输入 1024–65535 之间的整数，且避开 Magpie 和页面服务端口', configuration_changed: '配置已变化，请重新打开设置', listen_failed: '网关启动失败' }
  function paintGateway() {
    if (String(savedPort) === port.value || !port.dataset.edited) port.value = gateway.options.port
    savedPort = gateway.options.port
    total.checked = gateway.running
    auto.checked = gateway.options.autoStart
    address.value = gateway.address
    const state = el('gateway-state')
    state.textContent = gateway.running ? '运行中' : gateway.error ? reasons[gateway.error] || '操作失败' : '已关闭'
    state.dataset.tone = gateway.running ? 'good' : gateway.error ? 'warn' : ''
    el('connection-state').textContent = !gateway.running ? '不可接入' : gateway.receivedAt ? '已收到 Codex 请求' : '等待 Codex 请求'
    el('connection-state').dataset.tone = gateway.running ? gateway.receivedAt ? 'good' : 'warn' : ''
    el('connection-detail').textContent = gateway.receivedAt && gateway.running ? `最近请求 ${new Date(gateway.receivedAt).toLocaleTimeString()}` : ''
    total.disabled = auto.disabled = port.disabled = el('check-gateway').disabled = busy || saving
    el('apply-gateway-port').disabled = busy || saving || port.value === String(savedPort)
    el('gateway-feedback').textContent = readFailed ? '无法读取运行状态，正在等待插件服务。' : commandFeedback
  }
  async function command(action, options) {
    if (busy || saving) return
    busy = true
    const revision = gateway.revision
    refreshGeneration++
    commandFeedback = ''
    portFeedback.textContent = ''
    el('apply').disabled = true
    paintGateway()
    if (action === 'start') el('gateway-state').textContent = '启动中'
    try {
      gateway = await api('command', { action, revision, options })
      if (profileRevision === revision) profileRevision = gateway.revision
      if (options?.port) { delete port.dataset.edited; portFeedback.textContent = `已保存端口 ${options.port}。` }
    } catch (error) {
      if (error.status) gateway = error.status
      const feedback = reasons[error.message] || '操作未完成，请检查状态后重试。'
      if (options?.port) portFeedback.textContent = feedback
      else commandFeedback = feedback
    } finally {
      busy = false
      paintGateway()
      renderList()
      renderStatus()
    }
  }
  total.onchange = () => command(total.checked ? 'start' : 'stop')
  auto.onchange = () => command('save', { autoStart: auto.checked })
  port.oninput = () => {
    port.dataset.edited = 'true'
    el('apply-gateway-port').disabled = busy || port.value === String(savedPort)
    portFeedback.textContent = ''
  }
  function applyPort() {
    if (el('apply-gateway-port').disabled) return
    if (!/^\d+$/.test(port.value) || Number(port.value) < 1024 || Number(port.value) > 65535) {
      portFeedback.textContent = reasons.invalid_port
      return
    }
    command('save', { port: Number(port.value) })
  }
  el('apply-gateway-port').onclick = applyPort
  port.onkeydown = event => {
    if (event.key === 'Enter') applyPort()
  }
  el('copy-gateway-url').onclick = async () => {
    const feedback = el('gateway-url-feedback')
    try { await navigator.clipboard.writeText(address.value); feedback.textContent = '已复制 Codex 接入地址。' }
    catch { address.focus(); address.select(); feedback.textContent = '已选中地址，可手动复制。' }
    feedback.hidden = false
  }
  let refreshing = false
  async function refresh() {
    if (busy || saving || refreshing || document.hidden) return
    refreshing = true
    const generation = refreshGeneration
    try {
      const [status, logs] = await Promise.all([api('status'), api('logs')])
      if (generation !== refreshGeneration || saving || busy) return
      const changed = gateway.running !== status.running
      gateway = status
      readFailed = false
      paintGateway()
      if (changed) renderList()
      window.updateRequestLog(logs)
    } catch {
      if (generation !== refreshGeneration) return
      readFailed = true
      paintGateway()
    }
    finally { refreshing = false }
  }
  el('check-gateway').onclick = async () => {
    const generation = refreshGeneration
    const messages = { stopped: '检查完成，网关未启动。', healthy: '本地网关健康检查通过。', unavailable: '本地网关无响应。', changed: '网关状态已变化，请重新检查。' }
    try {
      const { health } = await api('health')
      if (generation !== refreshGeneration) return
      commandFeedback = messages[health]
    } catch { commandFeedback = '无法完成本地网关检查。' }
    await refresh()
    paintGateway()
  }
  paintGateway()
  render()
  refresh()
  setInterval(refresh, 1000)
}

startSuperbaSettings().catch(() => {
  document.querySelector('#load-status').textContent = '无法读取 Superba 配置。请从插件管理重新打开此页。';
});
