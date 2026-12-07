'use strict'

// All records are illustrative fixtures. The page has no network, storage or host API calls.
// The snapshot includes a provider called Codex as well as the Codex Agent.
const providerNodeId = id => id === 'codex' ? 'provider-codex' : id
const providerNodes = Object.fromEntries(configuredChannels.map(({ id, name, file }) => [providerNodeId(id), { name, file }]))
const defaultNodeDisplay = { limit: 4, sort: 'requests', showIdle: false, enabledProviders: [], pins: { client: [], provider: [] } }
const nodeAccent = id => nodes[id].accent || `var(--${nodeIconAccent(nodes[id].file)})`
const nodes = {
  gateway: { name: 'Magpie', color: 'teal' },
  codex: { name: 'Codex', file: 'codex-cloud.svg' },
  claude: { name: 'Claude Code', file: 'claudecode-color.svg' },
  opencode: { name: 'OpenCode', file: 'opencode.svg' },
  shared: { name: '共用入口', file: 'shared.svg' },
  unknown: { name: '来源未识别', file: 'unidentified.svg' },
  ...providerNodes,
}
const statusLabels = {
  ok: '已答复',
  fallback: '改道成功',
  active: '转发中',
  failure: '最终错误',
  partial: '记录不全',
  stale: '待同步',
  retry: '同渠道换席成功',
}
const dataSets = {
  seats: [['codex', 'krill-1', 84, 1, 128400]],
  normal: [
    ['codex', 'krill-1', 1036, 9, 858000],
    ['codex', 'gzgg-newapi', 231, 3, 216000],
    ['claude', 'krill-1', 367, 2, 426000],
    ['claude', 'a6api', 411, 3, 384000],
    ['opencode', 'gzgg-newapi', 192, 2, 164000],
    ['opencode', 'a6api', 47, 1, 38000],
  ],
  shared: [
    ['shared', 'krill-1', 916, 4, 810000],
    ['shared', 'gzgg-newapi', 266, 2, 319000],
    ['claude', 'a6api', 300, 3, 251000],
    ['unknown', 'a6api', 23, 1, null],
  ],
}
const traces = {
  seats: {
    time: '17:41:38',
    client: 'codex',
    target: 'krill-1',
    status: 'retry',
    model: 'Krill-1/gpt-6.2-astra',
    served: 'gpt-6.2-astra',
    order: '已记录固定顺序（order） · 本次候选 Key 甲 → Key 乙',
    duration: 1.87,
    ttft: 0.93,
    usage: [{ input: 420, output: 180, read: 3200, write: 80 }],
    tries: [
      {
        target: 'krill-1',
        seat: 'Key 甲',
        upstream: 'gpt-6.2-astra',
        httpStatus: 429,
        result: 'HTTP 429，改用同渠道下一把 Key',
        state: 'warn',
        ms: 480,
        first: null,
        net: [12, 42, 426],
      },
      {
        target: 'krill-1',
        seat: 'Key 乙',
        upstream: 'gpt-6.2-astra',
        result: 'HTTP 200，同渠道换席后完成答复',
        state: 'ok',
        ms: 1360,
        first: 420,
        net: [13, 67, 1280],
      },
    ],
  },
  single: {
    time: '17:41:48',
    client: 'codex',
    target: 'krill-1',
    status: 'ok',
    model: 'Krill-1/gpt-6.2-astra',
    served: 'gpt-6.2-astra',
    order: '本次仅 1 个候选 Key',
    duration: 14.0,
    ttft: 12.0,
    usage: [{ input: 100, output: 680, read: 96000, write: 20 }],
    tries: [
      {
        target: 'krill-1',
        upstream: 'gpt-6.2-astra',
        result: 'HTTP 200，已完成答复',
        state: 'ok',
        ms: 14000,
        first: 12000,
        net: [43, 841, 13116],
      },
    ],
  },
  dispatch: {
    time: '17:41:55', client: 'codex', target: 'maofei', phase: 'attempt', status: 'active',
    model: 'MaoFei/gpt-6.1-sol', order: '本次仅 1 个候选渠道', duration: null, ttft: null,
    tries: [{ target: 'maofei', upstream: 'gpt-6.1-sol', result: '已发往 MaoFei，等待首内容', state: 'active' }],
  },
  reply: {
    time: '17:41:51', client: 'claude', target: 'krill-1', phase: 'responding', status: 'active',
    model: 'Krill-1/sonnet', order: '本次仅 1 个候选渠道', duration: null, ttft: .82,
    tries: [{ target: 'krill-1', upstream: 'sonnet', result: '正在接收上游输出', state: 'active',
      outputSamples: [{ contentAt: 0, estTok: 15 }, { contentAt: 3000, estTok: 261 }, { contentAt: 6000, estTok: 468 }] }],
  },
  stream: {
    phase: 'responding',
    time: '17:41:45',
    client: 'opencode',
    target: 'gzgg-newapi',
    status: 'active',
    model: '开发组/gpt-6.1-sol',
    served: null,
    order: '已观测到首个尝试',
    duration: null,
    ttft: null,
    tries: [{
      target: 'gzgg-newapi', upstream: 'gpt-6.1-sol', result: '正在接收上游输出', state: 'active',
      // This one responding attempt has paired local trace snapshots, in milliseconds and estimated tokens.
      outputSamples: [
        { contentAt: 0, estTok: 80 },
        { contentAt: 2500, estTok: 145 },
        { contentAt: 5000, estTok: 275 },
        { contentAt: 7500, estTok: 535 },
        { contentAt: 10000, estTok: null },
      ],
    }],
  },
  fallback: {
    time: '17:40:12',
    client: 'codex',
    target: 'krill-1',
    status: 'fallback',
    model: '开发组/gpt-6.2-astra',
    served: 'gpt-6.2-astra',
    order: '候选顺序：GZGG-NewApi → Krill-1',
    duration: 4.22,
    ttft: 2.61,
    usage: [{ input: 310, output: 915, read: 6380, write: 180 }],
    tries: [
      {
        target: 'gzgg-newapi',
        upstream: 'gpt-6.2-astra',
        httpStatus: 429,
        result: 'HTTP 429，限流后改道',
        state: 'warn',
        ms: 1420,
        first: null,
        net: [15, 126, 1279],
      },
      {
        target: 'krill-1',
        upstream: 'gpt-6.2-astra',
        result: 'HTTP 200，已完成答复',
        state: 'ok',
        ms: 2730,
        first: 1120,
        net: [34, 134, 2562],
      },
    ],
  },
  failure: {
    time: '17:39:26',
    client: 'claude',
    target: 'a6api',
    status: 'failure',
    model: 'A6/sonnet',
    served: null,
    order: '本次仅 1 个候选渠道',
    duration: 0.63,
    ttft: null,
    tries: [
      {
        target: 'a6api',
        upstream: 'sonnet',
        result: 'HTTP 503，错误返回客户端',
        state: 'bad',
        ms: 630,
        first: null,
        net: null,
      },
    ],
  },
  reported: {
    date: '2026-12-03', time: '12:36:50', client: 'codex', target: 'gzgg-newapi', status: 'ok',
    model: 'gzgg-newapi/GZGG-NewApi/gxlq-local-deepseek-flash', served: 'deepseek-v4.1-flash-b',
    order: '本次仅 1 个候选 Key', duration: 1.6, ttft: 1.1,
    usage: [{ input: 504, output: 90, read: 423892, write: 0 }],
    prompt: { window: 512000, tokens: 424396, counted: true, largest: 'exec_command ×98 · 约 240K', parts: [
      ['工具结果', 258992, 'teal'], ['会话内容', 92504, 'blue'], ['技能', 40300, 'purple'],
      ['系统提示词', 18400, 'gold'], ['记忆', 8700, 'coral'], ['工具', 4200, 'blue'], ['文件', 1300, 'teal'],
    ] },
    tries: [{ target: 'gzgg-newapi', upstream: 'gxlq-local-deepseek-flash', state: 'ok',
      result: '已答复 · 厂商回报 deepseek-v4.1-flash-b，可能更换模型', ms: 1600, first: 1100, net: null }],
  },
  partial: {
    time: '17:41:18',
    client: 'shared',
    target: 'krill-1',
    status: 'partial',
    model: '开发组/gpt-6.2-astra',
    served: null,
    order: '候选顺序未留存',
    duration: 2.47,
    ttft: null,
    tries: [],
  },
  unknown: {
    time: '17:39:52',
    client: 'unknown',
    target: 'a6api',
    status: 'partial',
    model: null,
    served: null,
    order: '候选顺序未留存',
    duration: null,
    ttft: null,
    tries: [],
  },
}
// A separate fixture keeps the original three-route demonstration intact.
function modelFixture(client, model, rate, time, provider = 'krill-1') {
  return { time, client, target: provider, phase: rate === null ? 'attempt' : 'responding', status: 'active',
    model: `${nodes[provider].name}/${model}`, order: '本次仅 1 个候选渠道', duration: null, ttft: rate === null ? null : .82,
    tries: [{ target: provider, upstream: model, result: rate === null ? '等待首内容' : '正在接收上游输出', state: 'active',
      outputSamples: rate === null ? null : [{ contentAt: 0, estTok: 20 }, { contentAt: 3000, estTok: 20 + rate * 3 }, { contentAt: 6000, estTok: 20 + rate * 6 }] }],
  }
}
Object.assign(traces, {
  astraOne: modelFixture('codex', 'gpt-6.2-astra', 56, '17:41:55'),
  astraTwo: modelFixture('opencode', 'gpt-6.2-astra', 48, '17:41:53'),
  solReply: modelFixture('claude', 'gpt-6.1-sol', 82, '17:41:51'),
  sonnetWait: modelFixture('codex', 'sonnet', null, '17:41:49'),
  a6Sonnet: modelFixture('claude', 'sonnet', 64, '17:41:48', 'a6api'),
  gzggDeepseek: modelFixture('codex', 'deepseek-v4.1-flash', 181, '17:41:47', 'gzgg-newapi'),
  gzggSol: modelFixture('opencode', 'gpt-6.1-sol', 92, '17:41:46', 'gzgg-newapi'),
})
const modelScenes = new Set(['concurrent', 'models', 'model-compare'])
const traceIds = {
  seats: ['seats'],
  normal: ['single', 'stream', 'fallback', 'failure', 'reported'],
  concurrent: ['dispatch', 'reply', 'stream', 'fallback'],
  models: ['astraOne', 'astraTwo', 'solReply', 'sonnetWait'],
  'model-compare': ['astraOne', 'astraTwo', 'solReply', 'sonnetWait', 'a6Sonnet', 'gzggDeepseek', 'gzggSol'],
  phases: ['single', 'fallback', 'failure'],
  shared: ['partial', 'unknown'],
  idle: ['single', 'fallback', 'failure'],
  offline: ['single', 'stream', 'fallback', 'failure', 'reported'],
  empty: [],
}
const query = new URLSearchParams(location.search)
const inlineRouteLayout = document.documentElement.dataset.routeLayout === 'inline'
const initialFocus = inlineRouteLayout && Object.hasOwn(nodes, query.get('node')) ? query.get('node') : null
let standaloneView = window.self === window.top
const themeNames = { system: '跟随系统', light: '浅色', dark: '深色' }
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const themeMode = Object.hasOwn(themeNames, query.get('theme')) ? query.get('theme') : 'system'
const resolveTheme = mode => mode === 'system' ? (systemDark.matches ? 'dark' : 'light') : mode
const scene = Object.hasOwn(traceIds, query.get('scene')) ? query.get('scene') : 'normal'
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const portraitViewport = matchMedia('(orientation: portrait)')
const narrowInlineViewport = matchMedia('(max-width: 599px)')
const portraitDock = () => Boolean(lensStudy && portraitViewport.matches)
const state = {
  scene,
  phaseStep: Math.max(0, phaseExamples.findIndex(s => s.id === query.get('step'))),
  period: readPeriod(query.get('window'), query.get('from'), query.get('to')),
  inspect: traceIds[scene].includes(query.get('request')) ? 'record' : initialFocus ? 'node' : 'overview',
  ledgerView: 'recent',
  detailView: 'route',
  focus: initialFocus,
  focusPair: null,
  relatedOpen: false,
  selected: traceIds[scene].includes(query.get('request'))
    ? query.get('request')
    : traceIds[scene][0] || null,
  attempt: null,
  themeMode,
  theme: resolveTheme(themeMode),
  motion: true,
  motionScale: 1,
  ambient: 'standard',
  nodeDisplay: defaultNodeDisplay,
  playback: null,
}
const $ = (id) => document.getElementById(id)
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`
const number = (n) => n.toLocaleString('en-US')
function compact(n) {
  if (n === null) return '—'
  if (n >= 1000000) return `${Number((n / 1000000).toFixed(2))}M`
  if (n >= 1000) return `${Number((n / 1000).toFixed(1))}k`
  return number(n)
}
function millis(n) {
  return n < 1000 ? `${n} ms` : `${Number((n / 1000).toFixed(2))} s`
}
function distribute(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0)
  const parts = weights.map((w) => (total * w) / sum)
  const whole = parts.map(Math.floor)
  const ranked = parts
    .map((value, index) => ({ index, rest: value - whole[index] }))
    .sort((a, b) => b.rest - a.rest)
  const leftover = total - whole.reduce((a, b) => a + b, 0)
  for (let i = 0; i < leftover; i++) whole[ranked[i].index]++
  return whole
}
// The last 24 hours keep their original distribution. Each mock bucket has a fixed timestamp.
function buildLedger(paths) {
  const activity = [10, 11, 15, 13, 12, 10, 9, 7, 5, 4, 3, 2, 2, 3, 4, 7, 11, 14, 19, 22, 18, 16, 20, 21]
  return paths.flatMap(([client, provider, requests, failures, tokens], index) => {
    const weights = Array.from(
      { length: 48 },
      (_, i) => activity[Math.floor(i / 2)] * (1 + ((i * 5 + index * 7) % 11) / 20),
    )
    const counts = distribute(requests, weights),
      fails = distribute(failures, weights)
    const tokensByBucket =
      tokens === null
        ? null
        : distribute(
            tokens,
            weights.map((w, i) => w * (1 + ((i + index) % 6) / 6)),
          )
    return counts.map((count, i) => {
      const bucketTokens = tokensByBucket ? tokensByBucket[i] : null
      // Fixture latency samples represent a subset of the terminal requests in this bucket.
      const latency = []
      for (let j = 0; j < count - fails[i]; j++)
        if ((j + i + index) % 4 !== 0 && bucketTokens !== null)
          latency.push(310 + ((j * 137 + i * 97 + index * 43) % 1470))
      const at = fixtureNow - (47.5 - i) * 1800000
      return { client, provider, at, count, fail: fails[i], tokens: bucketTokens, latency }
    })
  })
}
// Sparse older archive samples cover yesterday, both longer presets and a day older than 30 days.
function archiveRows(paths) {
  return [1, 4, 13, 35].flatMap((daysAgo, index) => paths.map(([client, provider, requests, failures, tokens]) => {
    const factor = (index + 2) / 18, count = Math.max(1, Math.round(requests * factor))
    return { client, provider, at: fixtureToday - daysAgo * dayMs + 10 * 3600000,
      count, fail: Math.floor(failures * factor), tokens: tokens === null ? null : Math.round(tokens * factor),
      latency: tokens === null ? [] : [780 + index * 180] }
  }))
}
function traceTime(item) {
  return Date.parse(`${item.date || fixtureDay}T${item.time}+08:00`)
}
const ledgers = Object.fromEntries(Object.entries(dataSets).map(([scene, paths]) => {
  const rows = [...archiveRows(paths), ...buildLedger(paths)]
  if (scene === 'normal') {
    const item = traces.reported, usage = item.usage[0]
    rows.push({ client: item.client, provider: item.target, at: traceTime(item), count: 1,
      fail: 0, tokens: usage.input + usage.output, latency: [item.ttft * 1000] })
  }
  return [scene, rows]
}))
function ledger() {
  const rows = state.scene === 'empty' ? [] : ledgers[state.scene] || ledgers.normal
  return rows.filter(row => inPeriod(row.at))
}
function totalRows(rows) {
  const totals = { count: 0, fail: 0, tokens: 0, known: 0, missing: 0, times: [] }
  for (const row of rows) {
    totals.count += row.count
    totals.fail += row.fail
    if (row.tokens === null) totals.missing += row.count
    else {
      totals.tokens += row.tokens
      totals.known += row.count
    }
    totals.times.push(...row.latency)
  }
  return totals
}
function median(times) {
  if (!times.length) return null
  const sorted = [...times].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
function percent(a, b) {
  return b ? `${((a / b) * 100).toFixed(1)}%` : '—'
}
function quantToken(stats) {
  return stats.known ? compact(stats.tokens) : '—'
}
function nameOf(id) {
  return nodes[id].name
}
function say(text) {
  $('announce').textContent = text
}
function renderMetrics(rows) {
  const total = totalRows(rows),
    p50 = median(total.times)
  const n = total.count,
    ok = n - total.fail,
    hits = p50 === null ? '—' : (p50 / 1000).toFixed(2)
  const period = state.period
  const start = period.key === 'all' ? (rows.length ? Math.min(...rows.map(row => row.at)) : fixtureNow) : period.start
  const stop = period.end - 1
  const range = `${shanghaiStamp(start)} — ${shanghaiStamp(stop)}`
  $('window-range').textContent = period.key === 'all' && !rows.length ? '暂无留存记录' : range
  $('period-toggle').querySelector('span').textContent = period.key === 'all' ? '时间范围' : period.label
  $('period-toggle').setAttribute('aria-label', `选择时间范围，当前${period.label}`)
  document.querySelectorAll('[data-window]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.window === period.key)))
  const step = Math.max(1, period.end - start) / 12
  const series = Array.from({ length: 12 }, (_, i) => totalRows(rows.filter(row => Math.min(11, Math.floor((row.at - start) / step)) === i)))
  const cards = [
    [
      '归档请求',
      number(n),
      '',
      `${number(ok)} 已答复 · ${number(total.fail)} 最终错误`,
      'purple',
      (x) => x.count,
      '按已去重、已有终态的客户端请求计数。',
    ],
    [
      'Token（不含缓存）',
      quantToken(total),
      '',
      total.missing ? `${number(total.missing)} 个请求缺少计量` : '非缓存输入 + 输出',
      'teal',
      (x) => x.tokens,
      '取账本输入与输出之和，排除缓存读取和写入量。',
    ],
    [
      '终态成功率',
      n ? ((ok / n) * 100).toFixed(1) : '—',
      n ? '%' : '',
      '分母为已答复与最终错误',
      'gold',
      (x) => (x.count ? (x.count - x.fail) / x.count : null),
      '取消与进行中请求不参与。多个上游尝试只按一次最终结果计数。',
    ],
    [
      '首内容延迟 P50',
      hits,
      p50 === null ? '' : 's',
      `${number(total.times.length)} 条有效计时`,
      'blue',
      (x) => median(x.times),
      '先筛选有首内容计时的终态请求，再对当前窗口内的有效样本求中位数。',
    ],
  ]
  const captions = ['归档请求', '非缓存 Token', '成功率', '首内容 P50']
  const marks = ['list', 'layers', 'success', 'clock']
  $('archive-metrics').innerHTML = cards
    .map(([label, value, unit, note, color, get, title], index) => {
      const values = series.map(get).filter((x) => x !== null)
      let spark = ''
      if (n && values.length > 1) {
        const low = Math.min(...values),
          high = Math.max(...values),
          range = high - low
        const points = values
          .map(
            (v, i) =>
              `${((i * 86) / (values.length - 1) + 1).toFixed(1)},${(23 - (range ? (v - low) / range : 0.5) * 17).toFixed(1)}`,
          )
          .join(' ')
        spark = `<svg class="spark" viewBox="0 0 88 29" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="area-${index}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--${color})" stop-opacity=".33"/><stop offset="1" stop-color="var(--${color})" stop-opacity="0"/></linearGradient></defs><polygon fill="url(#area-${index})" points="1,29 ${points} 87,29"/><polyline fill="none" stroke="var(--${color})" stroke-width="1.5" stroke-linejoin="round" points="${points}"/></svg>`
      }
      return `<div class="metric"><button type="button" class="metric-trigger" data-reading="${index}" popovertarget="metric-detail" aria-label="${label} ${value}${unit}，查看口径">
        <span class="metric-label"><span class="metric-name">${captions[index]}</span>${icon(marks[index])}</span><span class="metric-value">${value}${unit ? `<small class="unit">${unit}</small>` : ''}</span></button>
        <template><header><b>${label}</b><span>${value}${unit}</span></header>${spark}<p class="metric-note">${note}</p><p>${title}</p></template></div>`
    })
    .join('')
}
function prepareReadouts() {
  const detail = $('metric-detail')
  let previous = null
  const align = () => {
    if (!previous) return
    const box = previous.getBoundingClientRect(), gap = 10
    const width = Math.min(260, innerWidth - gap * 2)
    detail.style.width = `${width}px`
    detail.style.left = `${Math.max(gap, Math.min(box.left, innerWidth - width - gap))}px`
    detail.style.top = `${Math.max(gap, Math.min(innerHeight - detail.offsetHeight - gap, box.bottom + 8))}px`
  }
  $('metrics').addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-reading]')
    if (!trigger) return
    event.preventDefault()
    if (detail.matches(':popover-open') && previous === trigger) { detail.hidePopover(); return }
    previous?.setAttribute('aria-expanded', 'false')
    previous = trigger
    trigger.setAttribute('aria-expanded', 'true')
    detail.replaceChildren(trigger.nextElementSibling.content.cloneNode(true))
    detail.showPopover({ source: trigger })
    align()
  })
  detail.addEventListener('toggle', () => {
    if (!detail.matches(':popover-open')) {
      previous?.setAttribute('aria-expanded', 'false')
      previous = null
    }
  })
  window.addEventListener('resize', align)
}

function paired(rows) {
  const groups = new Map()
  rows.forEach((row) => {
    const key = `${row.client}-${row.provider}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  })
  return Array.from(groups.values(), (group) => ({
    client: group[0].client,
    provider: group[0].provider,
    ...totalRows(group),
  })).filter((p) => p.count)
}
function relatedPairs(pairs) {
  return state.focus && state.focus !== 'gateway'
    ? pairs.filter((p) => p.client === state.focus || p.provider === state.focus)
    : pairs
}
function liveFlows() {
  if (!state.period.live) return []
  const sample = selectedExample()
  if (sample) {
    if (!['started', 'attempt', 'responding', 'attempt_done'].includes(sample.phase)) return []
    return [{ ...sample, model: sample.provider ? 'gpt-6.2-astra' : null, id: 'demo-reroute', fromHub: sample.phase === 'attempt', samples: sample.phase === 'responding' ? traces.stream.tries[0].outputSamples : null }]
  }
  if (state.scene !== 'normal' && !modelScenes.has(state.scene)) return []
  return traceIds[state.scene].filter(id => traces[id].status === 'active').map(id => {
    const item = traces[id], attempt = item.tries.at(-1)
    return { id, client: item.client, provider: attempt.target, attempt: item.tries.length, phase: item.phase, model: attempt.upstream || item.model, samples: attempt.outputSamples }
  })
}
function flowInFocus(flow) {
  if (state.inspect === 'record') return flow.id === state.selected
  return !state.focus || state.focus === 'gateway' || [flow.client, flow.provider].includes(state.focus)
}
function visibleFlows(live = liveFlows()) {
  const step = playbackStep()
  if (!step) return live
  const item = traces[state.selected]
  const last = step.attempt === item.tries.length - 1
  return [{ id: state.selected, client: item.client, provider: step.provider, replay: true,
    phase: !step.terminal ? 'attempt' : last ? 'responding' : 'attempt_done', fromHub: !step.terminal && step.attempt > 0, attempt: step.attempt, stepIndex: state.playback.index }]
}
function directionLabel(flow) {
  return flow.phase === 'responding' ? '← 回传' : flow.phase === 'attempt_done' ? '尝试结束' : '发出 →'
}
function playbackStep() {
  return state.playback ? state.playback.steps[state.playback.index] : null
}
function nodeSymbol(id) {
  return `<span class="node-symbol symbol-${id}" aria-hidden="true"${state.scene === 'offline' ? ' data-snapshot' : ''}><span class="node-figure"><img src="${glyphSrc(nodes[id].file)}" alt="" draggable="false"></span></span>`
}
function inspectedRoute() {
  const item = state.inspect === 'record' && traces[state.selected]
  if (!item) return null
  const index = playbackStep()?.attempt ?? state.attempt ?? item.tries.length - 1
  return {
    client: item.client,
    target: item.target,
    nodes: new Set([item.client, item.target, ...item.tries.map((attempt) => attempt.target)]),
    attempt: item.tries[index]?.target,
    index,
  }
}
function card(button, id, role, rows, peers, current, record, live) {
  const n = nodes[id], stats = totalRows(rows.filter((row) => row[role] === id))
  if (!button) {
    button = document.createElement('button')
    button.type = 'button'
    button.dataset.node = id
    button.dataset.role = role
    button.innerHTML = `${nodeSymbol(id)}<span class="node-copy"><span class="node-title">${n.name}</span><span class="node-value"><span></span> <small></small></span><small class="node-sub"></small></span>`
  }
  if (role === 'provider' && !button.querySelector('.node-models')) {
    const models = document.createElement('span')
    models.className = 'node-models'
    models.hidden = true
    button.append(models)
  }
  button.style.setProperty('--node-color', nodeAccent(id))
  const image = button.querySelector('.node-figure img')
  const glyph = `${glyphSrc(n.file)}`
  if (image.getAttribute('src') !== glyph) image.setAttribute('src', glyph)
  const traffic = current ? [] : live.filter(flow => (role === 'client' ? flow.client : flow.provider) === id)
  const title = button.querySelector('.node-title')
  delete title.dataset.concurrent
  const focus = state.inspect === 'node' && state.focus === id
  const req = `${number(stats.count)} 个请求`
  const coverage = stats.missing ? `，${number(stats.missing)} 个请求缺少计量` : ''
  const recordedEnd = record && (role === 'client' ? record.client === id : record.target === id)
  const activeAttempt = record?.attempt === id
  const replaying = current && (role === 'client' ? record?.client === id : current.provider === id)
  const pending = !current && role === 'provider' && live.some(flow => flow.provider === id && ['attempt', 'attempt_done'].includes(flow.phase))
  const wired = stats.count > 0 || traffic.length > 0 || record?.nodes.has(id)
  button.toggleAttribute('data-wired', Boolean(wired))
  button.toggleAttribute('data-busy', traffic.length > 0)
  button.className = ['node-card', focus && 'is-focus', peers && !peers.has(id) && 'is-dim', recordedEnd && 'record-end', activeAttempt && 'active-attempt', replaying && 'replaying', pending && 'phase-port'].filter(Boolean).join(' ')
  button.setAttribute('aria-pressed', String(focus))
  button.title = `聚焦${n.name}，${req}，${stats.known ? number(stats.tokens) + ' 已计量 Token' : 'Token 未知'}${coverage}${activeAttempt ? `，正查看尝试 ${record.index + 1}` : ''}`
  if (traffic.length) button.title += `。${traffic.map(f => `${nameOf(f.client)} ${directionLabel(f)} ${f.provider ? nameOf(f.provider) : 'Magpie'}`).join('；')}`
  button.setAttribute('aria-label', button.title)
  button.querySelector('.node-symbol').toggleAttribute('data-snapshot', state.scene === 'offline')
  const unit = button.querySelector('.node-value small')
  const value = button.querySelector('.node-value > span'), sub = button.querySelector('.node-sub')
  unit.className = 'token-unit'
  if (role === 'client') {
    value.textContent = number(stats.count)
    unit.textContent = '请求'
    sub.textContent = traffic.length ? `${traffic.length} 路进行中` : id === 'shared' ? '共用入口' : ''
    sub.toggleAttribute('data-active', traffic.length > 0)
    sub.hidden = !sub.textContent
  } else {
    const status = current ? '回放' : !state.period.live ? '历史' : state.scene === 'offline' ? '断开' : state.scene === 'shared' ? '状态未知' : traffic.length ? '等待首内容' : '空闲'
    value.textContent = status
    unit.textContent = ''
    sub.hidden = true
  }
  return button
}
const nodePresence = new WeakMap()
function portTimelineAt(card, now) {
  const phase = nodePresence.get(card)
  if (!phase) return 1
  const progress = Math.min(1, Math.max(0, (now - phase.start) / phase.duration))
  return phase.from + (phase.to - phase.from) * progress
}
// Each band eases independently. The gap between arrival and attachment lets the node settle.
function portStage(time, start, end) {
  const u = Math.max(0, Math.min(1, (time - start) / (end - start)))
  return u * u * (3 - 2 * u)
}
function setNodePresence(card, visible, now, delay = 0) {
  const previous = nodePresence.get(card)
  if (previous?.to === Number(visible)) return
  clearTimeout(previous?.timer)
  const from = previous ? portTimelineAt(card, now) : Number(!visible)
  const to = Number(visible)
  const phase = { from, to, start: now + delay, duration: Math.max(1, Math.abs(to - from) * (visible ? 1050 : 680)) }
  card.style.setProperty('--port-presence', portStage(from, 0, .50))
  nodePresence.set(card, phase)
  card.inert = !visible
  if (!visible) phase.timer = setTimeout(() => {
    const bank = card.parentElement
    card.remove()
    sizeNodeBank(bank)
    requestAnimationFrame(drawWires)
  }, phase.duration)
}
const hubFlightDuration = 1020
const hubBubbleDuration = 340
const hubRippleDuration = hubBubbleDuration + 90
let hubEntranceAt = null
let hubEntranceAnimations = []
function clearHubEntrance() {
  for (const animation of hubEntranceAnimations) animation.cancel()
  hubEntranceAnimations = []
  hubEntranceAt = null
  $('hub-arrival-ring').hidden = true
}
function hubSpiralKeyframes({ offsetWidth: width, offsetHeight: height }) {
  const segments = 48
  const turn = 2 * Math.PI
  let heading = 0
  return Array.from({ length: segments + 1 }, (_, step) => {
    if (step === segments) return { opacity: 1, transform: `translate(0, 0) rotate(${turn}rad) rotateX(0rad) scale(1)` }
    const progress = step / segments
    const radius = (1 - progress) ** 1.27
    const angle = -2.25 + turn * (1 - radius)
    const x = 1.66 * width * radius * Math.cos(angle)
    const y = 1.07 * height * radius * Math.sin(angle)
    // Follow the tangent. Rolling around the bird's forward axis turns its visible flank without reversing the beak.
    const dx = 1.66 * width * (-Math.cos(angle) - turn * radius * Math.sin(angle))
    const dy = 1.07 * height * (-Math.sin(angle) + turn * radius * Math.cos(angle))
    const delta = Math.atan2(dy, dx) - heading
    heading += Math.atan2(Math.sin(delta), Math.cos(delta))
    const roll = Math.PI * portStage(-dx / Math.hypot(dx, dy), -.35, .35)
    const approach = portStage(progress, .90, 1)
    const facing = heading + (turn - heading) * approach
    const scale = .16 + .84 * progress ** .86
    return {
      opacity: portStage(progress, 0, .16),
      transform: `translate(${x}px, ${y}px) rotate(${facing}rad) rotateX(${roll}rad) scale(${scale})`,
    }
  })
}
function playHubEntrance() {
  clearHubEntrance()
  if (!routeClockRuns()) return
  const gateway = $('gateway')
  $('hub-arrival-ring').hidden = false
  function animate(selector, keyframes, duration, delay = 0) {
    const animation = gateway.querySelector(selector).animate(keyframes, { duration, delay, fill: 'backwards' })
    hubEntranceAnimations.push(animation)
  }
  hubEntranceAt = performance.now()
  animate('.hub', hubSpiralKeyframes(gateway.querySelector('.hub')), hubFlightDuration)
  animate('.hub-lens', [
    { opacity: 0, transform: 'scale(.52)', easing: 'cubic-bezier(.17,.76,.39,1)' },
    { opacity: 1, transform: 'scale(1.04)', offset: .76, easing: 'ease-out' },
    { opacity: 1, transform: 'none' },
  ], hubBubbleDuration, hubFlightDuration)
  animate('.hub-arrival-ring', [
    { opacity: 0, transform: 'scale(.62)', easing: 'ease-out' },
    { opacity: .78, transform: 'scale(.98)', offset: .33, easing: 'ease-out' },
    { opacity: 0, transform: 'scale(1.38)' },
  ], hubRippleDuration, hubFlightDuration)
  animate('.hub-caption', [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 210, hubFlightDuration + 125)
}
function hubEntranceReadyAt() {
  return hubEntranceAt === null ? 0 : hubEntranceAt + hubFlightDuration + hubRippleDuration
}
function staggerNodeArrivals(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const card = cards[i]
    cards[i] = cards[j]
    cards[j] = card
  }
  const now = Math.max(performance.now(), hubEntranceReadyAt())
  const spacing = Math.min(88, 520 / Math.max(1, cards.length - 1))
  cards.forEach((card, index) => setNodePresence(card, true, now, index * spacing))
}
function sizeNodeBank(bank) {
  bank.style.setProperty('--rendered-nodes', Math.max(1, bank.childElementCount))
}
function renderNodeBank(bank, ids, role, rows, peers, current, record, live, arrivals) {
  const previous = new Map([...bank.children].map(button => [button.dataset.node, button]))
  const animate = routeClockRuns(), now = performance.now()
  const active = ids.map(id => {
    const existing = previous.get(id)
    const button = card(existing, id, role, rows, peers, current, record, live)
    previous.delete(id)
    if (animate && !existing) arrivals.push(button)
    else if (animate && button.inert) setNodePresence(button, true, now)
    else if (!animate) {
      clearTimeout(nodePresence.get(button)?.timer)
      nodePresence.delete(button)
      button.inert = false
    }
    return button
  })
  // Retain an exiting port at its old slot until the card and its edge have faded.
  for (const removed of previous.values()) {
    if (!animate) { clearTimeout(nodePresence.get(removed)?.timer); removed.remove(); continue }
    const index = Array.prototype.indexOf.call(bank.children, removed)
    active.splice(index, 0, removed)
    setNodePresence(removed, false, now)
  }
  active.forEach((button, index) => {
    if (bank.children[index] !== button) bank.insertBefore(button, bank.children[index] || null)
  })
  sizeNodeBank(bank)
}
function nodeBanks(rows, live, display, record, focus) {
  const banks = {}
  for (const role of ['client', 'provider']) {
    const tallies = new Map()
    for (const row of rows) {
      const id = row[role]
      const tally = tallies.get(id) || { requests: 0, tokens: 0, recent: 0 }
      tally.requests += row.count
      tally.tokens += row.tokens ?? 0
      tally.recent = Math.max(tally.recent, row.at)
      tallies.set(id, tally)
    }
    const pins = display.pins[role]
    const candidates = new Set([...tallies.keys(), ...live.map(flow => flow[role]).filter(Boolean), ...pins])
    if (role === 'provider' && display.showIdle) for (const id of display.enabledProviders) candidates.add(id)
    const byName = (a, b) => nameOf(a).localeCompare(nameOf(b)) || a.localeCompare(b)
    const ranked = [...candidates].filter(id => !pins.includes(id)).sort((a, b) => {
      const metric = display.sort
      return (metric === 'name' ? 0 : (tallies.get(b)?.[metric] ?? 0) - (tallies.get(a)?.[metric] ?? 0)) || byName(a, b)
    })
    const ordered = [...pins, ...ranked]
    const required = record ? (role === 'client' ? [record.client] : [...record.nodes].filter(id => id !== record.client)) : []
    if (focus && focus !== 'gateway' && (role === 'provider') === Object.hasOwn(providerNodes, focus)) required.push(focus)
    // Keep the fixed nodes and inspected path accessible when the ordinary cutoff is low.
    const visible = [...new Set([...pins, ...required])]
    for (const id of ordered) {
      if (visible.length >= display.limit) break
      if (!visible.includes(id)) visible.push(id)
    }
    const displayOrder = [...new Set([...ordered, ...required])]
    banks[role] = { visible: displayOrder.filter(id => visible.includes(id)), overflow: ordered.filter(id => !visible.includes(id)), total: displayOrder.length, tallies }
  }
  return banks
}
function renderNodeOverflow(banks) {
  const trigger = $('node-overflow-toggle'), list = $('node-overflow')
  const count = banks.client.overflow.length + banks.provider.overflow.length
  trigger.hidden = count === 0
  if (!count) {
    if (list.matches(':popover-open')) list.hidePopover()
    return
  }
  trigger.textContent = `其他 ${count} 个节点`
  list.innerHTML = Object.entries(banks).filter(([, bank]) => bank.overflow.length).map(([role, bank]) => `
    <section><h4>${role === 'client' ? 'Agent' : '供应商'}</h4>
      ${bank.overflow.map(id => `<button type="button" data-node="${id}"><span>${nameOf(id)}</span><small>${number(bank.tallies.get(id)?.requests ?? 0)} 个请求</small></button>`).join('')}
    </section>`).join('')
}
function renderMap(rows) {
  const pairs = paired(rows),
    current = playbackStep(),
    relevant = relatedPairs(pairs),
    record = inspectedRoute()
  const peers = record?.nodes ?? (state.focus ? new Set(relevant.flatMap((p) => [p.client, p.provider])) : null)
  const live = liveFlows(), displayed = visibleFlows(live)
  const banks = nodeBanks(rows, live, state.nodeDisplay, record, state.focus)
  const have = banks.client.total + banks.provider.total > 0
  const chart = $('chart')
  if (have && chart.dataset.empty === 'true') playHubEntrance()
  chart.dataset.empty = String(!have)
  $('mobile-map').hidden = !pairs.length
  const arrivals = []
  renderNodeBank($('clients'), banks.client.visible, 'client', rows, peers, current, record, live, arrivals)
  renderNodeBank($('providers'), banks.provider.visible, 'provider', rows, peers, current, record, live, arrivals)
  if (arrivals.length) staggerNodeArrivals(arrivals)
  renderNodeOverflow(banks)
  $('gateway').setAttribute('aria-pressed', String(state.inspect === 'node' && state.focus === 'gateway'))
  $('hub-sub').textContent = have ? `${banks.client.total} 个入口 · ${banks.provider.total} 个渠道`
    : state.period.live ? '等待请求' : '时段内暂无请求'
  const mobileNode = (id) => {
    const focus = state.inspect === 'node' && state.focus === id
    return `<button type="button" class="mob-node${focus ? ' is-focus' : ''}" style="--node-color:${nodeAccent(id)}" data-node="${id}" aria-pressed="${focus}">${nodeSymbol(id)}<span>${nameOf(id)}</span></button>`
  }
  $('mobile-map').innerHTML = pairs
      .map((p) => {
        const traffic = displayed.filter(flow => flow.client === p.client && flow.provider === p.provider)
        const active = !current && traffic.length > 0
        const directions = new Set(traffic.map(flow => flow.phase === 'responding' ? 'return' : 'send'))
        const direction = directions.size > 1 ? 'both' : [...directions][0] || ''
        const heads = (direction === 'return' ? '' : 'M13 2l4 4-4 4') + (['return', 'both'].includes(direction) ? 'M5 2 1 6l4 4' : '')
        const replaying =
          current && traces[state.selected].client === p.client && current.provider === p.provider
        const recorded = record && p.client === record.client && record.nodes.has(p.provider)
        const end = recorded && p.provider === record.target
        const attempt = recorded && p.provider === record.attempt
        const dim = record ? !recorded : state.focus && state.focus !== 'gateway' && p.client !== state.focus && p.provider !== state.focus
        const routeState = [replaying && '正在回放', traffic.map(directionLabel).join('、'), recorded && '所选请求的路径', end && '记录归属渠道', attempt && `正查看尝试 ${record.index + 1}`].filter(Boolean).join(' · ') || '经 Magpie 转发'
        const value = p.known ? quantToken(p) : '<span class="missing-meter">缺计量</span>'
        const visual = [dim && 'is-dim', active && 'active-row', replaying && 'replaying', recorded && 'record-row', end && 'record-end', attempt && 'active-attempt'].filter(Boolean).join(' ')
        return `<div class="mob-row ${visual}" data-pair="${p.client}-${p.provider}">${mobileNode(p.client)}<span class="mob-arrow" data-direction="${direction}" role="img" title="${routeState}" aria-label="${routeState}"><svg viewBox="0 0 20 12" aria-hidden="true"><path d="M1 6h16${heads}"/></svg></span>${mobileNode(p.provider)}<span class="mono" title="${number(p.count)} 个请求${p.missing ? `，${number(p.missing)} 条缺计量` : ''}">${value}${p.known && p.missing ? '<small class="partial-flag">已知部分</small>' : ''}</span></div>`
      })
      .join('')
  const status = $('live-state')
  status.className = 'live-state'
  if (current) {
    status.textContent = `回放 ${state.playback.index + 1}/${state.playback.steps.length} · ${directionLabel(displayed[0])} · ${nameOf(current.provider)}${current.seat ? ` · ${current.seat}` : ''}`
    status.classList.add('is-replay')
  } else if (!state.period.live) {
    status.textContent = '历史时段'
    status.classList.add('is-idle')
  } else if (selectedExample()) {
    const example = selectedExample()
    status.textContent = example.label
    if (example.phase === 'dropped' || example.result === 'cancel') status.classList.add('is-idle')
    if (example.result === 'failure') status.classList.add('is-failure')
    if (example.phase === 'attempt_done') status.classList.add('is-waiting')
  } else if (state.scene === 'offline') {
    status.textContent = '实时断开 · 保留快照'
    status.classList.add('is-offline')
  } else if (live.length) {
    const replies = live.filter(flow => flow.phase === 'responding').length
    status.textContent = live.length === 1 ? '1 条回传中' : `${live.length} 条并发 · ${live.length - replies} 发出 / ${replies} 回传`
  } else {
    status.textContent = state.scene === 'shared' ? '实时状态未知' : '0 条转发中'
    status.classList.add('is-idle')
  }
  const liveMetric = $('live-metric')
  const liveValue = current ? '回放' : !state.period.live ? '历史' : state.scene === 'offline' ? '断开'
    : !live.length && state.scene === 'shared' ? '—' : number(live.length)
  $('live-metric-value').textContent = liveValue
  liveMetric.toggleAttribute('data-active', state.period.live && !current && state.scene !== 'offline' && live.length > 0)
  liveMetric.setAttribute('aria-label', `实时并发，${status.textContent}，查看明细`)
  if (state.inspect !== 'record') {
    $('focus-caption').textContent = state.focus ? `已聚焦 ${nameOf(state.focus)}` : '点选节点查看分布'
  }
  if (state.focus === 'gateway') {
    const all = totalRows(rows)
    const measured = all.count ? all.known / all.count * 100 : 0
    $('focus-breakdown').innerHTML = `<div class="coverage-total"><span>窗口内已归档</span><strong>${number(all.count)} <small>个请求</small></strong></div>
      <div class="coverage-track" style="--measured:${measured}%" aria-hidden="true"></div>
      <div class="coverage-key"><span><i></i>已计量</span><b>${number(all.known)} <small>条</small></b><span>${percent(all.known, all.count)}</span></div>
      <div class="coverage-key missing"><span><i></i>计量缺失</span><b>${number(all.missing)} <small>条</small></b><span>${percent(all.missing, all.count)}</span></div>`
  } else if (state.focus) {
    const total = relevant.reduce((sum, p) => sum + p.tokens, 0)
    const missing = relevant.reduce((sum, p) => sum + p.missing, 0)
    const known = relevant.some((pair) => pair.known)
    const breakdown = relevant.slice().sort((a, b) => b.tokens - a.tokens).map((p) => {
      const id = p.client === state.focus ? p.provider : p.client
      const share = p.known ? percent(p.tokens, total) : '缺计量'
      return `<div class="breakdown-row" style="--node-color:${nodeAccent(id)}">
        ${nodeSymbol(id)}<div class="breakdown-name"><strong>${nameOf(id)}</strong><small>${number(p.count)} 个请求</small></div><span class="breakdown-quantity">${quantToken(p)}</span><span class="breakdown-share">${share}</span>
        ${p.known && total ? `<span class="breakdown-track" aria-hidden="true"><i style="width:${share}"></i></span>` : ''}</div>`
    }).join('')
    $('focus-breakdown').innerHTML = `<div class="coverage-total"><span>${missing && known ? '已计量 Token · 已知部分' : '已计量 Token'}</span><strong>${known ? compact(total) : '—'}</strong></div>${breakdown}${missing ? `<small class="coverage-note">${number(missing)} 个请求缺少 Token 计量${known ? '，占比按已知部分计算' : ''}。</small>` : ''}`
  }
  renderModelReadings(true)
  requestAnimationFrame(drawWires)
}
// The old Desktop map used CSS pixels per second, independently of route length or request count.
const baseCurrentSpeed = 80
const replayStepMs = 1450
const flowClocks = new Map()
const reviewRates = new Map()
const reviewRateKey = flow => `${flow.id}-${flow.attempt}`
const flowClockKey = flow => `${state.scene}-${flow.replay ? 'replay-' + flow.stepIndex : 'live'}-${flow.id}-${flow.attempt || 0}-${flow.phase}`
let paintedFlows = [], flowFrame = 0

function sampleOutputRate(samples, elapsed) {
  if (!samples || samples.length < 2) return null
  // The mock repeats these intervals. It never differences the last snapshot against the first.
  const first = samples[0].contentAt, span = samples.at(-1).contentAt - first
  if (!(span > 0)) return null
  const at = first + elapsed % span
  const i = samples.findIndex((sample) => sample.contentAt > at)
  if (i < 1) return null
  const before = samples[i - 1], after = samples[i], ms = after.contentAt - before.contentAt
  if (ms <= 0 || !Number.isFinite(before.estTok) || before.estTok <= 0 || !Number.isFinite(after.estTok) || after.estTok <= before.estTok) return null
  return (after.estTok - before.estTok) * 1000 / ms
}
// Live readouts share the route's sampling clock, independent of the visual speed multiplier.
const modelOrders = new Map()
let modelReadAt = -Infinity
function observedModelRate(flow) {
  if (flow.phase !== 'responding') return null
  return reviewRates.get(reviewRateKey(flow)) ?? sampleOutputRate(flow.samples, flowClocks.get(flowClockKey(flow))?.elapsed ?? 0)
}
function providerModelGroups() {
  const groups = new Map()
  for (const flow of state.playback ? [] : liveFlows()) {
    if (!flow.provider || !['attempt', 'responding'].includes(flow.phase)) continue
    if (!groups.has(flow.provider)) groups.set(flow.provider, new Map())
    const models = groups.get(flow.provider), name = flow.model || '模型未知'
    if (!models.has(name)) models.set(name, { name, count: 0, waiting: 0, unmeasured: 0, measured: 0, rate: 0 })
    const model = models.get(name)
    model.count++
    if (flow.phase === 'attempt') model.waiting++
    else {
      const rate = observedModelRate(flow)
      if (Number.isFinite(rate)) { model.rate += rate; model.measured++ }
      else model.unmeasured++
    }
  }
  for (const [id, models] of groups) {
    const names = [...models.keys()]
    const previous = modelOrders.get(id)
    const same = previous?.length === names.length && previous.every(name => models.has(name))
    if (!same) modelOrders.set(id, names.sort((a, b) => models.get(b).rate - models.get(a).rate || a.localeCompare(b)))
    groups.set(id, modelOrders.get(id).map(name => models.get(name)))
  }
  for (const id of modelOrders.keys()) if (!groups.has(id)) modelOrders.delete(id)
  return groups
}
function modelRateLabel(model, unit = true) {
  if (!model.measured) return model.unmeasured ? '待测' : '待首内容'
  return `${model.unmeasured ? '≥' : ''}${Math.round(model.rate)}${unit ? ' tok/s' : ''}`
}
function totalModelRate(models) {
  return modelRateLabel(models.reduce((total, model) => ({ measured: total.measured + model.measured,
    unmeasured: total.unmeasured + model.unmeasured, rate: total.rate + model.rate }), { measured: 0, unmeasured: 0, rate: 0 }))
}
function modelName(name) { return name.replace(/^gpt-/i, 'GPT-').replace(/-(astra|sol)$/i, (_, suffix) => ' ' + suffix[0].toUpperCase() + suffix.slice(1)).replace(/^sonnet$/i, 'Sonnet') }
function modelSpeedMarkup(model) {
  return `<span class="model-speed"${model.measured ? ' data-measured' : ''}>${modelRateLabel(model, false)}${model.measured ? '<small class="model-unit"> tok/s</small>' : ''}</span>`
}
function modelRow(model) {
  return `<span class="model-reading"><span class="model-name" title="${model.name}">${modelName(model.name)}</span><small class="model-count">${model.count} 路${model.waiting ? ` · ${model.waiting} 等待` : ''}</small>${modelSpeedMarkup(model)}</span>`
}
function nodeModelReading(models) {
  if (!models?.length) return ''
  const model = models[0], extra = models.length - 1
  return `${modelSpeedMarkup(model)}<span class="model-caption" title="${model.name}${extra ? `，另有 ${extra} 个模型` : ''}"><span class="model-name">${modelName(model.name)}</span>${extra ? `<small class="model-more" aria-label="另有 ${extra} 个模型">+${extra}<span> 模型</span></small>` : ''}</span>`
}
function updateModelMarkup(element, markup) {
  if (element.dataset.reading !== markup) {
    element.dataset.reading = markup
    element.innerHTML = markup
  }
  if (element.hidden !== !markup) element.hidden = !markup
}
function renderModelReadings(force = false) {
  const now = performance.now()
  if (!force && now - modelReadAt < 400) return
  modelReadAt = now
  const groups = providerModelGroups()
  for (const card of $('providers').querySelectorAll('.node-card')) {
    const models = groups.get(card.dataset.node)
    const markup = nodeModelReading(models)
    card.toggleAttribute('data-live-models', Boolean(markup))
    card.querySelector('.node-value').hidden = Boolean(markup)
    updateModelMarkup(card.querySelector('.node-models'), markup)
  }
  const models = (state.inspect === 'node' || inlineRouteLayout) && groups.get(state.focus)
  const detail = $('provider-models')
  const markup = models?.length ? `<div class="model-detail-head"><span>活动模型 · ${models.length}</span><strong>${totalModelRate(models)}</strong></div><div class="model-detail-list">${models.map(modelRow).join('')}</div>` : ''
  updateModelMarkup(detail, markup)
  window.vaneRouteDetail?.updateSpeed?.()
}

function showFlowRate(route) {
  const label = $('flow-rate')
  if (!route) {
    if (!label.hidden) label.hidden = true
    return
  }
  if (label.hidden) label.hidden = false
  const rate = route.rate
  const value = rate == null ? '输出速率待测' : `输出约 ${Math.round(rate)} tok/s`
  if (label.textContent !== value) {
    label.textContent = value
    label.title = rate == null ? '等待可比较的输出估算，流光和背景光团以中性节奏运行。' : '当前回传链路每秒输出的 Token 数。'
  }
}
let previewVisible = true
function routeClockRuns() {
  return state.motion && !reducedMotion.matches && !document.hidden && previewVisible
}
const bankClock = { elapsed: 0, previousFrame: null, scale: 1 }
const moodMotion = {
  empty: { drift: .30, orbit: .22 }, idle: { drift: .43, orbit: .34 },
  sending: { drift: .70, orbit: .64 }, responding: { drift: 1, orbit: 1 },
  history: { drift: .28, orbit: .21 }, offline: { drift: .18, orbit: .13 },
  replay: { drift: .65, orbit: .54 },
}
let driftRate = null
function smoothDrift(dt, target) {
  if (driftRate === null) driftRate = target
  const mix = -Math.expm1(-dt / 410)
  const delta = dt * target + (driftRate - target) * 410 * mix
  driftRate += (target - driftRate) * mix
  return delta
}
const orbitalField = $('orbital-field')
const orbitClock = { angle: 0, speed: null }
const nodeLights = new Map()
const hubMotion = { x: 0, y: 0, style: '', gate: null, point: null, centerX: 0, centerY: 0, range: 1 }
const lastPortOffset = new WeakMap()
const lastPortGeometry = new WeakMap()
const endpointOrder = Object.keys(nodes)
let wireEdges = []

function lightForNode(id, diameter, dimmed, active) {
  let light = nodeLights.get(id)
  if (!light) {
    light = document.createElement('i')
    light.className = 'node-light'
    light.dataset.light = id
    if (lensStudy) light.append(document.createElement('i'))
    $('node-lights').append(light)
    nodeLights.set(id, light)
  }
  if (id !== 'gateway') light.style.setProperty('--node-color', nodeAccent(id))
  light.style.setProperty('--source-size', `${diameter}px`)
  light.classList.toggle('is-dim', dimmed)
  light.classList.toggle('is-active', active)
  return light
}

function paintOrbit(elapsedMs, responding, rate) {
  // Desktop's twelve-second turn is the reference at 52 tok/s. Integrate angular
  // speed so a new sample, an interrupted ramp or a pause never resets the angle.
  const scale = !responding ? (moodMotion[$('chart').dataset.mood] || moodMotion.idle).orbit : rate == null ? 2 / 3 : Math.min(2, Math.max(.45, rate / 52))
  const target = scale * Math.PI / 6
  if (orbitClock.speed === null) orbitClock.speed = target
  const seconds = elapsedMs / 1000
  const tau = .44
  const mix = -Math.expm1(-seconds / tau)
  orbitClock.angle += target * seconds + (orbitClock.speed - target) * tau * mix
  orbitClock.speed += (target - orbitClock.speed) * mix
  orbitalField.style.setProperty('--orbit-phase', `${orbitClock.angle.toFixed(5)}rad`)
}

function paintHub(seconds, now) {
  if (!hubMotion.point) return
  const range = hubMotion.range
  const x = range * (2.55 * Math.sin(seconds * .65 + .34) + .53 * Math.sin(seconds * .91 + 2.15))
  const y = range * (3.03 * Math.sin(seconds * .82 + 2.05) + .63 * Math.sin(seconds * .49 + .24))
  hubMotion.x = Math.round(x * 100) / 100
  hubMotion.y = Math.round(y * 100) / 100
  const style = `${hubMotion.x}px ${hubMotion.y}px`
  if (hubMotion.style !== style) {
    hubMotion.gate.style.setProperty('--hub-drift', style)
    hubMotion.style = style
  }
  hubMotion.point.x = hubMotion.centerX + hubMotion.x
  hubMotion.point.y = hubMotion.centerY + hubMotion.y
  const position = `translate(${hubMotion.point.x}px, ${hubMotion.point.y}px)`
  orbitalField.style.transform = position
  hubMotion.light.style.transform = position
  const glass = hubEntranceAt === null ? 1
    : portStage(now - hubEntranceAt, hubFlightDuration, hubFlightDuration + hubBubbleDuration)
  if (hubMotion.glassPresence !== glass) {
    hubMotion.glassPresence = glass
    hubMotion.light.style.setProperty('--port-presence', glass)
  }
  if (hubEntranceAt !== null && now >= hubEntranceReadyAt() + 125) clearHubEntrance()
}
function turningCurve(edge, seconds) {
  const a = edge.entry ? edge.port : edge.hub, b = edge.entry ? edge.hub : edge.port
  const dx = b.x - a.x, dy = b.y - a.y
  const tide = seconds * (.42 + edge.frequency * .065) + edge.phase
  const depth = edge.depth
  // Two smooth cubics share a wandering bend. Only the bend and its tangent drift;
  // the outer rim and the point hidden under the hub disk keep horizontal tangents.
  const slide = .49 + .073 * Math.sin(tide * .72) + .026 * Math.sin(tide * 1.26 + edge.phase)
  const progress = slide * slide * (3 - 2 * slide)
  const bow = depth * (.80 * Math.sin(tide) + .32 * Math.sin(tide * .59 + 1.8) + .13 * Math.sin(tide * 1.57 + edge.phase))
  const lateral = depth * (.35 * Math.sin(.69 * tide + .9) + .20 * Math.sin(1.22 * tide + edge.phase))
  const mx = a.x + dx * slide + lateral, my = a.y + dy * progress + bow
  const dxBend = dx * (.115 + .022 * Math.sin(tide * .84 + 1))
  const dyBend = dy * .235 + depth * .40 * Math.sin(tide * .79 + 1.7)
  const handle = dx * (.194 + .014 * Math.sin(tide * .54 + edge.phase))
  const c = edge.controls
  c[0] = a.x; c[1] = a.y
  c[2] = a.x + handle; c[3] = a.y
  c[4] = mx - dxBend; c[5] = my - dyBend
  c[6] = mx; c[7] = my
  c[8] = mx + dxBend; c[9] = my + dyBend
  c[10] = b.x - handle; c[11] = b.y
  c[12] = b.x; c[13] = b.y
  if (edge.link >= 1) return `M${a.x},${a.y} C${c[2]},${c[3]} ${c[4]},${c[5]} ${mx},${my} C${c[8]},${c[9]} ${c[10]},${c[11]} ${b.x},${b.y}`
  if (edge.link <= 0) return ''
  // Reveal a prefix from the moving node. Splitting the cubic keeps the tip on the final curve.
  const step = edge.entry ? 2 : -2
  let k = edge.entry ? 0 : 12
  let path = `M${c[k]},${c[k + 1]}`
  for (let remaining = edge.link * 2; remaining > 0; remaining -= 1, k += 3 * step) {
    const u = Math.min(1, remaining), v = 1 - u
    const part = axis => {
      const i = k + axis
      const p = c[i] * v + c[i + step] * u
      const q = c[i + step] * v + c[i + 2 * step] * u
      const r = c[i + 2 * step] * v + c[i + 3 * step] * u
      const pq = p * v + q * u
      return [p, pq, pq * v + (q * v + r * u) * u]
    }
    const x = part(0), y = part(1)
    path += ` C${x[0]},${y[0]} ${x[1]},${y[1]} ${x[2]},${y[2]}`
  }
  return path
}
// Extend the hub-to-slot ray past the plot until the whole node clears one side.
function arrivalOffset(cx, cy, cardRect, bounds, entry) {
  let dx = cx - hubMotion.centerX
  const dy = cy - hubMotion.centerY
  if (Math.abs(dx) + Math.abs(dy) < .01) dx = entry ? -1 : 1
  const left = cardRect.left - bounds.left, top = cardRect.top - bounds.top
  const gap = 8
  const toSide = dx > 0 ? (bounds.width - left + gap) / dx
    : dx < 0 ? (left + cardRect.width + gap) / -dx : Infinity
  const toEnd = dy > 0 ? (bounds.height - top + gap) / dy
    : dy < 0 ? (top + cardRect.height + gap) / -dy : Infinity
  const scale = Math.max(0, Math.min(toSide, toEnd))
  return { x: dx * scale, y: dy * scale }
}
function paintPort(edge, t, now, hubReady) {
  const beat = t * edge.frequency + edge.phase
  // One displacement drives the figure, label, reading and attachment. The touch target stays still.
  const blend = Math.exp(-Math.max(0, now - edge.relayoutAt) / 135)
  const timeline = portTimelineAt(edge.card, now)
  const presence = portStage(timeline, 0, .50)
  const travel = 1 - presence
  const x = edge.arrival.x * travel + edge.relayoutX * blend + edge.amplitude * (.54 * Math.sin(beat * .69 + edge.phase) + .18 * Math.sin(beat * 1.14))
  const y = edge.arrival.y * travel + edge.relayoutY * blend + edge.amplitude * (Math.sin(beat) + .22 * Math.sin(beat * 1.38 + edge.phase * .7))
  const shift = edge.offset
  edge.linkReadiness = hubReady ? portStage(timeline, .56, .93) : 0
  edge.traffic = hubReady ? portStage(timeline, .93, 1) : 0
  edge.liveTraffic = 0
  if (edge.presence !== presence) {
    edge.presence = presence
    edge.card.style.setProperty('--port-presence', presence)
    edge.light.style.setProperty('--port-presence', presence)
  }
  edge.driftX = x - edge.relayoutX * blend
  edge.driftY = y - edge.relayoutY * blend
  shift.x = Math.round(x * 100) / 100
  shift.y = Math.round(y * 100) / 100
  const transform = `translate(${shift.x}px, ${shift.y}px)`
  if (edge.transform !== transform) {
    edge.card.style.setProperty('--port-drift', transform)
    edge.transform = transform
  }
  edge.port.x = edge.x + shift.x
  edge.port.y = edge.y + shift.y
  edge.light.style.transform = `translate(${edge.port.x + edge.centerOffset}px, ${edge.port.y}px)`
}
function paintBranch(edge, t) {
  if (!edge.connected) return
  // A shared branch can open as soon as one of its matching routes is ready.
  let peerReadiness = edge.gatewayOnly ? 1 : 0
  for (const peer of edge.partners) peerReadiness = Math.max(peerReadiness, peer.linkReadiness)
  edge.link = Math.min(edge.linkReadiness, peerReadiness)
  const d = turningCurve(edge, t)
  if (edge.d !== d) {
    edge.d = d
    edge.wire.setAttribute('d', d)
    if (edge.livePort) {
      edge.livePort.setAttribute('cx', edge.port.x)
      edge.livePort.setAttribute('cy', edge.port.y)
    }
  }
}
function curveSample(edge, u, point, tangent = false) {
  const c = edge.controls, k = u <= .5 ? 0 : 6
  const t = k === 0 ? u * 2 : u * 2 - 1, s = 1 - t
  const h0 = s * s * s, h1 = 3 * s * s * t, h2 = 3 * s * t * t, h3 = t * t * t
  point.x = h0 * c[k] + h1 * c[k + 2] + h2 * c[k + 4] + h3 * c[k + 6]
  point.y = h0 * c[k + 1] + h1 * c[k + 3] + h2 * c[k + 5] + h3 * c[k + 7]
  if (tangent) {
    const dx = s * s * (c[k + 2] - c[k]) + 2 * s * t * (c[k + 4] - c[k + 2]) + t * t * (c[k + 6] - c[k + 4])
    const dy = s * s * (c[k + 3] - c[k + 1]) + 2 * s * t * (c[k + 5] - c[k + 3]) + t * t * (c[k + 7] - c[k + 5])
    point.angle = Math.atan2(dy, dx) * 180 / Math.PI
  }
  return point
}
// Each active edge is measured once per frame, even when requests share it. Every luminous stroke and tracer uses these exact same cubics.
function measureCurrent(edge) {
  const arc = edge.distances, point = edge.sample
  let lastX = edge.controls[0], lastY = edge.controls[1]
  for (let i = 1; i < arc.length; i++) {
    curveSample(edge, i / (arc.length - 1), point)
    arc[i] = arc[i - 1] + Math.hypot(point.x - lastX, point.y - lastY)
    lastX = point.x
    lastY = point.y
  }
  return arc[arc.length - 1]
}
function currentPosition(edge, distance, point, tangent = false) {
  const arc = edge.distances, steps = arc.length - 1
  let low = 1, high = steps
  while (low < high) {
    const middle = (low + high) >>> 1
    if (arc[middle] < distance) low = middle + 1
    else high = middle
  }
  const i = low, part = (distance - arc[i - 1]) / (arc[i] - arc[i - 1] || 1)
  return curveSample(edge, (i - 1 + part) / steps, point, tangent)
}
function routePosition(route, first, at, point, tangent = false) {
  const forward = route.returning ? route.length - at : at
  const edge = route.exit && forward > first ? route.exit : route.entry
  const along = edge === route.exit ? forward - first : forward
  const lane = route.lanes.get(edge) || 0
  currentPosition(edge, along, point, tangent || lane !== 0)
  if (lane) {
    const angle = point.angle * Math.PI / 180
    const offset = lane * Math.min(1, along / 18, (edge.length - along) / 18)
    point.x -= Math.sin(angle) * offset
    point.y += Math.cos(angle) * offset
  }
  if (tangent && route.returning) point.angle += 180
  return point
}

// The fronts are phase-spaced within one responding request. Each front's own wake is clipped at the entry.
const liveTrains = [
  { fronts: 2, gaps: [12], ribbon: 16 },
  { fronts: 3, gaps: [9, 25], ribbon: 27 },
  { fronts: 4, gaps: [7, 17, 31], ribbon: 42 },
]
const trainPhases = [0, .5, .25, .75]
const trainFadeMs = 480
function trainAppearance(route, rate, length) {
  const clock = route.clock
  const tier = rate == null ? 1 : rate < 40 ? 0 : rate < 78 ? 1 : 2
  const spec = liveTrains[tier]
  // Three banks of lights occupy quarter, half, quarter intervals. Preserve their physical clearance.
  const minGap = Math.min(52, Math.max(36, route.entry.amplitude * 8))
  const capacity = length >= minGap * 4 ? 4 : length >= minGap * 2 ? 2 : 1
  const count = Math.min(spec.fronts, capacity)
  const signature = `${tier}-${count}`
  let blend = clock.train
  if (!blend || blend.signature !== signature) {
    const levels = trainPhases.map((_, i) => Number(i < count))
    const gaps = [0, 1, 2].map((i) => spec.gaps[i] ?? 0)
    const tails = gaps.map((gap) => Number(gap > 0))
    const target = [...levels, ...tails, ...gaps, spec.ribbon]
    const from = blend ? blend.values.slice() : target
    blend = clock.train = { signature, target, from, values: from.slice(), started: blend ? clock.elapsed : clock.elapsed - trainFadeMs }
  }
  const t = Math.min(1, Math.max(0, (clock.elapsed - blend.started) / trainFadeMs))
  const eased = t * t * (3 - 2 * t)
  for (let i = 0; i < blend.values.length; i++) blend.values[i] = blend.from[i] + (blend.target[i] - blend.from[i]) * eased
  return { tier, count, values: blend.values }
}
function paintTrain(route, first, distance, length, rate) {
  const { tier, count, values } = trainAppearance(route, rate, length)
  const lead = routePosition(route, first, distance, route.headPoint)
  const originX = lead.x, originY = lead.y
  route.marker.setAttribute('transform', `translate(${originX} ${originY})`)
  if (route.marker.dataset.density !== String(tier)) route.marker.dataset.density = tier
  if (route.marker.dataset.fronts !== String(count)) route.marker.dataset.fronts = count
  for (let i = 0; i < route.clusters.length; i++) {
    const cluster = route.clusters[i], weight = values[i], visible = weight > .001
    if (cluster.visible !== visible) {
      cluster.group.style.display = visible ? '' : 'none'
      cluster.pool.style.display = cluster.group.style.display
      cluster.visible = visible
    }
    if (!visible) continue
    // Existing fronts keep their phases through a speed change. Only the new front's opacity changes.
    const at = i === 0 ? distance : (distance + length * trainPhases[i]) % length
    const head = routePosition(route, first, at, route.headPoint)
    const x = head.x, y = head.y
    cluster.group.setAttribute('transform', `translate(${x - originX} ${y - originY})`)
    const portFade = Math.min(1, Math.max(0, Math.min(at, length - at) / 6))
    let poolShare = 1
    if (lensStudy) {
      // Transfer the broad reflection onto the receiving glass. The head remains visible.
      const clearance = Math.min(at, Math.max(0, Math.abs(at - (route.returning ? length - first : first)) - route.hubRadius), length - at)
      poolShare = .16 + .84 * Math.min(1, clearance / route.portReach)
      cluster.light.x = x
      cluster.light.y = y
      cluster.light.strength = weight * portFade * route.emphasis
    }
    const opacity = (weight * portFade).toFixed(3)
    cluster.group.setAttribute('opacity', opacity)
    cluster.pool.setAttribute('transform', `translate(${x} ${y})`)
    cluster.pool.setAttribute('opacity', (weight * portFade * poolShare).toFixed(3))
    for (let j = 0; j < cluster.particles.length; j++) {
      const particle = cluster.particles[j], intensity = values[4 + j], behind = values[7 + j]
      const present = intensity > .001 && at >= behind
      const display = present ? '' : 'none'
      if (particle.style.display !== display) particle.style.display = display
      if (present) {
        const point = routePosition(route, first, at - behind, route.trailPoint)
        particle.setAttribute('transform', `translate(${point.x - x} ${point.y - y})`)
        particle.setAttribute('opacity', ((.9 - j * .2) * intensity * Math.min(1, (at - behind) / 4)).toFixed(3))
      }
    }
    const reach = Math.min(at, values[10])
    let wake = 'M0 0'
    for (let j = 1; j <= 8; j++) {
      const point = routePosition(route, first, at - reach * j / 8, route.trailPoint)
      wake += `L${point.x - x},${point.y - y}`
    }
    cluster.ribbon.setAttribute('d', wake)
  }
}
function advanceFlow(route, dt, visualDt) {
  const { clock, entry, exit, returning, replay } = route
  clock.elapsed += dt
  clock.visualElapsed += visualDt
  const rate = returning && !replay ? observedModelRate(route) : null
  const first = entry.length, length = first + (exit?.length || 0)
  route.length = length
  if (!length) return rate
  if (route.phase === 'attempt_done') clock.fraction = 1
  else if (replay) clock.fraction = Math.min(1, clock.elapsed / replayStepMs)
  else if (returning) {
    const speed = baseCurrentSpeed * (rate == null ? 1 : Math.min(1.9, Math.max(.55, rate / 52)))
    const previous = clock.speed ?? speed, blend = -Math.expm1(-visualDt / 250)
    const travel = visualDt / 1000 * speed + (previous - speed) * .25 * blend
    clock.speed = previous + (speed - previous) * blend
    clock.fraction = (clock.fraction + travel / length) % 1
  } else {
    // An attempt is a single dispatch. Hold at the receiving port until the next event.
    clock.fraction = Math.min(1, clock.visualElapsed / Math.min(4200, Math.max(1050, length / .14)))
  }
  const at = clock.fraction * length
  if (route.clusters) paintTrain(route, first, at, length, rate)
  else {
    const point = routePosition(route, first, at, route.headPoint, true)
    route.marker.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${point.angle})`)
    route.pool.setAttribute('transform', `translate(${point.x} ${point.y})`)
    route.marker.classList.toggle('at-port', clock.fraction === 1)
    route.lamp.x = point.x
    route.lamp.y = point.y
    route.lamp.strength = route.emphasis * (clock.fraction === 1 ? .28 : .82)
  }
  return rate
}
function paintCurrent(now) {
  flowFrame = 0
  const running = routeClockRuns() && $('chart').dataset.motion === 'on'
  const floating = running && Boolean(hubMotion.point)
  const dt = floating && bankClock.previousFrame !== null ? Math.max(0, now - bankClock.previousFrame) : 0
  // Preserve phase when changing speed while keeping sample/replay time on the real clock.
  const sample = Math.min(80, dt)
  const acceleration = -Math.expm1(-sample / 160)
  const visualDt = sample * state.motionScale + (bankClock.scale - state.motionScale) * 160 * acceleration
  bankClock.scale += (state.motionScale - bankClock.scale) * acceleration
  const mood = moodMotion[$('chart').dataset.mood] || moodMotion.idle
  bankClock.elapsed += smoothDrift(visualDt, mood.drift)
  bankClock.previousFrame = floating ? now : null
  const seconds = bankClock.elapsed / 1000
  const hubReady = now >= hubEntranceReadyAt()
  paintHub(seconds, now)
  for (const edge of wireEdges) paintPort(edge, seconds, now, hubReady)
  for (const edge of wireEdges) {
    paintBranch(edge, seconds)
    if (edge.distances) edge.length = measureCurrent(edge)
  }
  const replying = []
  for (const route of paintedFlows) {
    // The request clock starts once the two endpoints and their branches are ready.
    const connection = Math.min(route.clientEdge.traffic, route.providerEdge?.traffic ?? 1)
    if (route.connection !== connection) {
      route.connection = connection
      for (const layer of [route.marker, route.lightLayer]) layer.style.opacity = connection * Number(layer.getAttribute('opacity'))
    }
    if (connection === 0) continue
    route.rate = advanceFlow(route, dt, visualDt)
    if (!route.replay && route.returning && flowInFocus(route)) {
      replying.push(route)
      route.clientEdge.liveTraffic = Math.max(route.clientEdge.liveTraffic, connection)
      if (route.providerEdge) route.providerEdge.liveTraffic = Math.max(route.providerEdge.liveTraffic, connection)
    }
  }
  for (const edge of wireEdges) {
    if (edge.livePort && edge.livePortOpacity !== edge.liveTraffic) {
      edge.livePort.style.opacity = edge.liveTraffic
      edge.livePortOpacity = edge.liveTraffic
    }
  }
  const rates = replying.map(route => route.rate).filter(Number.isFinite)
  const rate = rates.length ? Math.max(...rates) : null
  showFlowRate(replying.length === 1 ? replying[0] : null)
  renderModelReadings()
  setFlightRate(rate)
  if (hubMotion.point) {
    paintOrbit(hubReady ? visualDt : 0, replying.length > 0, rate)
    lensStudy?.paint(orbitClock.angle, hubMotion, wireEdges, paintedFlows, state.theme, visualDt, reducedMotion.matches)
  }
  if (floating) flowFrame = requestAnimationFrame(paintCurrent)
}
function frontCurrents(plot, size) {
  let front = $('current-overlay')
  if (!front) {
    front = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    front.id = 'current-overlay'
    front.setAttribute('aria-hidden', 'true')
    plot.append(front)
  }
  front.setAttribute('viewBox', size)
  return front
}
function drawWires() {
  const svg = $('wires'), plot = $('plot'), bounds = plot.getBoundingClientRect()
  const current = playbackStep(), live = liveFlows(), record = inspectedRoute()
  const replay = Boolean(current), flows = visibleFlows(live)
  const keys = flows.map(flowClockKey)
  const retained = new Set(replay ? [...keys, ...live.map(flowClockKey)] : keys)
  for (const key of flowClocks.keys()) if (!retained.has(key)) flowClocks.delete(key)
  cancelAnimationFrame(flowFrame)
  wireEdges = []
  paintedFlows = []
  hubMotion.point = null
  if (!bounds.width || !bounds.height || !svg.getBoundingClientRect().width) {
    svg.replaceChildren()
    $('current-overlay')?.replaceChildren()
    $('node-lights').replaceChildren()
    nodeLights.clear()
    bankClock.previousFrame = null
    paintCurrent(performance.now())
    return
  }
  // Read layout in one pass. All frame updates below use this baseline and a shared mathematical displacement.
  const cards = [...plot.querySelectorAll('.node-card')]
  const rects = cards.map((card) => card.querySelector('.node-symbol').getBoundingClientRect())
  const slots = cards.map(card => card.getBoundingClientRect())
  const gate = $('gateway'), bird = gate.querySelector('.hub-visual').getBoundingClientRect()
  const hub = { x: bird.left + bird.width * .5 - bounds.left, y: bird.top + bird.height * .5 - bounds.top }
  hubMotion.gate = gate
  hubMotion.point = hub
  hubMotion.centerX = hub.x - hubMotion.x
  hubMotion.centerY = hub.y - hubMotion.y
  hubMotion.range = Math.min(1.18, Math.max(.71, bird.width / 98))
  hubMotion.light = lightForNode('gateway', bird.width, false, !replay && live.some(f => f.phase === 'responding'))
  lensStudy?.layout(plot, bounds, bird, cards, rects)
  const rows = ledger(), pairs = paired(rows), links = relatedPairs(pairs)
  const values = cards.map((card) => totalRows(rows.filter((row) => row[card.dataset.role] === card.dataset.node)))
  const max = Math.max(1, ...values.map((value) => value.tokens))
  const gradients = [], branchLights = [], edges = [], overlays = [], seams = []
  const geometry = new Map(), departingRoutes = []
  const compact = bounds.width < 660
  cards.forEach((card, i) => {
    const rect = rects[i]
    if (!rect.width || !rect.height) return
    const id = card.dataset.node, role = card.dataset.role, entry = role === 'client', val = values[i]
    const offset = lastPortOffset.get(card) || { x: 0, y: 0 }
    lastPortOffset.set(card, offset)
    const radius = Math.max(0, rect.width / 2 - .74)
    const x = rect.left + rect.width / 2 - bounds.left - offset.x + (entry ? radius : -radius)
    const y = rect.top + rect.height / 2 - bounds.top - offset.y
    const previous = lastPortGeometry.get(card)
    const order = endpointOrder.indexOf(id)
    const moved = previous && (previous.x !== x || previous.y !== y)
    // A previous slot only describes a meaningful move in the same coordinate space.
    const animate = routeClockRuns() && previous?.plotWidth === bounds.width && previous?.plotHeight === bounds.height
    const relayoutX = animate && previous ? (moved ? previous.port.x - x - previous.driftX : previous.relayoutX) : 0
    const relayoutY = animate && previous ? (moved ? previous.port.y - y - previous.driftY : previous.relayoutY) : 0
    const relayoutAt = moved ? performance.now() : previous?.relayoutAt ?? 0
    const edge = { plotWidth: bounds.width, plotHeight: bounds.height, relayoutX, relayoutY, relayoutAt, driftX: previous?.driftX || 0, driftY: previous?.driftY || 0, id, card, entry, hub, x, y, port: { x, y }, offset,
      controls: new Float64Array(14), sample: { x, y },
      arrival: arrivalOffset(x + (entry ? -radius : radius), y, slots[i], bounds, entry),
      depth: Math.min(25, Math.max(8, Math.abs(hub.x - x) * .073)),
      phase: order * 2.4, frequency: 1.08 + (order % 4) * .13, amplitude: Math.min(6.2, Math.max(3.0, rect.width * .097)) }
    lastPortGeometry.set(card, edge)
    geometry.set(id, edge)
    wireEdges.push(edge)
    card.toggleAttribute('data-channel-port', id === $('chart').dataset.channel)
    card.toggleAttribute('data-entry-port', id === $('chart').dataset.entry)
    const recordEdge = record?.nodes.has(id)
    const focused = record ? recordEdge : !state.focus || links.some((pair) => pair[role] === id)
    const playbackEdge = current && (entry ? record?.client === id : current.provider === id)
    const activeHere = !current && live.filter(f => flowInFocus(f) && (entry ? f.client : f.provider) === id)
    const liveEdge = activeHere && activeHere.some(f => f.phase === 'responding')
    edge.centerOffset = entry ? -radius : radius
    edge.light = lightForNode(id, rect.width, !focused || (replay && !playbackEdge), Boolean(focused && liveEdge))
    const retiring = card.inert && previous
    edge.connected = retiring ? previous.connected : card.hasAttribute('data-wired')
    edge.partners = new Set()
    edge.gatewayOnly = retiring && previous.gatewayOnly
    if (!edge.connected) return
    if (retiring) {
      for (const partner of previous.partners) {
        departingRoutes.push(entry ? [id, partner.id] : [partner.id, id])
      }
    }
    const opacity = !focused || (current && !playbackEdge) ? '.16' : '.87'
    const width = retiring ? previous.width : val.known ? 2.7 + 3.9 * val.tokens / max : 2.8
    edge.width = width
    edge.metered = retiring ? previous.metered : Boolean(val.known)
    const dashed = !edge.metered ? ' stroke-dasharray="5 8"' : ''
    const color = nodeAccent(id), curve = `#branch-${id}`
    const innerColor = entry ? 'var(--confluence-in)' : 'var(--confluence-out)'
    gradients.push(`<linearGradient id="wire-${id}" gradientUnits="userSpaceOnUse" x1="${x}" y1="${y}" x2="${hub.x}" y2="${hub.y}"><stop stop-color="${color}" stop-opacity=".96"/><stop offset=".32" stop-color="${color}" stop-opacity=".83"/><stop offset=".73" stop-color="${innerColor}" stop-opacity=".94"/><stop offset="1" stop-color="${innerColor}" stop-opacity=".78"/></linearGradient>`)
    const signalLight = liveEdge && (focused || record)
    const waitingEdge = lensStudy && focused && activeHere && activeHere.some(f => f.phase === 'attempt')
    if (signalLight) {
      gradients.push(`<linearGradient id="light-${id}" gradientUnits="userSpaceOnUse" x1="${x}" y1="${y}" x2="${hub.x}" y2="${hub.y}"><stop stop-color="${color}"/><stop offset=".52" stop-color="var(--river-active-color)"/><stop offset="1" stop-color="var(--river-active-tip)"/></linearGradient>`)
    }
    const glow = signalLight ? `url(#light-${id})` : color
    const cast = playbackEdge ? 'var(--gold)' : recordEdge ? 'var(--record-ink)' : signalLight ? glow : `url(#wire-${id})`
    const spread = lensStudy ? (compact ? 7 : 11) : (compact ? 16 : 25)
    // Draw all broad reflections first, so overlapping light also tints the surface behind adjacent branches.
    branchLights.push(`<use data-presence="${id}" class="river-reflection${signalLight ? ' responding-reflection' : ''}${playbackEdge ? ' replay-reflection' : ''}" href="${curve}" stroke="${cast}" stroke-width="${width + spread}" opacity="${focused && (!current || playbackEdge) ? 1 : .22}"/>`)
    edges.push(`<g class="route-edge${signalLight ? ' responding-edge' : waitingEdge ? ' waiting-edge' : ''}" data-edge="${id}" data-presence="${id}" opacity="${opacity}" fill="none" stroke-linecap="round"><use class="river-shadow" href="${curve}" stroke-width="${width + 1.7}"/><use class="river-glow" href="${curve}" stroke="${glow}" stroke-width="${width + (signalLight ? 5.5 : 4)}"/><g stroke="url(#wire-${id})" stroke-width="${width}"><path id="branch-${id}" class="meter-wire"${dashed}/></g></g>`)
    seams.push(`<use data-presence="${id}" class="current-thread${signalLight ? ' responding-thread' : ''}" href="${curve}" stroke="${glow}" opacity="${signalLight ? '.95' : focused ? '.72' : '.12'}"/>`)
    if (recordEdge) overlays.push(`<g class="record-wire${record.attempt === id ? ' active-attempt' : ''}" data-record-edge="${id}"><use href="${curve}"/></g>`)
    if (playbackEdge) overlays.push(`<g class="replay-wire"><use href="${curve}"/></g>`)
    else if (liveEdge && (focused || record)) seams.push(`<circle class="live-port" data-presence="${id}" data-port="${id}" r="2.3"/>`)
  })
  function connectRoute(clientId, providerId) {
    const client = geometry.get(clientId)
    if (!client?.connected) return
    if (!providerId) {
      client.gatewayOnly = true
      return
    }
    const provider = geometry.get(providerId)
    if (!provider?.connected) return
    client.partners.add(provider)
    provider.partners.add(client)
  }
  for (const pair of [...pairs, ...live, ...flows]) connectRoute(pair.client, pair.provider)
  if (record) for (const provider of record.nodes) {
    if (provider && provider !== record.client) connectRoute(record.client, provider)
  }
  for (const [client, provider] of departingRoutes) connectRoute(client, provider)
  const size = `0 0 ${bounds.width} ${bounds.height}`
  for (const [id, light] of nodeLights) {
    if (id !== 'gateway' && !geometry.has(id)) {
      light.remove()
      nodeLights.delete(id)
    }
  }
  svg.setAttribute('viewBox', size)

  const front = frontCurrents(plot, size)
  const travellingLights = []
  const usedEdges = new Map()
  const tracerSizes = [2.45, 1.86, 1.38], fronts = [3.1, 2.9, 2.75, 2.65]
  const tracers = tracerSizes.map((r, i) => `<g class="current-tracer" opacity="${.90 - i * .20}"><circle class="tracer-bloom" r="${r * 2.3}"/><circle r="${r}"/></g>`).join('')
  const responseMark = fronts.map(r => `<g class="current-cluster"><path class="current-ribbon"/>${tracers}<circle class="current-halo" r="${r * 3}"/><circle class="current-glass" r="${r * 1.45}"/><circle class="current-core" r="${r}"/></g>`).join('')
  const arrowMark = '<circle class="current-halo" r="9"/><path class="current-tail" d="M-22 0 Q-8 -2 0 0 Q-8 2 -22 0Z" fill="currentColor"/><path class="packet-head" d="M-5 -3.5 4 0 -5 3.5 -2 0Z" fill="currentColor"/><circle class="port-bead" r="3" fill="currentColor"/>'
  seams.push('<defs><radialGradient id="current-bloom"><stop stop-color="var(--current-color)" stop-opacity=".8"/><stop offset=".37" stop-color="var(--current-color)" stop-opacity=".45"/><stop offset="1" stop-color="var(--current-color)" stop-opacity="0"/></radialGradient></defs>')
  flows.forEach((flow, i) => {
    const client = geometry.get(flow.client), provider = geometry.get(flow.provider)
    if (!client?.connected || client.card.inert || (flow.provider && (!provider?.connected || provider.card.inert))) return
    const entry = flow.fromHub ? provider : client, exit = flow.fromHub ? null : provider
    if (!entry) return
    const returning = flow.phase === 'responding', train = returning && !replay
    const key = keys[i]
    if (!flowClocks.has(key)) flowClocks.set(key, { elapsed: 0, visualElapsed: 0, fraction: train ? (.16 + i * .29) % 1 : 0, speed: null })
    const emphasis = flowInFocus(flow) ? 1 : .13
    const route = { ...flow, entry, exit, clientEdge: client, providerEdge: provider, returning, key, clock: flowClocks.get(key), lanes: new Map(), emphasis,
      hubRadius: bird.width / 2, portReach: Math.max(18, Math.abs(entry.centerOffset)), headPoint: { x: 0, y: 0 }, trailPoint: { x: 0, y: 0 } }
    paintedFlows.push(route)
    for (const edge of [entry, exit].filter(Boolean)) {
      if (!usedEdges.has(edge)) usedEdges.set(edge, [])
      usedEdges.get(edge).push(route)
    }
    const direction = returning ? 'return' : 'send'
    const cls = replay ? 'current-replay' : train ? 'live-pulse' : 'dispatch-pulse'
    seams.push(`<g class="current-marker ${cls}" data-flow="${key}" data-request="${flow.id}" data-direction="${direction}" opacity="${emphasis}">${train ? responseMark : arrowMark}</g>`)
    travellingLights.push(`<g class="travelling-light" data-flow="${key}" opacity="${emphasis / Math.sqrt(flows.length)}">${(train ? fronts : [3.3]).map(r => `<g class="light-pool${!train ? ' dispatch-pool' : ''}"><circle class="pool-far" r="${r * (compact ? 14 : 21)}"/><circle class="pool-near" r="${r * (compact ? 7.5 : 10.2)}"/></g>`).join('')}</g>`)
  })
  for (const [edge, routes] of usedEdges) {
    edge.distances = new Float64Array(57)
    routes.forEach((route, i) => route.lanes.set(edge, (i - (routes.length - 1) / 2) * (compact ? 5 : 8)))
  }
  const reflectionRadius = lensStudy ? 4 : compact ? 5.3 : 8.4
  const bleed = lensStudy ? 48 : 0
  const poolColor = replay ? 'var(--gold)' : 'var(--cast-color)'
  const stops = [[0, .96], [.31, .78], [.62, .37], [.87, .085], [1, 0]]
  const poolGradient = [['pool-paint', poolColor], ['dispatch-paint', 'var(--gold)']].map(([id, color]) =>
    `<radialGradient id="${id}">${stops.map(([offset, alpha]) => `<stop offset="${offset}" stop-color="${color}" stop-opacity="${alpha}"/>`).join('')}</radialGradient>`).join('')
  // A single soft pass for the whole network; moving pools use radial paints and need no blur filter.
  svg.innerHTML = `<defs>${gradients.join('')}<filter id="river-diffusion" filterUnits="userSpaceOnUse" x="${-bleed}" y="${-bleed}" width="${bounds.width + 2 * bleed}" height="${bounds.height + 2 * bleed}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${reflectionRadius}"/></filter>${poolGradient}</defs><g class="river-reflections" fill="none" stroke-linecap="round" filter="url(#river-diffusion)">${branchLights.join('')}</g>${travellingLights.join('')}${edges.join('')}${overlays.join('')}`
  front.innerHTML = seams.join('')
  for (const edge of wireEdges) {
    edge.wire = $(`branch-${edge.id}`)
    edge.livePort = front.querySelector(`[data-port="${edge.id}"]`)
  }
  for (const route of paintedFlows) {
    const selector = `[data-flow="${route.key}"]`
    route.marker = front.querySelector(selector)
    route.lightLayer = svg.querySelector(selector)
    const pools = route.lightLayer.querySelectorAll('.light-pool')
    if (!route.returning || replay) {
      route.pool = pools[0]
      route.lamp = { warm: true, strength: 0, x: 0, y: 0 }
    } else route.clusters = [...route.marker.querySelectorAll('.current-cluster')].map((group, index) => ({
      group, pool: pools[index], light: lensStudy ? { x: 0, y: 0, strength: 0 } : null, particles: [...group.querySelectorAll('.current-tracer')], ribbon: group.querySelector('.current-ribbon'),
    }))
  }
  paintCurrent(performance.now())
}
function filteredIds(holdOpenRequest = false) {
  const recent = traceIds[state.scene]
  const opened = holdOpenRequest && inlineRouteLayout && state.focus && state.inspect === 'record' && traces[state.selected]
  const candidates = opened && !recent.includes(state.selected) ? [...recent, state.selected] : recent
  return candidates.filter((id) => {
    const item = traces[id]
    if (!inPeriod(traceTime(item))) return false
    return (
      !state.focus ||
      state.focus === 'gateway' ||
      [item.client, item.target, ...item.tries.map((t) => t.target)].includes(state.focus)
    )
  })
}
function traceStatus(item) {
  return state.scene === 'offline' && item.status === 'active' ? 'stale' : item.status
}
function emptyCard(title, text) {
  return `<div class="list-empty">${icon('branch')}<h3>${title}</h3><p>${text}</p></div>`
}
function renderTraces() {
  const ids = filteredIds(true), active = new Map(liveFlows().map(flow => [flow.id, flow]))
  if (!ids.includes(state.selected)) {
    state.selected = ids[0] || null
    state.attempt = null
  }
  const requestRows = ids.map((id) => {
    const item = traces[id],
      status = traceStatus(item)
    const duration =
      item.duration === null
        ? status === 'active'
          ? item.phase === 'attempt' ? '待首内容' : '正在应答'
          : status === 'stale'
            ? '终态未知'
            : '总耗时未记录'
        : `${item.duration.toFixed(2)} s`
    const activeFlow = active.get(id)
    const back = activeFlow?.phase === 'responding'
    const arrow = back ? '<b aria-label="回传至客户端">←</b>' : '<b aria-label="发往渠道">→</b>'
    const routeLabel = lensStudy
      ? `<img src="${glyphSrc(nodes[item.client].file)}" alt="">${nameOf(item.client)} ${arrow} <img src="${glyphSrc(nodes[item.target].file)}" alt="">${nameOf(item.target)}`
      : `<i style="--node-color:${nodeAccent(item.client)}" aria-hidden="true"></i>${nameOf(item.client)} ${arrow} ${nameOf(item.target)}`
    return `<button type="button" class="request" data-record="${id}" aria-pressed="${state.inspect === 'record' && state.selected === id}" aria-controls="inspector"><time class="time" title="${item.date || fixtureDay} ${item.time}">${item.date ? item.date.slice(5).replace('-', '.') + ' ' + item.time.slice(0, 5) : item.time}</time><span class="request-route">${routeLabel}</span><span class="request-model">${item.model || '模型未记录'}</span><span class="request-duration">${duration}</span><span class="status ${status}"${activeFlow ? ` data-phase="${activeFlow.phase}"` : ''}>${activeFlow ? directionLabel(activeFlow) : statusLabels[status]}</span>${icon('arrow')}</button>`
  })
  const empty = emptyCard(
    '没有保留的请求记录',
    state.focus ? '当前节点没有对应的近期跟踪。' : '有近期跟踪时，可以在这里查看路由尝试。',
  )
  if (window.vaneRouteDetail?.renderRequests) window.vaneRouteDetail.renderRequests(ids, requestRows, empty)
  else $('requests').innerHTML = ids.length ? requestRows.join('') : empty
  $('trace-note').textContent =
    state.scene === 'offline' && state.period.live
      ? '实时连接已断开。这里保留 17:42:10 的最近快照。'
      : ''
}
function renderLedgerView() {
  const paths = state.ledgerView === 'paths' && !$('plot').hidden && !(inlineRouteLayout && state.inspect !== 'overview')
  $('requests').hidden = paths
  $('mobile-map').hidden = !paths
  const dock = $('history')
  const title = paths ? '路径明细' : '最近请求'
  const related = state.focus && (inlineRouteLayout || (portraitDock() && state.inspect === 'node' && state.relatedOpen))
  dock.setAttribute('aria-label', related ? `${nameOf(state.focus)} · 相关请求` : title)
  dock.dataset.view = paths ? 'paths' : 'recent'
  dock.querySelector('.panel-head').hidden = $('plot').hidden
  if (paths) {
    $('trace-note').textContent = `${state.period.label} · 各路径已计量的非缓存输入与输出`
  }
  $('trace-note').hidden = !$('trace-note').textContent
  dock.querySelectorAll('[data-ledger]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ledger === dock.dataset.view)))
}
function contextPane(prompt) {
  if (!prompt) return ''
  const share = Math.round(prompt.tokens / prompt.window * 100)
  const parts = [...prompt.parts, ['剩余空间', Math.max(0, prompt.window - prompt.tokens), 'neutral']]
  const segments = parts.map(([label, count, color]) => `<i style="flex:${count};background:var(--${color})" title="${label} ${number(count)}"></i>`).join('')
  const legend = parts.map(([label, count, color]) => `<span style="--part:var(--${color})">${label} <b>${(count / 1000).toFixed(1)}K</b></span>`).join('')
  return `<section class="context-pane"><div class="context-title"><strong>${share}%</strong><span>${Math.round(prompt.tokens / 1000)}K / ${prompt.window / 1000}K · 总量${prompt.counted ? '已计数' : '估算'}</span></div><div class="context-strip" aria-hidden="true">${segments}</div><div class="context-legend" aria-label="分类估算与剩余空间">${legend}</div><small class="context-item">分类为估算 · 最大项 ${prompt.largest}</small></section>`
}
function renderDetail() {
  if (window.vaneRouteDetail && traces[state.selected]) return window.vaneRouteDetail.render(traces[state.selected])
  const item = traces[state.selected]
  if (!item) {
    $('detail-meta').textContent = ''
    $('trace-detail').innerHTML = emptyCard('等待可查看的请求', '选中一条留存记录后，查看模型、尝试和耗时。')
    return
  }
  const compact = portraitDock()
  const status = traceStatus(item),
    current = playbackStep()
  const active = liveFlows().find(flow => flow.id === state.selected)
  $('detail-meta').innerHTML =
    `<span class="status ${status}">${active ? directionLabel(active) : statusLabels[status]}</span> · <span class="mono">${item.time}</span>`
  const model = `<div class="model-pair"><div><small>客户端请求模型</small><code>${item.model || '未记录'}</code></div>${icon('arrow')}<div><small>厂商回报模型</small><code>${item.served || (status === 'active' ? '转发中，尚未确认' : '未记录')}</code></div></div>`
  const completed = ['ok', 'fallback', 'failure', 'retry'].includes(status) && item.tries.length > 0
  const replayControls = current
    ? `<div class="replay-ctl"><span class="replay-state" title="${current.label}">回放 ${state.playback.index + 1}/${state.playback.steps.length}${compact ? '' : ` · ${current.label}`}</span><button type="button" class="text-button" data-replay="next">${state.playback.index + 1 === state.playback.steps.length ? '结束' : '下一步'}</button><button type="button" class="text-button" data-replay="stop">停止</button></div>`
    : completed
      ? `<div class="replay-ctl"><button type="button" class="text-button" data-replay="start" title="按留存事件顺序压缩回放">回放这条路径</button></div>`
      : ''
  const attemptIndex = current
    ? current.attempt
    : Math.min(state.attempt ?? Math.max(0, item.tries.length - 1), item.tries.length - 1)
  const timingAttempt = item.tries[attemptIndex]
  const steps = item.tries.length
    ? item.tries
        .map((attempt, i) => {
          const activeHere = current && current.attempt === i
          const explained = status === 'stale' ? '上次记录正在转发，终态待同步' : attempt.result
          const isFuture = current && (i > current.attempt || (activeHere && !current.terminal))
          const text = isFuture ? (activeHere ? '已发往上游' : '等待回放') : explained
          const tone = isFuture ? 'active' : attempt.state
          const timeButton =
            item.tries.length > 1
              ? `<button type="button" class="try-time" data-attempt="${i}" aria-label="查看尝试 ${i + 1} 的耗时" aria-pressed="${i === attemptIndex}" ${current ? 'disabled' : ''}>尝试 ${i + 1}</button>`
              : `<small>尝试 ${i + 1}</small>`
          const stepMark = lensStudy ? `<img src="${glyphSrc(nodes[attempt.target].file)}" alt="">` : ''
          return `<li class="step ${tone}${activeHere ? ' playing' : ''}"><i aria-hidden="true">${stepMark}</i><span><strong>${nameOf(attempt.target)}${attempt.seat ? ` · ${attempt.seat}` : ''}</strong> · 发往 <span class="mono">${attempt.upstream}</span><br>${text}</span>${timeButton}</li>`
        })
        .join('')
    : '<li class="step"><i aria-hidden="true"></i><span><strong>尝试过程未留存</strong><br>可见归属渠道，无法还原切换原因或发往上游的模型。</span></li>'
  const total = item.duration === null ? '未记录' : `${item.duration.toFixed(2)} s`
  const ttft = item.ttft === null ? '未记录' : `${item.ttft.toFixed(2)} s`
  const net = timingAttempt?.net
  const timingLabel = net
    ? `尝试 ${attemptIndex + 1} · ${nameOf(timingAttempt.target)}${timingAttempt.seat ? ` · ${timingAttempt.seat}` : ''}`
    : '分段耗时'
  const attemptNote = net
    ? `从本次尝试起计 ${millis(timingAttempt.ms)} · 首内容 ${timingAttempt.first == null ? '未记录' : millis(timingAttempt.first)}`
    : ''
  const timing = net
    ? `<div class="timing-bar" role="img" aria-label="尝试 ${attemptIndex + 1} 分段耗时，网关 ${millis(net[0])}、网络 ${millis(net[1])}、供应商 ${millis(net[2])}">${net.map((ms, i) => `<i class="sw-${['gateway', 'network', 'provider'][i]}" style="flex:${ms}"></i>`).join('')}</div><div class="timing-legend">${['网关', '网络', '供应商'].map((label, i) => `<span><i class="sw-${['gateway', 'network', 'provider'][i]}"></i>${label} ${millis(net[i])}</span>`).join('')}</div>`
    : `<p class="timing-unknown">${status === 'active' ? '转发中，等待终态计时。' : status === 'stale' ? '连接中断，最后一帧没有完整计时。' : '分段计时未留存。'}</p>`
  let usage = '<span>请求 Token <b>未记录</b></span><span>缓存命中 <b>未知</b></span>'
  if (item.usage?.length) {
    const measured = item.usage.reduce(
      (a, u) => ({
        input: a.input + u.input,
        output: a.output + u.output,
        read: a.read + u.read,
        write: a.write + u.write,
      }),
      { input: 0, output: 0, read: 0, write: 0 },
    )
    const prompt = measured.input + measured.read + measured.write,
      all = prompt + measured.output
    const cache = prompt ? `${((measured.read / prompt) * 100).toFixed(2)}%` : '未知'
    usage = `<span title="非缓存输入 ${number(measured.input)} + 输出 ${number(measured.output)} + 缓存读 ${number(measured.read)} + 缓存写 ${number(measured.write)}。汇总已报告的用量。">已报告 Token（含缓存） <b>${number(all)}</b></span><span title="缓存读 ÷（非缓存输入 + 缓存读 + 缓存写），仅计有分项的记录。">缓存命中 <b>${cache}</b></span>`
  }
  const view = !compact && state.detailView === 'model' ? 'timing' : state.detailView
  const tabs = compact ? [['route', '路由过程'], ['model', '模型与用量'], ['timing', '分段耗时']]
    : [['route', '路由过程'], ['timing', '模型与耗时']]
  if (item.prompt) tabs.push(['context', '上下文'])
  const toolbar = `<div class="detail-switch${item.prompt ? ' has-context' : ''}" role="group" aria-label="请求详情">${tabs.map(([id, label]) => `<button type="button" data-detail-view="${id}" aria-pressed="${view === id}">${label}</button>`).join('')}</div>`
  const measures = `<div class="route-metrics"><span title="从客户端请求开始至最终结束。">请求总时长 <b>${total}</b></span><span title="从客户端请求起至首次内容，包括推理或工具输出。">请求起至首内容 <b>${ttft}</b></span>${usage}</div>`
  const times = `<section class="timing"><div class="timing-head"><h3>${timingLabel}</h3><span>${attemptNote}</span></div>${timing}</section>`
  const chooseAttempt = item.tries.length > 1 ? `<div class="timing-switch">${item.tries.map((t, i) => `<button class="try-time" type="button" data-timing-attempt="${i}" aria-pressed="${attemptIndex === i}" ${current ? 'disabled' : ''}>尝试 ${i + 1} · ${nameOf(t.target)}${t.seat ? ` · ${t.seat}` : ''}</button>`).join('')}</div>` : ''
  const lastView = $('trace-detail').querySelector('.detail-body')?.dataset.view
  $('trace-detail').innerHTML = `${toolbar}<div class="detail-body" data-view="${view}"><div class="route-pane"><div class="replay-head"><span class="order">${item.order}</span>${replayControls}</div><ol class="steps">${steps}</ol></div><div class="timing-pane">${model}${measures}${chooseAttempt}${times}</div>${contextPane(item.prompt)}</div>`
  if (compact && lastView && lastView !== view && state.motion && !reducedMotion.matches) {
    $('trace-detail').querySelector('.detail-body').animate([{ opacity: .35 }, { opacity: 1 }], { duration: 160 })
  }
}
function applyTheme() {
  document.documentElement.dataset.theme = state.theme = resolveTheme(state.themeMode)
  $('theme').innerHTML = icon({ system: 'system', light: 'sun', dark: 'moon' }[state.themeMode])
  $('theme').setAttribute('aria-label', `本页主题（${themeNames[state.themeMode]}）`)
  for (const button of $('theme-picker').querySelectorAll('[data-theme-choice]')) {
    button.setAttribute('aria-pressed', String(button.dataset.themeChoice === state.themeMode))
  }
  if (lensStudy && hubMotion.point && !flowFrame) drawWires()
}
// Keep the outgoing panel out of layout and hit testing while its surface fades.
let inspectedKey = '', detailAnimation
function animateInspector(key, departing) {
  const previous = inspectedKey
  const panel = $('inspector'), surface = panel.firstElementChild
  const moving = state.motion && !document.hidden && !reducedMotion.matches
  if (key === inspectedKey && moving) return
  inspectedKey = key
  detailAnimation?.cancel()
  panel.removeAttribute('data-leaving')
  if (!moving) return
  if (portraitDock()) {
    // CSS crossfades the two persistent reading surfaces. Only a change within
    // an already visible detail needs its own content transition.
    if (previous && key) detailAnimation = surface.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 170 })
    return
  }
  if (!key && !departing) return
  if (departing) {
    for (const [prop, value] of Object.entries({ left: departing.left, top: departing.top, width: departing.width, height: departing.height })) {
      panel.style.setProperty(`--exit-${prop}`, `${value}px`)
    }
    panel.dataset.leaving = ''
  }
  const below = matchMedia('(max-aspect-ratio: 1/1), (max-width: 849px)').matches && !matchMedia('(min-width: 600px) and (max-height: 560px)').matches
  const offset = below ? 'translateY(9px)' : 'translateX(12px)'
  const frames = [{ transform: offset, opacity: 0 }, { transform: 'none', opacity: 1 }]
  detailAnimation = surface.animate(departing ? frames.reverse() : frames, { duration: departing ? 135 : 210, easing: 'cubic-bezier(.22,.72,.22,1)' })
  detailAnimation.onfinish = () => panel.removeAttribute('data-leaving')
}

function renderInspector(departing) {
  const overview = state.inspect === 'overview',
    record = state.inspect === 'record',
    item = traces[state.selected],
    accordion = inlineRouteLayout && record && Boolean(state.focus),
    nodePanel = state.inspect === 'node' || accordion
  $('chart').dataset.inspect = state.inspect
  $('chart').toggleAttribute('data-accordion', accordion)
  window.vaneRouteDetail?.layout?.()
  if (lensStudy) {
    const portrait = portraitDock(), node = state.inspect === 'node'
    const related = !inlineRouteLayout && portrait && node && state.relatedOpen
    const showHistory = overview || related
    $('chart').dataset.dock = showHistory ? 'history' : 'detail'
    $('chart').dataset.dockMotion = state.motion && !reducedMotion.matches ? 'on' : 'off'
    $('history').inert = inlineRouteLayout ? record && !accordion && (portrait || narrowInlineViewport.matches) : portrait && !showHistory
    const backToNode = $('back-distribution')
    backToNode.hidden = !related
    $('node-records').hidden = inlineRouteLayout || !portrait || !node
    if (!inlineRouteLayout && portrait && node) {
      $('node-records').innerHTML = `${icon('list')}相关请求 ${filteredIds().length}`
      if (related) {
        const nodeName = nameOf(state.focus)
        backToNode.querySelector('span').textContent = nodeName
        backToNode.setAttribute('aria-label', `返回节点分布 · ${nodeName}`)
      }
    }
    animateInspector(showHistory ? '' : (nodePanel ? `node-${state.focus}` : `record-${state.selected}`), departing)
    $('inspector').inert = showHistory
    const close = $('close-detail')
    close.hidden = false
    if (inlineRouteLayout) {
      const label = '关闭详情，返回全图'
      if (close.getAttribute('aria-label') !== label) close.innerHTML = icon('close')
      close.title = label
      close.setAttribute('aria-label', label)
    }
  }
  $('inspector').hidden = overview
  $('reset-focus').hidden = overview
  $('record-key').hidden = !record || !item
  if (overview) {
    if (state.scene === 'empty') $('focus-caption').textContent = ''
    return
  }
  $('trace-detail').hidden = !record
  $('focus-breakdown').hidden = !nodePanel
  const parent = record && state.focus ? nameOf(state.focus) : '全图'
  const backLabel = portraitDock() && state.relatedOpen && state.focus ? `返回${record ? '相关请求' : '节点分布'}` : `返回${parent}`
  $('reset-focus').innerHTML = `${icon('back')}<span>${backLabel}</span>`
  $('reset-focus').title = backLabel
  if (record && item && !accordion) {
    $('detail-kind').textContent = '单次请求 · 路由解释'
    const flow = visibleFlows().find(f => f.id === state.selected)
    const arrow = flow?.phase === 'responding' ? '←' : '→'
    const endpoint = flow?.provider ?? item.target
    if (lensStudy) {
      $('detail-title').innerHTML = `<img alt="" src="${glyphSrc(nodes[item.client].file)}">${nameOf(item.client)} <span class="detail-arrow">${arrow}</span> <img alt="" src="${glyphSrc(nodes[endpoint].file)}">${nameOf(endpoint)}`
    } else $('detail-title').textContent = `${nameOf(item.client)} ${arrow} ${nameOf(endpoint)}`
    const attempt = playbackStep()?.attempt ?? state.attempt ?? item.tries.length - 1
    $('focus-caption').textContent = item.tries[attempt]
      ? `尝试 ${attempt + 1} / ${item.tries.length} · ${nameOf(item.tries[attempt].target)}`
      : '已标出归属渠道 · 尝试过程未留存'
    renderDetail()
  } else if (state.focus) {
    const coverage = state.focus === 'gateway' ? '计量覆盖' : '流量分布'
    $('detail-kind').textContent = inlineRouteLayout ? coverage : `${coverage} · ${state.period.label}`
    $('detail-title').textContent = nameOf(state.focus)
    if (lensStudy) {
      const mark = document.createElement('img')
      mark.alt = ''
      if (state.focus === 'gateway') mark.className = 'magpie-detail-mark'
      mark.src = state.focus === 'gateway' ? 'magpie.svg' : glyphSrc(nodes[state.focus].file)
      $('detail-title').prepend(mark)
    }
    $('detail-meta').textContent = inlineRouteLayout ? state.period.label : ''
    if (accordion && item) renderDetail()
  }
}
function renderMotion() {
  const signal = routeSignal()
  const flight = state.playback ? 'replay' : state.scene === 'offline' ? 'offline' : liveFlows().length ? 'live' : 'idle'
  const live = liveFlows()
  const chart = $('chart')
  const mood = state.playback ? 'replay' : state.scene === 'offline' ? 'offline' : !state.period.live ? 'history'
    : live.some(flow => flow.phase === 'responding') ? 'responding' : live.length ? 'sending'
    : chart.dataset.empty === 'true' ? 'empty' : 'idle'
  chart.dataset.mood = mood
  const moving = routeClockRuns()
  if (!moving && hubEntranceAt !== null) clearHubEntrance()
  document.documentElement.dataset.ambient = state.ambient
  $('chart').dataset.flight = flight
  $('chart').dataset.motion = moving ? 'on' : 'off'
  lensStudy?.signal(signal, state.playback ? `replay-${state.selected}-${state.playback.index}` : `${state.scene}-${signal.id || signal.phase}`)
  $('chart').dataset.signal = signal.phase
  $('chart').dataset.result = signal.result || ''
  $('chart').dataset.channel = signal.provider || ''
  $('chart').dataset.entry = signal.client || ''
  updateFlight(signal)
  const button = $('motion')
  button.disabled = reducedMotion.matches
  const label = reducedMotion.matches ? '减少动态' : state.motion ? '暂停动效' : '开启动效'
  button.innerHTML = icon(moving && !button.disabled ? 'pause' : 'play')
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-pressed', String(moving && !button.disabled))
  button.title = label
}
function captureFocus() {
  const el = document.activeElement
  if (!el || !el.dataset) return null
  for (const attr of ['node', 'record', 'replay', 'attempt', 'detailView', 'timingAttempt'])
    if (el.dataset[attr]) return { attr, value: el.dataset[attr], pair: el.closest('[data-pair]')?.dataset.pair }
  return null
}
function visibleButton(attr, value, pair) {
  const attribute = attr.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
  const selector = `[data-${attribute}="${value}"]`
  const inPreviousRow = pair && document.querySelector(`[data-pair="${pair}"] ${selector}`)
  const available = (button) => button?.offsetWidth && !button.closest('[inert]')
  if (available(inPreviousRow)) return inPreviousRow
  return [...document.querySelectorAll(selector)].find(available)
}
function restoreFocus(prior) {
  if (!prior || document.activeElement !== document.body) return
  const el = visibleButton(prior.attr, prior.value, prior.pair)
  const fallback = prior.attr === 'replay' ? document.querySelector('[data-replay]') : null
  ;(el || fallback)?.focus({ preventScroll: true })
}
function render() {
  window.vaneRouteDetail?.capture?.()
  const departing = lensStudy && !portraitDock() && state.inspect === 'overview' && !$('inspector').hidden
    ? $('inspector').firstElementChild.getBoundingClientRect() : null
  const before = captureFocus(),
    rows = ledger()
  if ($('metric-detail').matches(':popover-open')) $('metric-detail').hidePopover()
  if (state.inspect === 'record' && !filteredIds(true).includes(state.selected)) state.inspect = state.focus ? 'node' : 'overview'
  renderMetrics(rows)
  renderTraces()
  renderMap(rows)
  renderLedgerView()
  renderInspector(departing)
  renderMotion()
  restoreFocus(before)
  window.dispatchEvent(new Event('vane-viewchange'))
}
function changeFocus(id, pair, focusDetail) {
  stopPlayback(false)
  state.focus = state.focus === id && state.inspect === 'node' ? null : id
  state.relatedOpen = false
  state.focusPair = state.focus ? pair : null
  state.inspect = state.focus ? 'node' : 'overview'
  state.attempt = null
  render()
  if (state.focus && focusDetail) $('detail-title').focus({ preventScroll: true })
  say(state.focus ? `聚焦${nameOf(state.focus)}，已显示窗口分布。` : '已回到全部路径。')
}
function openRecord(id) {
  stopPlayback(false)
  state.attempt = window.vaneRouteDetail?.lastAttempt?.(id) ?? null
  state.selected = id
  state.inspect = 'record'
  state.detailView = 'route'
  render()
  if (inlineRouteLayout && state.focus) window.vaneRouteDetail.revealRequest(id)
  else $('detail-title').focus({ preventScroll: true })
  say('已展开这次请求。')
}
function returnLevel(toOverview = false) {
  const record = state.inspect === 'record', previous = record ? state.selected : state.focus
  const parentNode = state.focus
  const returnToNodeButton = !record || (toOverview && parentNode)
  const fromPair = returnToNodeButton ? state.focusPair : null
  stopPlayback(false)
  if (!record || toOverview) {
    state.relatedOpen = false
    if (fromPair) state.ledgerView = 'paths'
    state.focus = null
    state.focusPair = null
  }
  state.inspect = state.focus ? 'node' : 'overview'
  state.attempt = null
  render()
  const target = returnToNodeButton ? visibleButton('node', parentNode, fromPair)
    : visibleButton('record', previous) || (state.focus && $('detail-title'))
  if (target) {
    target.focus({ preventScroll: true })
    const rect = target.getBoundingClientRect()
    if (inlineRouteLayout && record && state.focus) window.vaneRouteDetail.revealRequest(previous, false)
    else if (!portraitDock() && (rect.bottom <= 0 || rect.top >= innerHeight)) target.scrollIntoView({ block: 'nearest' })
  }
  const destination = portraitDock() && state.relatedOpen ? '相关请求' : '分布'
  say(state.focus ? `已返回${nameOf(state.focus)}的${destination}。` : '已回到全部路径。')
}
let playbackTimer = 0
function stopPlayback(renderAfter = true) {
  clearTimeout(playbackTimer)
  playbackTimer = 0
  state.playback = null
  if (renderAfter) {
    render()
    say('回放已结束，恢复观测视图。')
  }
}
function schedulePlayback() {
  clearTimeout(playbackTimer)
  playbackTimer = 0
  if (state.playback && routeClockRuns()) {
    const elapsed = paintedFlows.find(f => f.replay && f.id === state.selected && f.stepIndex === state.playback.index)?.clock.elapsed || 0
    playbackTimer = setTimeout(nextPlayback, Math.max(0, replayStepMs - elapsed))
  }
}
function nextPlayback() {
  if (!state.playback) return
  if (state.playback.index + 1 >= state.playback.steps.length) {
    stopPlayback()
    return
  }
  state.playback.index++
  render()
  schedulePlayback()
}
function startPlayback() {
  const item = traces[state.selected]
  if (!item || !['ok', 'fallback', 'failure', 'retry'].includes(traceStatus(item)) || !item.tries.length)
    return
  const steps = item.tries.flatMap((attempt, i) => [
    { attempt: i, provider: attempt.target, seat: attempt.seat, label: '发起尝试', terminal: false },
    { attempt: i, provider: attempt.target, seat: attempt.seat, label: attempt.result, terminal: true },
  ])
  state.playback = { steps, index: 0 }
  render()
  schedulePlayback()
  say(`开始按留存顺序回放。共 ${steps.length} 步。`)
}
// Same-origin review tools drive the existing fixture and rendering paths.
function resetScene(scene) {
  if (!Object.hasOwn(traceIds, scene)) return
  stopPlayback(false)
  reviewRates.clear()
  modelOrders.clear()
  flowClocks.clear()
  Object.assign(state, { scene, phaseStep: 0, relatedOpen: false, inspect: 'overview',
    ledgerView: 'recent', detailView: 'route', focus: null, focusPair: null, attempt: null,
    selected: traceIds[scene][0] || null })
  render()
}
function visibleReplies() {
  return state.playback ? [] : liveFlows().filter(flow => flow.phase === 'responding' && flowInFocus(flow))
}
function setBoardTheme(theme) {
  if (!Object.hasOwn(themeNames, theme) || state.themeMode === theme) return
  state.themeMode = theme
  applyTheme()
  window.dispatchEvent(new Event('vane-themechange'))
}
window.vanePreview = Object.freeze({
  phases: phaseExamples.map(({ id, label, group }) => ({ id, label, group })),
  snapshot() {
    return { scene: state.scene, theme: state.theme, themeMode: state.themeMode, phase: !state.playback && selectedExample()?.id,
      period: state.period.key, from: state.period.from, to: state.period.to,
      request: state.inspect === 'record' ? state.selected : null,
      node: inlineRouteLayout ? state.focus : null,
      concurrent: modelScenes.has(state.scene) && state.period.live && !state.playback,
      replies: visibleReplies().map(flow => ({ key: reviewRateKey(flow), name: `${nameOf(flow.provider)} → ${nameOf(flow.client)} · ${flow.model || '模型未知'}` })) }
  },
  resetScene, setBoardTheme,
  setStandaloneView(enabled) {
    if (standaloneView === enabled) return
    standaloneView = enabled
    window.dispatchEvent(new Event('vane-presentationchange'))
  },
  setReviewVisible(visible) {
    previewVisible = visible
    renderMotion()
    schedulePlayback()
    if (visible) requestAnimationFrame(drawWires)
    else {
      cancelAnimationFrame(flowFrame)
      flowFrame = 0
      bankClock.previousFrame = null
    }
  },
  setPhase(id) {
    const index = phaseExamples.findIndex(step => step.id === id)
    if (index < 0 || state.playback || !selectedExample()) return
    state.phaseStep = index
    render()
  },
  restartConcurrent() {
    if (!modelScenes.has(state.scene) || !state.period.live || state.playback) return
    flowClocks.clear()
    if (routeClockRuns()) {
      playHubEntrance()
      const cards = [...$('plot').querySelectorAll('.node-card:not([inert])')]
      for (const card of cards) nodePresence.delete(card)
      staggerNodeArrivals(cards)
    }
    drawWires()
  },
  rate(key) {
    const route = paintedFlows.find(flow => !flow.replay && flow.returning && reviewRateKey(flow) === key)
    return { override: reviewRates.get(key), output: route?.rate }
  },
  setRate(key, value) {
    if (!visibleReplies().some(flow => reviewRateKey(flow) === key)) return
    if (value === 'auto') reviewRates.delete(key)
    else if ([26, 52, 104].includes(value)) reviewRates.set(key, value)
    renderModelReadings(true)
    if (!flowFrame) paintCurrent(performance.now())
  },
})
{
  const liveMetric = $('live-metric'), detail = $('live-metric-detail')
  const alignLiveDetail = () => {
    const { right, bottom } = liveMetric.getBoundingClientRect()
    const gap = 8
    detail.style.left = `${Math.max(gap, Math.min(right - detail.offsetWidth, innerWidth - gap - detail.offsetWidth))}px`
    detail.style.top = `${Math.max(gap, Math.min(bottom + gap, innerHeight - gap - detail.offsetHeight))}px`
  }
  detail.addEventListener('toggle', () => {
    const opened = detail.matches(':popover-open')
    liveMetric.setAttribute('aria-expanded', String(opened))
    if (opened) alignLiveDetail()
  })
  const compactToolbar = matchMedia('(max-width: 900px), (orientation: portrait)')
  const overview = document.querySelector('.overview')
  const metrics = $('metrics'), range = overview.querySelector('.window-group')
  const toolbar = overview.querySelector('.controls')
  function syncMetricOrder() {
    const active = document.activeElement
    const compact = compactToolbar.matches
    overview.toggleAttribute('data-compact-toolbar', compact)
    if (compact) toolbar.after(metrics)
    else range.before(metrics)
    if (metrics.contains(active)) active.focus({ preventScroll: true })
    if (detail.matches(':popover-open')) alignLiveDetail()
  }
  compactToolbar.addEventListener('change', syncMetricOrder)
  addEventListener('resize', () => { if (detail.matches(':popover-open')) alignLiveDetail() })
  syncMetricOrder()
}
const themePicker = $('theme-picker')
function alignThemePicker() {
  const button = $('theme').getBoundingClientRect()
  themePicker.style.left = `${Math.max(8, button.right - themePicker.offsetWidth)}px`
  themePicker.style.top = `${Math.max(8, Math.min(button.bottom + 8, innerHeight - themePicker.offsetHeight - 8))}px`
}
themePicker.addEventListener('toggle', () => { if (themePicker.matches(':popover-open')) alignThemePicker() })
themePicker.addEventListener('click', event => {
  const choice = event.target.closest('[data-theme-choice]')
  if (!choice) return
  setBoardTheme(choice.dataset.themeChoice)
  themePicker.hidePopover()
  $('theme').focus({ preventScroll: true })
})
systemDark.addEventListener('change', () => { if (state.themeMode === 'system') applyTheme() })
window.addEventListener('resize', () => { if (themePicker.matches(':popover-open')) alignThemePicker() })
{
  const button = $('fullscreen')
  const iconUse = button.querySelector('use')
  function syncFullscreen() {
    button.hidden = !standaloneView
    button.disabled = !standaloneView || !document.fullscreenEnabled
    if (button.disabled) button.title = '当前窗口不支持全屏'
    else button.title = document.fullscreenElement ? '退出全屏' : '进入全屏'
  }
  window.addEventListener('vane-presentationchange', syncFullscreen)
  syncFullscreen()
  document.addEventListener('fullscreenchange', () => {
    const active = Boolean(document.fullscreenElement)
    const label = active ? '退出全屏' : '进入全屏'
    button.setAttribute('aria-label', label)
    button.title = label
    iconUse.setAttribute('href', active ? '#i-exit-fullscreen' : '#i-fullscreen')
  })
  button.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      button.title = '当前窗口无法切换全屏'
    }
  })
}
$('motion').addEventListener('click', () => {
  state.motion = !state.motion
  render()
  schedulePlayback()
})
function showRelated(open) {
  state.relatedOpen = open
  if (open) state.ledgerView = 'recent'
  render()
  $(open ? 'back-distribution' : 'node-records').focus({ preventScroll: true })
}
function backFromDetail() {
  if (portraitDock() && state.inspect === 'node' && state.relatedOpen) showRelated(false)
  else returnLevel()
}
$('node-records').addEventListener('click', () => showRelated(true))
$('back-distribution').addEventListener('click', () => showRelated(false))
$('reset-focus').addEventListener('click', backFromDetail)
$('close-detail').addEventListener('click', () => returnLevel(!inlineRouteLayout || Boolean(state.focus)))
document.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  if (button.dataset.ledger) {
    state.ledgerView = button.dataset.ledger
    render()
    return
  }
  if (button.dataset.detailView) {
    state.detailView = button.dataset.detailView
    render()
    return
  }
  if (button.dataset.window) {
    applyPeriod(readPeriod(button.dataset.window))
    return
  }
  if (button.dataset.node) {
    if (button.closest('#node-overflow')) $('node-overflow').hidePopover()
    changeFocus(button.dataset.node, button.closest('[data-pair]')?.dataset.pair, lensStudy && event.detail === 0)
    return
  }
  if (button.hasAttribute('data-attempt') || button.hasAttribute('data-timing-attempt')) {
    if (portraitDock()) state.detailView = 'timing'
    state.attempt = Number(button.dataset.attempt ?? button.dataset.timingAttempt)
    render()
    if (portraitDock() && button.hasAttribute('data-attempt')) visibleButton('timingAttempt', String(state.attempt))?.focus({ preventScroll: true })
    return
  }
  if (button.dataset.record) {
    if (lensStudy && state.inspect === 'record' && state.selected === button.dataset.record) {
      returnLevel(!inlineRouteLayout)
      return
    }
    openRecord(button.dataset.record)
    return
  }
  if (button.dataset.replay === 'start') startPlayback()
  if (button.dataset.replay === 'next') nextPlayback()
  if (button.dataset.replay === 'stop') stopPlayback()
})
// A tap on the surrounding canvas dismisses; a drag, text selection, or a
// control interaction belongs to its original target. A popover gets first dismissal.
if (lensStudy) {
  const outside = (target) => !target.closest('button,select,input,label,a,[popover],.inspector-inner')
  let press = null
  document.addEventListener('pointerdown', (event) => {
    press = event.isPrimary && event.button === 0 && state.inspect !== 'overview' && outside(event.target) && !document.querySelector(':popover-open')
      ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null
  }, true)
  document.addEventListener('pointermove', (event) => {
    if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 9) press = null
  }, { passive: true })
  document.addEventListener('pointercancel', () => { press = null })
  document.addEventListener('click', (event) => {
    const tapped = press && event.button === 0 && Math.hypot(event.clientX - press.x, event.clientY - press.y) <= 9
    press = null
    if (tapped && state.inspect !== 'overview' && outside(event.target) && !window.getSelection()?.toString()) returnLevel(true)
  })
}
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || document.querySelector(':popover-open')) return
  if (document.fullscreenElement) {
    if (!document.querySelector('dialog[open]')) {
      event.preventDefault()
      document.exitFullscreen().catch(() => {})
    }
    return
  }
  if (state.playback) {
    stopPlayback()
    return
  }
  if (state.inspect !== 'overview') backFromDetail()
})
reducedMotion.addEventListener('change', () => {
  render()
  schedulePlayback()
})
document.addEventListener('visibilitychange', () => {
  renderMotion()
  drawWires()
  schedulePlayback()
})
const layoutObserver = new ResizeObserver(() => requestAnimationFrame(drawWires))
if (lensStudy) portraitViewport.addEventListener('change', render)
if (inlineRouteLayout) narrowInlineViewport.addEventListener('change', render)
layoutObserver.observe($('plot'))
if (lensStudy) layoutObserver.observe(document.body)
prepareReadouts()
preparePeriodPicker()
applyTheme()
playHubEntrance()
render()
