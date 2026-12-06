'use strict'

// All edits live in this preview frame. Provider identities come from the shared Magpie fixture.
const el = id => document.getElementById(id)
const keys = ['enabled', 'endpoint', 'address']
let saved = [], draft = [], selected = null, nextId = 1
const nodes = configuredChannels.map(channel => ({ ...channel, key: channel.id, status: 'available' }))
const picker = mountVaneNodePicker(el('provider'), {
  role: 'profile-provider', label: '供应商', mode: 'multiple', selectedLabel: '已选择', entries: nodes,
  eligible: 'available', statuses: { available: '可选择', used: '其他配置已使用' },
  getIcon: node => new URL(glyphSrc(iconFile(node)), new URL('../', location.href)).href,
  onChange(role, providers) {
    const entry = current()
    if (!entry) return
    entry.providers = providers
    render()
  },
})
const pickerTrigger = el('provider').querySelector('.vane-node-picker-trigger')
mountVaneSelects(el('profiles'))
function newProfile() {
  return { id: nextId++, providers: [], enabled: false, endpoint: 'inherit', address: '' }
}
function current() { return draft.find(entry => entry.id === selected) }
function nameOf(entry) {
  const names = entry.providers.map(id => channelsById.get(id).name)
  if (names.length > 2) return `${names.slice(0, 2).join('、')} 等 ${names.length} 个供应商`
  return names.join('、') || '新配置'
}
function krillNames(entry) {
  return entry.providers.map(id => channelsById.get(id)).filter(node => node.supplier === 'krill').map(node => node.name)
}
function addressValid(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname.replace(/\/$/, '') === '/backend-api/codex'
  } catch { return false }
}
function issue(entry) {
  if (!entry.providers.length) return '请至少选择一个供应商'
  if (entry.endpoint === 'custom' && !addressValid(entry.address)) return '请输入完整的 HTTPS 原生后端基址，以 /backend-api/codex 结尾'
  if (entry.enabled && entry.endpoint === 'inherit' && krillNames(entry).length) return `${krillNames(entry).join('、')} 的样例地址是 /codex/v1，启用历史笔记前请填写自定义原生后端地址`
  return ''
}
function renderList() {
  el('entries').replaceChildren(...draft.map(entry => {
    const button = document.createElement('button'), state = document.createElement('span')
    button.type = 'button'
    button.setAttribute('aria-current', String(entry.id === selected))
    button.textContent = nameOf(entry)
    state.textContent = entry.providers.length ? (entry.enabled ? '启用' : '停用') : '待选择'
    button.append(state)
    button.onclick = () => { selected = entry.id; render(); pickerTrigger.focus() }
    return button
  }))
  el('empty').hidden = draft.length > 0
}
function renderDetails(entry) {
  const krill = krillNames(entry)
  const inherited = krill.length ? `${krill.join('、')} 的样例地址以 /codex/v1 结尾。原生历史与笔记需要对应账号的 /backend-api/codex 基址。` : '沿用时，各供应商使用各自的地址。原生历史与笔记需要对应账号的 /backend-api/codex 基址。'
  el('address-info').textContent = entry.endpoint === 'custom' ? '此 HTTPS 原生后端地址适用于本配置中的所有供应商。需要不同地址时，请分别配置。' : inherited
  el('custom-field').hidden = entry.endpoint !== 'custom'
  el('client-info').hidden = !entry.enabled

}
function renderStatus(message) {
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft)
  const invalid = draft.find(entry => issue(entry))
  el('apply').disabled = !dirty || Boolean(invalid)
  el('discard').disabled = !dirty
  el('status').textContent = invalid ? `${nameOf(invalid)} · ${issue(invalid)}` : message || (dirty ? '有未应用的更改' : `当前预览 · ${saved.length} 条配置`)
}
function render(message) {
  renderList()
  const entry = current()
  el('editor').hidden = !entry
  el('add').disabled = draft.some(profile => !profile.providers.length) || draft.flatMap(profile => profile.providers).length >= configuredChannels.length
  if (entry) {
    el('editor-title').textContent = nameOf(entry)
    const used = new Set(draft.filter(other => other.id !== entry.id).flatMap(other => other.providers))
    for (const node of nodes) node.status = used.has(node.id) ? 'used' : 'available'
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
  pickerTrigger.focus()
}
el('remove').onclick = () => {
  const index = draft.findIndex(entry => entry.id === selected)
  draft.splice(index, 1)
  selected = (draft[index] || draft.at(-1))?.id
  render()
  const nextFocus = selected ? pickerTrigger : el('add')
  nextFocus.focus()
}
for (const key of keys) {
  const input = el(key)
  input.addEventListener(key === 'address' ? 'input' : 'change', () => {
    const entry = current()
    entry[key] = input.type === 'checkbox' ? input.checked : input.value
    if (key === 'address') renderStatus()
    else render()
  })
}
el('profiles').onsubmit = event => {
  event.preventDefault()
  if (el('provider').querySelector('dialog').open || draft.some(entry => issue(entry))) return
  saved = structuredClone(draft)
  render(`已应用到预览 · ${saved.length} 条配置，${saved.filter(entry => entry.enabled).length} 条启用`)
}
el('discard').onclick = () => {
  draft = structuredClone(saved)
  if (!current()) selected = draft[0]?.id
  render('已撤销更改')
}
window.resetBindingsPreview = () => {
  saved = []; draft = []; selected = null
  render()
}
render()
