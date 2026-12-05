'use strict'

;(async () => {
  const form = document.querySelector('form')
  mountVaneSelects(form)
  const { theme, window: period, motion, glyph } = form.elements
  const endpoint = document.getElementById('endpoint')
  const apply = document.getElementById('apply')
  const status = document.getElementById('status')
  const defaults = { theme: 'system', window: '24', motion: true, icons: {} }
  let saved, icons, saving = false
  const message = (text, bad = false) => {
    status.textContent = text
    status.toggleAttribute('data-error', bad)
  }
  const updateGlyph = () => { glyph.value = icons[endpoint.value] || '' }
  const preferences = () => ({ theme: theme.value, window: period.value, motion: motion.checked, icons })
  const updateApply = () => { apply.disabled = saving || JSON.stringify(preferences()) === saved }
  const fill = (options) => {
    theme.value = options.theme || defaults.theme
    if (!theme.value) theme.value = defaults.theme
    period.value = options.window || defaults.window
    if (!period.value) period.value = defaults.window
    motion.checked = typeof options.motion === 'boolean' ? options.motion : defaults.motion
    icons = Object.fromEntries(Object.entries(options.icons || {}).filter(([, value]) => ['unidentified', 'prism', 'shared'].includes(value)))
    updateGlyph()
    syncVaneSelects(form)
  }
  try {
    await magpie.ready
    fill(await magpie.options.get())
    saved = JSON.stringify(preferences())
    form.hidden = false
    message('')
  } catch {
    message('无法读取设置。请重新打开 Vane 设置。', true)
    return
  }

  endpoint.addEventListener('change', updateGlyph)
  form.addEventListener('change', event => {
    if (event.target.name === 'glyph') {
      if (glyph.value) icons[endpoint.value] = glyph.value
      else delete icons[endpoint.value]
    }
    updateApply()
  })
  document.getElementById('defaults').addEventListener('click', () => {
    fill(defaults)
    updateApply()
    message('')
  })
  apply.addEventListener('click', async () => {
    if (apply.disabled) return
    saving = true
    const values = structuredClone(preferences())
    updateApply()
    message('正在保存…')
    try {
      const current = await magpie.options.get()
      await magpie.options.set({ ...current, ...values })
      saved = JSON.stringify(values)
      message('已应用。正在查看的看板会在重新连接后读取新设置。')
    } catch {
      message('保存失败，当前设置草稿已保留。', true)
    } finally {
      saving = false
      updateApply()
    }
  })
  try {
    const providers = await magpie.read('providers:list')
    const group = document.getElementById('providers')
    for (const { id, name } of providers) {
      if (id) group.append(new Option(name || id, `provider:${id.trim().toLowerCase()}`))
    }
    group.hidden = !group.children.length
  } catch {
    document.getElementById('provider-status').hidden = false
  }
})()
