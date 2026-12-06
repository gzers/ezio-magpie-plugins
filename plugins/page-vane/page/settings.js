'use strict'

;(async () => {
  const form = document.querySelector('form')
  mountVaneSelects(form)
  const { theme, window: period, motion, glyph, showStandaloneShortcut } = form.elements
  const endpoint = document.getElementById('endpoint')
  const apply = document.getElementById('apply')
  const status = document.getElementById('status')
  const defaults = { theme: 'system', window: '24', motion: true, icons: {} }
  const library = { unidentified: 'generic:unknown', prism: 'generic:cube', shared: 'generic:shared' }
  const glyphFor = new Map(Object.entries(library).map(([key, value]) => [value, key]))
  let saved, icons, original, resetRequested = false, changedIcons = new Set(), saving = false
  const message = (text, bad = false) => {
    status.textContent = text
    status.toggleAttribute('data-error', bad)
  }
  const updateGlyph = () => { glyph.value = icons[endpoint.value] || '' }
  const preferences = () => ({ theme: theme.value, window: period.value, motion: motion.checked, showStandaloneShortcut: showStandaloneShortcut.checked, icons })
  const updateApply = () => { apply.disabled = saving || (!resetRequested && !changedIcons.size && JSON.stringify(preferences()) === saved) }
  const fill = (options) => {
    original = vaneOptions.normalizeOptions(options)
    showStandaloneShortcut.checked = original.showStandaloneShortcut
    changedIcons.clear()
    theme.value = options.theme || defaults.theme
    if (!theme.value) theme.value = defaults.theme
    period.value = options.window || defaults.window
    if (!period.value) period.value = defaults.window
    motion.checked = typeof options.motion === 'boolean' ? options.motion : defaults.motion
    icons = Object.fromEntries(original.overrides.filter(row => row.source === 'library' && glyphFor.has(row.value)).map(row => [`${row.role}:${row.id}`, glyphFor.get(row.value)]))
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
      changedIcons.add(endpoint.value)
      if (glyph.value) icons[endpoint.value] = glyph.value
      else delete icons[endpoint.value]
    }
    updateApply()
  })
  document.getElementById('defaults').addEventListener('click', () => {
    resetRequested = true
    fill(defaults)
    updateApply()
    message('')
  })
  apply.addEventListener('click', async () => {
    if (apply.disabled) return
    saving = true
    const { icons: glyphs, ...values } = structuredClone(preferences())
    updateApply()
    message('正在保存…')
    try {
      const current = resetRequested ? vaneOptions.defaultOptions : vaneOptions.normalizeOptions(await magpie.options.get())
      const overrides = new Map(current.overrides.map(row => [`${row.role}:${row.id}`, row]))
      for (const key of changedIcons) {
        const delimiter = key.indexOf(':')
        const row = { role: key.slice(0, delimiter), id: key.slice(delimiter + 1) }
        const old = overrides.get(key)
        if (old?.color) row.color = old.color
        if (glyphs[key]) Object.assign(row, { source: 'library', value: library[glyphs[key]] })
        if (row.source || row.color) overrides.set(key, row)
        else overrides.delete(key)
      }
      const canonical = vaneOptions.validateOptions({ ...current, ...values, overrides: [...overrides.values()] })
      await magpie.options.set(canonical)
      const persisted = vaneOptions.normalizeOptions(await magpie.options.get())
      if (JSON.stringify(persisted) !== JSON.stringify(canonical)) throw Error('保存后回读不一致。')
      resetRequested = false
      changedIcons.clear()
      saved = JSON.stringify(preferences())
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
