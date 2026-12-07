'use strict'

function mountVaneWebDAV(panel, { request, refresh, writable }) {
  const find = selector => panel.querySelector(selector)
  const action = name => find(`[data-sync-action="${name}"]`)
  const form = find('form')
  const { davUrl: server, davAccount: account, davPassword: password, davPhrase: phrase } = form.elements
  const interval = find('[name="davInterval"]'), mode = find('[name="davMode"]')
  const connection = find('.vane-sync-connection')
  const test = form.querySelector('[type="submit"]')
  const review = find('[data-sync-review]'), title = review.querySelector('h4')
  const radios = find('[data-sync-directions]')
  const choices = [...radios.querySelectorAll('input')]
  const confirm = action('confirm')
  const times = new Intl.DateTimeFormat(undefined, {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
  const results = { push:'已上传本机配置', pull:'已恢复远端配置', equal:'已一致', undo:'已还原本机配置' }
  const periods = { '1':'近 1 小时', '6':'近 6 小时', '24':'近 24 小时', '7d':'近 7 天', '30d':'近 30 天', today:'今天', yesterday:'昨天', all:'全部' }
  const presets = {default:'回澜','builtin-reflection':'流岚','builtin-wave':'霞纹','builtin-halo':'月晕','builtin-stars':'星空'}
  let last, polling, pending = null, busy = false, dirty = false, session = 0

  function feedback(text, error = false) {
    const message = find('[data-sync-message]')
    message.textContent = text
    message.dataset.error = String(error)
  }
  const selected = () => choices.find(choice => choice.checked)?.value
  function syncConfirm() {
    const direction = selected()
    confirm.disabled = busy || !!last?.running || !direction
    confirm.textContent = direction === 'pull' ? '确认恢复' : direction === 'push' ? '确认上传' : '确认同步'
    const explanation = find('[data-sync-explanation]')
    const risk = last?.pending?.manual && direction === 'push' ? ' 两台设备同时上传时可能互相覆盖。请固定由一台设备上传。' : ''
    explanation.textContent = `${explanation.dataset.summary || ''}${risk}`
  }
  function describe(value, changed) {
    if (!value) return '暂无配置快照'
    const details = Object.entries(value.displays).map(([scope, item]) => {
      const {profileId,revision} = item.active
      return `${scope === 'embedded' ? '内嵌' : '副屏'} · ${periods[item.window] || item.window} · 每侧 ${item.limit} 个 · ${presets[profileId] || `自定义 v${revision}`}`
    })
    return `${changed ? '有修改 · ' : ''}${value.icons} 张图标 · ${value.bindings} 条绑定 · ${value.revisions} 个外观修订\n${details.join('\n')}`
  }
  function draw(status) {
    last = status
    const { enabled, running, configured, last: recent, next, pending: plan } = status
    const badge = find('[data-sync-connection]')
    badge.textContent = running ? '同步中…' : enabled ? '已连接' : configured ? '已停用' : '未连接'
    badge.dataset.connected = String(enabled)
    const disabled = busy || running || !writable
    test.disabled = disabled
    for (const field of [server, account, password, phrase]) field.disabled = disabled
    test.textContent = configured && !enabled ? '重新连接' : '测试连接'
    if (enabled && !dirty) {
      interval.value = status.canSchedule === false ? '0' : String(status.minutes)
      mode.value = status.mode
    }
    const manual = enabled && !dirty && status.canSchedule === false
    mode.disabled = disabled || !!plan
    interval.disabled = disabled || !!plan || manual
    find('[data-sync-interval-note]').textContent = manual
      ? `${status.capabilityNote}双向仅手动，跟随服务器可定时接收。` : 'Vane 服务运行时按所选间隔检查'
    syncVaneSelects(panel)
    find('[data-sync-mode-note]').textContent = mode.value === 'follow' ? '只接收远端配置。覆盖前保留本机副本。' : '本机与远端互相更新，双端都有修改时先确认。'
    for (const name of ['now','preview','restore']) action(name).disabled = disabled || !enabled || dirty
    action('pause').hidden = !enabled
    action('pause').disabled = disabled
    action('undo').hidden = !status.undo || !!plan
    action('undo').disabled = disabled
    action('restore').hidden = !!plan
    action('cancel').disabled = disabled
    action('now').textContent = running ? '同步中…' : '立即同步'
    find('[data-sync-primary]').hidden = !!plan
    review.hidden = !plan
    find('[data-sync-recent]').textContent = recent ? `${times.format(recent.at)} · ${results[recent.result]}` : '尚未同步'
    find('[data-sync-next]').textContent = plan ? '等待确认' : next ? times.format(next) : enabled && (manual || !status.minutes) ? '仅手动' : '—'
    if (!plan) { pending = null; return }
    if (pending !== plan.token) {
      pending = plan.token
      const choose = plan.directions.length > 1, pull = plan.directions[0] === 'pull'
      title.textContent = plan.conflict ? '两端都有修改' : choose ? (plan.first ? '选择首次同步方向' : '选择同步方向') : pull ? '恢复远端配置' : '上传本机配置'
      find('[data-sync-explanation]').dataset.summary = choose ? '选择要保留的一端，执行前会保留即将被替换的快照。' : pull ? '将使用远端快照恢复本机，执行前会保留当前配置。' : plan.remote ? '将上传本机快照，执行前会保留远端旧快照。' : '远端目录为空，可以创建第一份快照。'
      find('[data-sync-local]').textContent = describe(plan.local, plan.localChanged)
      find('[data-sync-remote]').textContent = describe(plan.remote, plan.remoteChanged)
      find('[data-sync-changes]').textContent = `影响范围 · ${plan.changes.join('、')}`
      radios.hidden = !choose
      for (const choice of choices) choice.checked = !choose && choice.value === plan.directions[0]
    }
    syncConfirm()
  }
  function loadFields(status) {
    dirty = false
    interval.value = String(status.minutes)
    mode.value = status.mode
    server.value = status.url
    account.value = status.account
    password.value = phrase.value = ''
    password.placeholder = status.passwordSaved ? '已保存 · 输入新值可替换' : 'WebDAV 应用密码'
    phrase.placeholder = status.phraseSaved ? '已保存 · 输入新值可替换' : '用于加密同步快照'
    connection.open = !status.enabled
  }
  async function poll(opening = false) {
    if (busy || panel.getClientRects().length === 0) return
    const token = session
    try {
      const status = await request()
      if (token !== session || busy) return
      if (opening && !dirty) loadFields(status)
      draw(status)
      const update = status.running ? '' : await refresh(status.generation)
      if (token !== session || busy) return
      if (status.error) feedback(status.error, true)
      else if (update) feedback(update)
    } catch (error) { if (opening && token === session) feedback(error.message, true) }
  }
  async function send(command, payload) {
    if (busy || !writable) return
    busy = true
    if (last) draw(last)
    feedback(['now','confirm','restore'].includes(command) ? '正在检查同步快照…' : command === 'connect' ? '正在检查 WebDAV 目录…' : '')
    try {
      const result = await request(command, payload)
      if (command === 'connect' || command === 'pause') loadFields(result.status)
      const update = (result.direction === 'pull' || command === 'undo') ? await refresh(result.status.generation) : ''
      busy = false
      draw(result.status)
      if (result.preview) { review.scrollIntoView({block:'nearest'}); title.focus({preventScroll:true}) }
      if (update) feedback(update)
      else if (result.unchanged) feedback('本机与远端一致。')
      else if (command === 'connect') feedback('连接成功。')
      else if (command === 'pause') feedback('同步已停用。服务器上的快照仍保留。')
      else if (command === 'undo') feedback('已还原本机配置，同步已停用。')
      else if (result.direction) feedback('同步完成。')
      else feedback('')
      if (command === 'cancel') action('preview').focus()
    } catch (error) {
      busy = false
      feedback(error.message, true)
      await poll()
      if (last) draw(last)
    } finally { busy = false }
  }
  form.addEventListener('input', () => { dirty = true; if (last) draw(last) })
  form.addEventListener('submit', event => {
    event.preventDefault()
    void send('connect', { url: server.value, account: account.value, password: password.value, phrase: phrase.value, minutes: Number(interval.value), mode: mode.value })
  })
  for (const field of [interval,mode]) field.addEventListener('change', () => {
    if (last?.enabled && !dirty) void send('policy',{minutes:Number(interval.value),mode:mode.value})
    else if (last) draw(last)
  })
  radios.addEventListener('change', syncConfirm)
  panel.addEventListener('click', event => {
    const command = event.target.closest('[data-sync-action]')?.dataset.syncAction
    if (!command) return
    void send(command, command === 'confirm' ? { token: pending, direction: selected() } : {})
  })
  draw({minutes:0,mode:'both'})
  return {
    async open() {
      clearInterval(polling)
      const token = ++session
      // Activate after the tab becomes visible.
      await Promise.resolve()
      if (token !== session) return
      await poll(true)
      if (token === session) polling = setInterval(poll, 3000)
    },
    stop() { session++; clearInterval(polling); dirty = false; password.value = phrase.value = '' },
  }
}
