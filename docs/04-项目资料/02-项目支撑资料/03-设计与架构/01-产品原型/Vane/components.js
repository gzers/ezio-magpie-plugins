'use strict'

const swatches = { page: '底色', panel: '玻璃表面', panel2: '控件', text: '正文', soft: '次级文字', muted: '辅助文字',
  accent: '主题强调', krill: 'Krill', cat: 'MaoFei', pink: 'NewAPI', purple: '客户端紫', blue: '渠道蓝', teal: '回传', gold: '发送与回放', 'status-good': '成功', 'status-warn': '注意', 'status-bad': '错误' }
const sample = document.querySelector('.spec-motion')
const notes = {
  empty: '冷色低速。只有网关和环境光，等待第一条请求。', idle: '青灰低速。保留已有节点和支路，停止发出光点。',
  sending: '低饱和暖光。发出的光点到达渠道后等待首内容。', responding: '青绿回传光。按采样速度移动，多个请求可同时显示。',
  history: '低亮紫灰。保留已有路径，读数和节点缓慢漂移。', offline: '低亮冷灰。保留最后快照，光点清除。',
  replay: '暖金色强调已留存的尝试，由回放步骤驱动。', paused: '保持当前画面。用户暂停、系统减少动态或窗口不可见时停止推进。',
}
let componentTheme
function setComponentTheme(theme) {
  componentTheme = theme
  const light = theme === 'light' || theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
  const button = document.getElementById('spec-theme')
  button.textContent = light ? '深色' : '浅色'
  button.setAttribute('aria-pressed', String(light))
  document.querySelector('.spec-palette').replaceChildren(...Object.entries(swatches).map(([key, label]) => {
    const cell = document.createElement('div'), tile = document.createElement('i'), name = document.createElement('dt'), value = document.createElement('dd')
    tile.style.setProperty('--swatch', `var(--${key})`)
    name.append(tile, label)
    value.textContent = getComputedStyle(document.documentElement).getPropertyValue(`--${key}`).trim()
    cell.append(name, value)
    return cell
  }))
}
window.setComponentTheme = setComponentTheme
setComponentTheme(new URLSearchParams(location.search).get('theme') || 'system')
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (componentTheme === 'system') setComponentTheme('system')
})
document.getElementById('spec-theme').onclick = () => setComponentTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light')
const switchMode = mode => {
  sample.dataset.mode = mode
  for (const button of document.querySelectorAll('[data-mode]:is(button)')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
  document.querySelector('.spec-motion-note').textContent = notes[mode]
}
for (const button of document.querySelectorAll('button[data-mode]')) button.onclick = () => switchMode(button.dataset.mode)
const port = document.getElementById('spec-port')
port.onclick = () => {
  const active = port.getAttribute('aria-pressed') !== 'true'
  port.setAttribute('aria-pressed', String(active))
  port.textContent = active ? '移出渠道' : '加入渠道'
  sample.dataset.port = active ? 'in' : 'out'
}
switchMode('idle')
mountVaneSelects(document)

const specSections = [...document.querySelectorAll('[data-spec-group]')]
const specNav = document.getElementById('spec-nav')
const specGroups = new Map()
const specLinks = specSections.map(section => {
  const group = section.dataset.specGroup
  if (!specGroups.has(group)) {
    const block = document.createElement('div'), heading = document.createElement('p')
    heading.textContent = group
    block.append(heading)
    specGroups.set(group, block)
    specNav.append(block)
  }
  const link = document.createElement('a')
  link.href = `#${section.id}`
  link.textContent = section.dataset.specTitle || section.querySelector('h2').textContent
  specGroups.get(group).append(link)
  return link
})
function updateSpecNav() {
  const documentHeight = document.documentElement.scrollHeight
  let active = 0
  for (const [index, section] of specSections.entries()) {
    if (section.getBoundingClientRect().top <= 115) active = index
  }
  if (scrollY + innerHeight >= documentHeight - 3) active = specSections.length - 1
  for (const [index, link] of specLinks.entries()) {
    if (index === active) link.setAttribute('aria-current', 'location')
    else link.removeAttribute('aria-current')
  }
}
let navFrame = 0
window.addEventListener('scroll', () => {
  if (!navFrame) navFrame = requestAnimationFrame(() => { navFrame = 0; updateSpecNav() })
}, { passive: true })
window.addEventListener('resize', updateSpecNav)
updateSpecNav()

for (const button of document.querySelectorAll('[data-spec-feedback]')) button.addEventListener('click', () => {
  document.getElementById('spec-button-feedback').textContent = button.dataset.specFeedback
})
const specTabs = [...document.querySelectorAll('.spec-tabs [role="tab"]')]
function showSpecTab(tab) {
  for (const control of specTabs) {
    const active = control === tab
    control.setAttribute('aria-selected', String(active))
    control.tabIndex = active ? 0 : -1
    document.getElementById(control.getAttribute('aria-controls')).hidden = !active
  }
}
for (const [index, tab] of specTabs.entries()) {
  tab.addEventListener('click', () => showSpecTab(tab))
  tab.addEventListener('keydown', event => {
    const offset = event.key === 'ArrowRight' ? 1 : -1
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const next = event.key === 'Home' ? specTabs[0] : event.key === 'End' ? specTabs.at(-1)
      : specTabs[(index + offset + specTabs.length) % specTabs.length]
    showSpecTab(next)
    next.focus()
  })
}
const slider = document.getElementById('spec-padding'), field = document.getElementById('spec-padding-number')
slider.addEventListener('input', () => { field.value = slider.value })
field.addEventListener('input', () => { if (field.value && field.validity.valid) slider.value = field.value })
field.addEventListener('change', () => {
  if (Number.isFinite(field.valueAsNumber)) slider.value = field.value
  field.value = slider.value
})
const specLimit = document.getElementById('spec-limit')
specLimit.addEventListener('input', () => { document.getElementById('spec-limit-count').value = `${specLimit.value} 个` })
document.getElementById('spec-color-reset').addEventListener('click', () => { document.getElementById('spec-color').value = '#82d2c7' })
document.getElementById('spec-open-modal').addEventListener('click', () => document.getElementById('spec-modal').showModal())
const specDates = document.getElementById('spec-date-preset')
specDates.addEventListener('change', () => { document.getElementById('spec-date-fields').hidden = specDates.value !== 'custom' })
document.getElementById('spec-date-all').addEventListener('click', () => {
  specDates.value = 'all'
  specDates.dispatchEvent(new Event('change'))
})

function mountPickerExample(host, mode, entries, statuses, eligible, selection) {
  const tallies = new Map(entries.map((entry, index) => [entry.key, { requests: 380 - index * 83, tokens: 128000 - index * 11100 }]))
  const label = mode === 'single' ? '供应商' : 'Agent'
  const limit = mode === 'single' ? 1 : 2
  const picker = mountVaneNodePicker(document.getElementById(host), { role: host, label, mode, entries, statuses, eligible,
    getIcon: entry => glyphSrc(iconFile(entry)), onChange(role, selected) { picker.update({ selected, limit, tallies }) } })
  picker.update({ selected: selection, limit, tallies })
}
const providers = ['krill-1', 'gzgg-newapi', 'a6api', 'yunshu'].map(id => ({ ...channelsById.get(id), key: id, status: id === 'yunshu' ? 'disabled' : 'enabled' }))
mountPickerExample('spec-single-picker', 'single', providers, { enabled: '已启用', disabled: '已停用' }, 'enabled', ['krill-1'])
const clients = ['codex', 'claude', 'opencode', 'cursor'].map(id => ({ ...defaultNodeIcon('agent', id), id, key: id, status: id === 'cursor' ? 'unobserved' : 'observed' }))
mountPickerExample('spec-multi-picker', 'multiple', clients, { observed: '已接入', unobserved: '未接入' }, 'observed', ['codex'])
const otherNodes = document.getElementById('spec-overview-popover')
otherNodes.addEventListener('beforetoggle', event => {
  if (event.newState !== 'open') return
  const anchor = document.getElementById('spec-popover-entry').getBoundingClientRect()
  otherNodes.style.left = `${Math.min(anchor.left, innerWidth - 154)}px`
  otherNodes.style.top = `${Math.min(anchor.bottom + 5, innerHeight - 78)}px`
})

const iconSamples = document.querySelector('.spec-icon-samples')
for (const entry of [clients[0], providers[0], providers[1], { name: 'Vane', file: 'vane.svg' }]) iconSamples.append(nodeIconTile(entry))

const specMaterials = document.getElementById('spec-materials')
specMaterials.innerHTML = vaneMaterialRow('canvasMaterial', '背景材质') + vaneMaterialRow('controlMaterial', '控件材质')
specMaterials.addEventListener('change', () => {
  applyVaneMaterials(Object.fromEntries([...specMaterials.querySelectorAll(':checked')].map(input => [input.name, input.value])))
})
