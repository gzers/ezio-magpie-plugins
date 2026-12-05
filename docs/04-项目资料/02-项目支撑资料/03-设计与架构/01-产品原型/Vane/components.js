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
function setComponentTheme(theme) {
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
setComponentTheme(new URLSearchParams(location.search).get('theme') || 'dark')
document.getElementById('spec-theme').onclick = () => setComponentTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light')
const switchMode = mode => {
  sample.dataset.mode = mode
  for (const button of document.querySelectorAll('[data-mode]:is(button)')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
  document.querySelector('.spec-motion-note').textContent = notes[mode]
}
for (const button of document.querySelectorAll('button[data-mode]')) button.onclick = () => switchMode(button.dataset.mode)
for (const button of document.querySelectorAll('.spec-segments button')) button.onclick = () => {
  for (const option of button.parentNode.children) option.setAttribute('aria-pressed', String(option === button))
}
const port = document.getElementById('spec-port')
port.onclick = () => {
  const active = port.getAttribute('aria-pressed') !== 'true'
  port.setAttribute('aria-pressed', String(active))
  port.textContent = active ? '移出渠道' : '加入渠道'
  sample.dataset.port = active ? 'in' : 'out'
}
switchMode('idle')
mountVaneSelects(document)
