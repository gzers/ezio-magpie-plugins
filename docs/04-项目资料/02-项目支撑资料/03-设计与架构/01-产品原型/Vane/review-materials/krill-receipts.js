'use strict'

// These receipts refer to separate experiments documented in EVD-EMP-20261205-02.
const routes = { domestic: '国内极速', overseas: '海外', cdn: '三网 CDN' }
const methods = { native: 'Krill 原生压缩', summary: 'Magpie 摘要', configured: '渠道原配置', untested: '无压缩样本' }
const groups = [['推理', '↗'], ['压缩与续聊', '⇄'], ['历史与笔记', '≡']]
const states = { pass: '通过', fail: '失败', skip: '未执行', unknown: '无独立记录', pending: '待回放' }
const channel = document.querySelector('#channel')
const route = document.querySelector('#route')
const method = document.querySelector('#method')
const results = document.querySelector('#results')
const model = document.querySelector('#model')
const notice = document.querySelector('#notice')
const template = document.querySelector('#check')
function options(control, values, labels) {
  const previous = control.value
  control.replaceChildren(...values.map(key => new Option(labels[key] || key, key)))
  if (values.includes(previous)) control.value = previous
  control.disabled = values.length === 1
}
function record(state, summary, steps = {}) { return { state, summary, steps } }
function receipts() {
  if (channel.value === 'Krill-2') return [
    record('fail', '国内极速拒绝了此渠道的凭据。', { '身份认证': 'whoami · HTTP 401', '模型目录': 'HTTP 401', '推理请求': 'HTTP 401' }),
    record('skip', '该渠道没有压缩和恢复请求。'),
    record('skip', '会话在认证阶段失败，没有发出原生工具调用。', { '历史查询': '未执行', '笔记写入': '未执行', '笔记读回': '未执行' })
  ]
  const domestic = route.value === 'domestic'
  const inference = domestic ? record('pass', 'PAT 身份、模型目录与 Astra 推理均返回 200。', { '身份认证': 'whoami · HTTP 200', '模型目录': 'HTTP 200 · supports_experimental_context 为 false', '推理请求': 'Codex → 国内极速 · Responses HTTP 200' }) : record('unknown', 'Codex 已生成工具调用，未单独记录推理 HTTP 状态。', { '身份与目录': '独立 HTTP 客户端探测均为 403', '客户端': '原版 Codex 使用 Krill-1 PAT 直连' })
  let compact
  if (domestic) {
    const native = method.value === 'native'
    compact = record('pass', native ? '原生压缩项续聊，准确读回随机标记。' : 'Magpie 摘要续聊，准确读回随机标记。', {
      '隔离配置': 'Magpie 0.1.5631 · 单 Key、单模型', '压缩请求': 'Codex /responses + compaction_trigger · HTTP 200',
      '压缩产物': native ? 'nativeCompaction 已开启，收到上游 compaction 项' : '默认压缩设置，收到 magpie1: 摘要', '续聊输入': '仅发送压缩项及问题', '续聊回执': 'HTTP 200 · 返回内容与原随机标记完全一致' })
  } else if (route.value === 'overseas') compact = record('fail', '日常 Magpie 渠道的压缩请求返回 403。', { '压缩请求': 'compaction_trigger 及 /v1/responses/compact 均返回 HTTP 403', '续聊': '未执行，未取得压缩项' })
  else compact = record('skip', '此线路未执行压缩续聊测试。')
  const toolReply = domestic ? 'HTTP 404' : 'Unable to perform operation（回执未给出 HTTP 状态）'
  const notes = record('fail', '已调用原生工具，未读回测试标记。', { '测试链路': domestic ? 'Codex → 观测转发器 → 国内极速' : `Codex → ${routes[route.value]}直连`, '历史查询': `history.list_windows · ${toolReply}`, '笔记写入': `notes.write_file · ${toolReply}`, '笔记读回': `notes.read_file · ${toolReply}`, '跨窗口恢复': '未执行，同线程读写尚未通过' })
  return [inference, compact, notes]
}
function render(played) {
  syncVaneSelects(document)
  const samples = played ? receipts() : groups.map(() => record('pending', '已选择新条件，回放后显示对应回执。'))
  results.replaceChildren(...samples.map(({state, summary, steps}, index) => {
    const row = template.content.firstElementChild.cloneNode(true)
    row.dataset.state = state
    row.querySelector('.symbol').textContent = groups[index][1]
    row.querySelector('strong').textContent = groups[index][0]
    row.querySelector('small').textContent = summary
    row.querySelector('.state').textContent = states[state]
    const list = row.querySelector('dl')
    for (const [label, value] of Object.entries(steps)) {
      const term = document.createElement('dt'), description = document.createElement('dd')
      term.textContent = label
      description.textContent = value
      list.append(term, description)
    }
    if (!list.childElementCount) {
      const heading = row.querySelector('summary')
      const block = document.createElement('div')
      block.className = 'static-row'
      heading.querySelector('.chevron').remove()
      block.append(...heading.childNodes)
      block.dataset.state = state
      return block
    }
    return row
  }))
  document.querySelector('#scope').textContent = `${channel.value} · ${routes[route.value]}`
  notice.textContent = played ? '2026-12-05 至 12-06 的分项实测记录。可展开查看各项使用的链路和回执。' : '点击「回放验证」查看所选条件的已有记录。'
}
function updateMethod() {
  let values = ['untested']
  if (channel.value === 'Krill-1') {
    if (route.value === 'domestic') values = ['native', 'summary']
    if (route.value === 'overseas') values = ['configured']
  }
  options(method, values, methods)
  model.textContent = channel.value === 'Krill-1' ? 'gpt-6-astra' : '目录查询失败（401）'
}
function updateRoutes() {
  options(route, channel.value === 'Krill-1' ? Object.keys(routes) : ['domestic'], routes)
  updateMethod()
}
channel.addEventListener('change', () => { updateRoutes(); render(false) })
route.addEventListener('change', () => { updateMethod(); render(false) })
method.addEventListener('change', () => render(false))
document.querySelector('form').addEventListener('submit', event => { event.preventDefault(); render(true) })
window.resetChannelPreview = () => {
  options(channel, ['Krill-1', 'Krill-2'], {})
  channel.value = 'Krill-1'
  updateRoutes()
  route.value = 'domestic'
  updateMethod()
  method.value = 'native'
  render(true)
}
mountVaneSelects(document)
window.resetChannelPreview()

window.selectDiagnosticChannel = name => {
  if (!['Krill-1', 'Krill-2'].includes(name)) return
  channel.value = name
  updateRoutes()
  render(true)
}
window.selectDiagnosticChannel(new URLSearchParams(location.search).get('channel'))
