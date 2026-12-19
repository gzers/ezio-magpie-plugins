'use strict'

// Local opt-in ring. Never serialize an event, settings object, trace, URL or
// timestamp. Real IDs are used only to assign temporary in-page ordinals.
const requestDiagnostics = (() => {
  const limit = 512,
    ids = new Map(),
    log = []
  let enabled = false,
    serial = 0,
    start = 0,
    previous = ''
  function capture(row, origin) {
    if (!enabled) return
    let request
    if (row) {
      if (!ids.has(row.id)) {
        ids.set(row.id, ++serial)
        if (ids.size > limit) ids.delete(ids.keys().next().value)
      }
      request = ids.get(row.id)
    }
    const pose = vaneBirdMotion.liveState(),
      gate = vaneBirdMotion.boardGate
    const entry = {
      request,
      attempt: row?.attempt,
      origin,
      phase: row?.phase,
      focus: state.inspect,
      selected: state.inspect === 'record' ? ids.get(state.selected) : undefined,
      visible: pageVisible(),
      online: connection === 'online',
      active: activityRows.size,
      action: pose?.playing?.autonomous ? 'autonomous' : pose?.key,
      visibleAction: gate?.id,
      target: gate?.pending,
      waiting: !state.motion
        ? 'paused'
        : reducedMotion
          ? 'reduced'
          : requestScope.pending
            ? 'closing'
            : gate?.pending
              ? 'exit'
              : gate?.settled === false
                ? 'handoff'
                : 'none',
    }
    const signature = JSON.stringify(entry)
    if (!row && signature === previous) return
    previous = signature
    log.push({ elapsedMs: Math.round(performance.now() - start), ...entry })
    if (log.length > limit) log.shift()
  }
  function mount(root, embedded) {
    const toggle = root.querySelector('input'),
      actions = root.querySelector('[data-log-actions]')
    const text = root.querySelector('textarea')
    toggle.checked = false
    toggle.onchange = () => {
      enabled = toggle.checked
      ids.clear()
      log.length = serial = 0
      previous = ''
      start = performance.now()
      text.value = ''
      text.hidden = true
      actions.hidden = !enabled
      capture()
    }
    root.querySelector('button').onclick = () => {
      if (!enabled) return
      const json = JSON.stringify({ format: 'vane-request-diagnostics', version: 1, entries: log }, null, 2)
      if (embedded) {
        // The Magpie frame has no download permission. Provide an explicit
        // copyable export without sending the log to the plugin service.
        text.value = json
        text.hidden = false
        text.focus()
        text.select()
        vaneFeedback.show('已选中诊断数据，可复制保存。', 'info')
        return
      }
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      link.href = url
      link.download = 'vane-diagnostics.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      vaneFeedback.show('诊断文件已生成。')
    }
  }
  window.addEventListener('vane-viewchange', () => capture())
  window.addEventListener('vane-form-idle', () => capture())
  document.addEventListener('visibilitychange', () => capture())
  return { capture, mount }
})()
