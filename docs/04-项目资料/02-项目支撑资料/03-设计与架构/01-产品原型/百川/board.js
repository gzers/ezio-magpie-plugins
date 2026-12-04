'use strict'

// All records are illustrative fixtures. The page has no network, storage or host API calls.
const nodes = {
  gateway: { name: 'Magpie', color: 'teal' },
  codex: { name: 'Codex', color: 'purple', file: 'codex-color.svg' },
  claude: { name: 'Claude Code', color: 'coral', file: 'claudecode-color.svg' },
  opencode: { name: 'OpenCode', color: 'blue', file: 'opencode.svg' },
  shared: { name: '共用入口', color: 'purple', file: 'shared.svg' },
  unknown: { name: '来源未识别', color: 'neutral', file: 'unidentified.svg' },
  krill: { name: 'Krill-1', color: 'teal', file: 'krill.svg' },
  newapi: { name: 'NewAPI', color: 'blue', file: 'newapi-color.svg' },
  a6: { name: 'A6', color: 'gold', file: 'prism.svg' },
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
  seats: [['codex', 'krill', 84, 1, 128400]],
  normal: [
    ['codex', 'krill', 1036, 9, 858000],
    ['codex', 'newapi', 231, 3, 216000],
    ['claude', 'krill', 367, 2, 426000],
    ['claude', 'a6', 411, 3, 384000],
    ['opencode', 'newapi', 192, 2, 164000],
    ['opencode', 'a6', 47, 1, 38000],
  ],
  shared: [
    ['shared', 'krill', 916, 4, 810000],
    ['shared', 'newapi', 266, 2, 319000],
    ['claude', 'a6', 300, 3, 251000],
    ['unknown', 'a6', 23, 1, null],
  ],
}
const traces = {
  seats: {
    time: '17:41:38',
    client: 'codex',
    target: 'krill',
    status: 'retry',
    model: 'Krill-1/gpt-6.2-astra',
    served: 'gpt-6.2-astra',
    order: '已记录固定顺序（order） · 本次候选 Key 甲 → Key 乙',
    duration: 1.87,
    ttft: 0.93,
    usage: [{ input: 420, output: 180, read: 3200, write: 80 }],
    tries: [
      {
        target: 'krill',
        seat: 'Key 甲',
        upstream: 'gpt-6.2-astra',
        result: 'HTTP 429，改用同渠道下一把 Key',
        state: 'warn',
        ms: 480,
        first: null,
        net: [12, 42, 426],
      },
      {
        target: 'krill',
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
    target: 'krill',
    status: 'ok',
    model: 'Krill-1/gpt-6.2-astra',
    served: 'gpt-6.2-astra',
    order: '本次仅 1 个候选 Key',
    duration: 14.0,
    ttft: 12.0,
    usage: [{ input: 100, output: 680, read: 96000, write: 20 }],
    tries: [
      {
        target: 'krill',
        upstream: 'gpt-6.2-astra',
        result: 'HTTP 200，已完成答复',
        state: 'ok',
        ms: 14000,
        first: 12000,
        net: [43, 841, 13116],
      },
    ],
  },
  stream: {
    time: '17:41:45',
    client: 'opencode',
    target: 'newapi',
    status: 'active',
    model: '开发组/gpt-6.1-sol',
    served: null,
    order: '已观测到首个尝试',
    duration: null,
    ttft: null,
    tries: [{ target: 'newapi', upstream: 'gpt-6.1-sol', result: '正在接收上游输出', state: 'active' }],
  },
  fallback: {
    time: '17:40:12',
    client: 'codex',
    target: 'krill',
    status: 'fallback',
    model: '开发组/gpt-6.2-astra',
    served: 'gpt-6.2-astra',
    order: '候选顺序：NewAPI → Krill-1',
    duration: 4.22,
    ttft: 2.61,
    usage: [{ input: 310, output: 915, read: 6380, write: 180 }],
    tries: [
      {
        target: 'newapi',
        upstream: 'gpt-6.2-astra',
        result: 'HTTP 429，限流后改道',
        state: 'warn',
        ms: 1420,
        first: null,
        net: [15, 126, 1279],
      },
      {
        target: 'krill',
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
    target: 'a6',
    status: 'failure',
    model: 'A6/sonnet',
    served: null,
    order: '本次仅 1 个候选渠道',
    duration: 0.63,
    ttft: null,
    tries: [
      {
        target: 'a6',
        upstream: 'sonnet',
        result: 'HTTP 503，错误返回客户端',
        state: 'bad',
        ms: 630,
        first: null,
        net: null,
      },
    ],
  },
  partial: {
    time: '17:41:18',
    client: 'shared',
    target: 'krill',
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
    target: 'a6',
    status: 'partial',
    model: null,
    served: null,
    order: '候选顺序未留存',
    duration: null,
    ttft: null,
    tries: [],
  },
}
const traceIds = {
  seats: ['seats'],
  normal: ['single', 'stream', 'fallback', 'failure'],
  shared: ['partial', 'unknown'],
  offline: ['single', 'stream', 'fallback', 'failure'],
  empty: [],
}
const query = new URLSearchParams(location.search)
const scene = Object.hasOwn(traceIds, query.get('scene')) ? query.get('scene') : 'normal'
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const state = {
  scene,
  hours: query.get('window') === '6' ? 6 : 24,
  inspect: traceIds[scene].includes(query.get('request')) ? 'record' : 'overview',
  focus: null,
  focusPair: null,
  selected: traceIds[scene].includes(query.get('request'))
    ? query.get('request')
    : traceIds[scene][0] || null,
  attempt: null,
  theme: query.get('theme') === 'light' ? 'light' : 'dark',
  motion: true,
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
// Pre-aggregated paths are split into the same 48 half-hour buckets for both windows.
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
      return { client, provider, bucket: i, count, fail: fails[i], tokens: bucketTokens, latency }
    })
  })
}
const ledgers = Object.fromEntries(
  Object.entries(dataSets).map(([scene, paths]) => [scene, buildLedger(paths)]),
)
function ledger() {
  return state.scene === 'empty'
    ? []
    : ledgers[state.scene === 'offline' ? 'normal' : state.scene].filter(
        (x) => x.bucket >= 48 - state.hours * 2,
      )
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
  const start = state.hours === 6 ? '12.04 11:42' : '12.03 17:42'
  $('window-range').textContent = `${start} — 12.04 17:42`
  document
    .querySelectorAll('[data-window]')
    .forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.window) === state.hours)))
  const series = Array.from({ length: 12 }, (_, i) => {
    const from = 48 - state.hours * 2 + (i * state.hours) / 6,
      end = from + state.hours / 6
    return totalRows(rows.filter((x) => x.bucket >= from && x.bucket < end))
  })
  const cards = [
    [
      '归档请求',
      number(n),
      '',
      `${number(ok)} 已答复 · ${number(total.fail)} 最终错误`,
      'purple',
      (x) => x.count,
      '以去重后的客户端终态请求计数。此示例没有取消请求。',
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
  $('metrics').innerHTML = cards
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
      return `<article class="metric" title="${title}"><div class="metric-name">${label}</div>${spark}<div class="metric-value">${value}${unit ? `<small class="unit">${unit}</small>` : ''}</div><div class="metric-note">${note}</div></article>`
    })
    .join('')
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
function livePath() {
  if (state.scene !== 'normal') return null
  return { client: traces.stream.client, provider: traces.stream.target }
}
function playbackStep() {
  return state.playback ? state.playback.steps[state.playback.index] : null
}
function nodeSymbol(id) {
  return `<span class="node-symbol symbol-${id}" aria-hidden="true"><img src="icons/${nodes[id].file}" alt="" draggable="false"></span>`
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
function card(id, role, rows, peers, current, record) {
  const n = nodes[id],
    stats = totalRows(rows.filter((x) => x[role] === id))
  const focus = state.inspect === 'node' && state.focus === id
  const req = `${number(stats.count)} 个请求`
  const coverage = stats.missing ? `，${number(stats.missing)} 个请求缺少计量` : ''
  const unit = stats.known && stats.missing ? '已知部分' : stats.known ? 'Token' : '计量缺失'
  const sub = id === 'shared' ? `${req} · 合并` : req
  const recordedEnd = record && (role === 'client' ? record.client === id : record.target === id)
  const activeAttempt = record?.attempt === id
  const replaying = current && (role === 'client' ? record?.client === id : current.provider === id)
  const visual = [focus && 'is-focus', peers && !peers.has(id) && 'is-dim', recordedEnd && 'record-end', activeAttempt && 'active-attempt', replaying && 'replaying'].filter(Boolean).join(' ')
  const label = `聚焦${n.name}，${req}，${stats.known ? number(stats.tokens) + ' 已计量 Token' : 'Token 未知'}${coverage}${activeAttempt ? `，正查看尝试 ${record.index + 1}` : ''}`
  return `<button type="button" class="node-card ${visual}" style="--node-color:var(--${n.color})" data-node="${id}" data-role="${role}" aria-pressed="${focus}" aria-label="${label}" title="${label}">
    ${nodeSymbol(id)}<span class="node-copy"><span class="node-title">${n.name}</span><span class="node-value">${quantToken(stats)} <small class="${stats.missing ? 'partial-flag' : 'token-unit'}">${unit}</small></span><small class="node-sub">${sub}</small></span>
  </button>`
}
function renderMap(rows) {
  const pairs = paired(rows),
    current = playbackStep(),
    relevant = relatedPairs(pairs),
    record = inspectedRoute()
  const peers = record?.nodes ?? (state.focus ? new Set(relevant.flatMap((p) => [p.client, p.provider])) : null)
  const clients = [...new Set(pairs.map((x) => x.client))],
    providers = [...new Set(pairs.map((x) => x.provider))]
  const have = pairs.length > 0
  $('chart-empty').hidden = have
  $('chart-columns').hidden = !have
  $('plot').hidden = !have
  $('mobile-map').hidden = !have
  $('clients').innerHTML = clients.map((n) => card(n, 'client', rows, peers, current, record)).join('')
  $('providers').innerHTML = providers.map((n) => card(n, 'provider', rows, peers, current, record)).join('')
  $('gateway').setAttribute('aria-pressed', String(state.inspect === 'node' && state.focus === 'gateway'))
  $('hub-sub').textContent = `${clients.length} 个入口 · ${providers.length} 个渠道`
  const live = livePath()
  const mobileNode = (id) => {
    const focus = state.inspect === 'node' && state.focus === id
    return `<button type="button" class="mob-node${focus ? ' is-focus' : ''}" style="--node-color:var(--${nodes[id].color})" data-node="${id}" aria-pressed="${focus}">${nodeSymbol(id)}<span>${nameOf(id)}</span></button>`
  }
  $('mobile-map').innerHTML = `<div class="mobile-columns"><span>客户端入口</span><span>供应渠道</span><span>已计量 Token</span></div>` + pairs
      .map((p) => {
        const active = !current && live && p.client === live.client && p.provider === live.provider
        const replaying =
          current && traces[state.selected].client === p.client && current.provider === p.provider
        const recorded = record && p.client === record.client && record.nodes.has(p.provider)
        const end = recorded && p.provider === record.target
        const attempt = recorded && p.provider === record.attempt
        const dim = record ? !recorded : state.focus && state.focus !== 'gateway' && p.client !== state.focus && p.provider !== state.focus
        const routeState = [replaying && '正在回放', active && '正在转发', recorded && '所选请求的路径', end && '记录归属渠道', attempt && `正查看尝试 ${record.index + 1}`].filter(Boolean).join(' · ') || '经 Magpie 转发'
        const value = p.known ? quantToken(p) : '<span class="missing-meter">缺计量</span>'
        const visual = [dim && 'is-dim', active && 'active-row', replaying && 'replaying', recorded && 'record-row', end && 'record-end', attempt && 'active-attempt'].filter(Boolean).join(' ')
        return `<div class="mob-row ${visual}" data-pair="${p.client}-${p.provider}">${mobileNode(p.client)}<span class="mob-arrow" role="img" title="${routeState}" aria-label="${routeState}"><svg viewBox="0 0 20 12" aria-hidden="true"><path d="M1 6h16m-4-4 4 4-4 4"/></svg></span>${mobileNode(p.provider)}<span class="mono" title="${number(p.count)} 个请求${p.missing ? `，${number(p.missing)} 条缺计量` : ''}">${value}${p.known && p.missing ? '<small class="partial-flag">已知部分</small>' : ''}</span></div>`
      })
      .join('')
  const status = $('live-state')
  status.className = 'live-state'
  if (current) {
    status.textContent = `回放 ${state.playback.index + 1}/${state.playback.steps.length} · ${nameOf(current.provider)}${current.seat ? ` · ${current.seat}` : ''}`
    status.classList.add('is-replay')
  } else if (state.scene === 'offline') {
    status.textContent = '实时断开 · 保留快照'
    status.classList.add('is-offline')
  } else if (live) {
    status.textContent = '1 条转发中'
  } else {
    status.textContent = state.scene === 'shared' ? '实时状态未知' : '0 条转发中'
    status.classList.add('is-idle')
  }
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
      return `<div class="breakdown-row" style="--node-color:var(--${nodes[id].color})">
        ${nodeSymbol(id)}<div class="breakdown-name"><strong>${nameOf(id)}</strong><small>${number(p.count)} 个请求</small></div><span class="breakdown-quantity">${quantToken(p)}</span><span class="breakdown-share">${share}</span>
        ${p.known && total ? `<span class="breakdown-track" aria-hidden="true"><i style="width:${share}"></i></span>` : ''}</div>`
    }).join('')
    $('focus-breakdown').innerHTML = `<div class="coverage-total"><span>${missing && known ? '已计量 Token · 已知部分' : '已计量 Token'}</span><strong>${known ? compact(total) : '—'}</strong></div>${breakdown}${missing ? `<small class="coverage-note">${number(missing)} 个请求缺少 Token 计量${known ? '，占比按已知部分计算' : ''}。</small>` : ''}`
  }
  requestAnimationFrame(drawWires)
}
function drawWires() {
  const svg = $('wires'),
    plot = $('plot')
  const sceneRect = plot.getBoundingClientRect()
  if (!sceneRect.width || !sceneRect.height || !svg.getBoundingClientRect().width) {
    svg.replaceChildren()
    return
  }
  svg.setAttribute('viewBox', `0 0 ${sceneRect.width} ${sceneRect.height}`)
  const dot = $('gateway').querySelector('.orbit').getBoundingClientRect()
  const hub = {
    left: dot.left - sceneRect.left,
    right: dot.right - sceneRect.left,
    y: dot.top + dot.height / 2 - sceneRect.top,
  }
  const rows = ledger(),
    pairs = paired(rows),
    links = relatedPairs(pairs),
    current = playbackStep(),
    live = livePath()
  const cards = [...plot.querySelectorAll('.node-card')],
    record = inspectedRoute()
  const values = cards.map((b) => totalRows(rows.filter((r) => r[b.dataset.role] === b.dataset.node)))
  const max = Math.max(1, ...values.map((v) => v.tokens))
  const geometry = {}
  const gradients = [], edges = [], overlays = []
  cards.forEach((b, i) => {
    const rect = b.querySelector('.node-symbol').getBoundingClientRect(),
      id = b.dataset.node,
      role = b.dataset.role,
      left = role === 'client',
      val = values[i]
    const x = (left ? rect.right : rect.left) - sceneRect.left,
      y = rect.top + rect.height / 2 - sceneRect.top
    const fromX = left ? x : hub.right,
      toX = left ? hub.left : x,
      fromY = left ? y : hub.y,
      toY = left ? hub.y : y
    const run = toX - fromX, rise = toY - fromY
    const curve = `c${run * .44},0 ${run * .60},${rise} ${run},${rise}`
    const path = `M${fromX},${fromY} ${curve}`
    const recordEdge = record?.nodes.has(id)
    const focused = record ? recordEdge : !state.focus || links.some((p) => p[role] === id)
    const playbackEdge = current && (left ? record?.client === id : current.provider === id)
    const liveEdge = !current && live && (left ? live.client === id : live.provider === id)
    const opacity = !focused || (current && !playbackEdge) ? '.16' : '.87'
    const width = val.known ? 1 + 2.25 * val.tokens / max : 1.3
    const dashed = !val.known ? ' stroke-dasharray="4 6"' : ''
    const color = `var(--${nodes[id].color})`
    const innerColor = left ? 'var(--confluence-in)' : 'var(--confluence-out)'
    gradients.push(`<linearGradient id="wire-${id}" gradientUnits="userSpaceOnUse" x1="${x}" y1="${y}" x2="${left ? hub.left : hub.right}" y2="${hub.y}"><stop stop-color="${color}" stop-opacity=".84"/><stop offset=".66" stop-color="${color}" stop-opacity=".59"/><stop offset="1" stop-color="${innerColor}" stop-opacity=".78"/></linearGradient>`)
    edges.push(`<g class="route-edge" data-edge="${id}" opacity="${opacity}" fill="none" stroke-linecap="round">
      <path d="${path}" stroke="${color}" stroke-width="${width + 5}" opacity=".09"${dashed}/><path class="meter-wire" d="${path}" stroke="url(#wire-${id})" stroke-width="${width}"${dashed}/></g>`)
    if (recordEdge) {
      const activeAttempt = record.attempt === id
      overlays.push(`<g class="record-wire${activeAttempt ? ' active-attempt' : ''}" data-record-edge="${id}"><path d="${path}"${dashed}/><circle cx="${x}" cy="${y}" r="${activeAttempt ? '3.4' : '2.4'}"/></g>`)
    }
    if (playbackEdge) {
      overlays.push(`<g class="replay-wire"><path d="${path}"${dashed}/><circle cx="${x}" cy="${y}" r="3.1"/></g>`)
    } else if (liveEdge && (focused || record)) {
      overlays.push(`<circle class="live-port" cx="${x}" cy="${y}" r="2.5"/>`)
    }
    geometry[id] = { fromX, fromY, curve }
  })
  if (
    live &&
    !current &&
    state.motion &&
    !reducedMotion.matches &&
    !document.hidden &&
    (record || !state.focus || state.focus === 'gateway' || [live.client, live.provider].includes(state.focus))
  ) {
    const entry = geometry[live.client], exit = geometry[live.provider]
    const steps = `M0,0 ${entry.curve} h${hub.right - hub.left} ${exit.curve}`
    gradients.push('<linearGradient id="wire-tail"><stop stop-color="var(--live-pulse)" stop-opacity="0"/><stop offset="1" stop-color="var(--live-pulse)"/></linearGradient>')
    // Keep the first painted frame at the source port, before SMIL starts sampling the path.
    overlays.push(`<g transform="translate(${entry.fromX} ${entry.fromY})"><g class="live-pulse"><path d="M-23 0Q-7 -3 0 0q-7 3-23 0Z" fill="url(#wire-tail)"/><circle r="5.4" fill="var(--live-pulse)" opacity=".22"/><circle r="2.6" fill="var(--pulse-core)"/><animateMotion path="${steps}" dur="3.7s" rotate="auto" repeatCount="indefinite"/></g></g>`)
  }
  svg.innerHTML = `<defs>${gradients.join('')}</defs>${edges.join('')}${overlays.join('')}`
}
function filteredIds() {
  return traceIds[state.scene].filter((id) => {
    const item = traces[id]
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
  const ids = filteredIds()
  if (!ids.includes(state.selected)) {
    state.selected = ids[0] || null
    state.attempt = null
  }
  $('trace-count').textContent = `${ids.length} 条${state.focus ? '相关' : ''}样例`
  $('requests').innerHTML = ids.length
    ? ids
        .map((id) => {
          const item = traces[id],
            status = traceStatus(item)
          const duration =
            item.duration === null
              ? status === 'active'
                ? '仍在转发'
                : status === 'stale'
                  ? '终态未知'
                  : '总耗时未记录'
              : `${item.duration.toFixed(2)} s`
          return `<button type="button" class="request" data-record="${id}" aria-pressed="${state.inspect === 'record' && state.selected === id}" aria-controls="inspector"><time class="time">${item.time}</time><span class="request-route"><i style="--node-color:var(--${nodes[item.client].color})" aria-hidden="true"></i>${nameOf(item.client)} <b aria-label="到">→</b> ${nameOf(item.target)}</span><span class="request-model">${item.model || '模型未记录'}</span><span class="request-duration">${duration}</span><span class="status ${status}">${statusLabels[status]}</span>${icon('arrow')}</button>`
        })
        .join('')
    : emptyCard(
        '没有保留的请求样例',
        state.focus ? '当前节点没有对应的近期跟踪。' : '有近期跟踪时，可以在这里查看路由尝试。',
      )
  $('trace-note').textContent =
    state.scene === 'offline'
      ? '实时连接已断开。这里保留 17:42:10 的最近快照。'
      : '近期跟踪单独取样，样例条数与上方账本统计分别计算。'
}
function renderDetail() {
  const item = traces[state.selected]
  if (!item) {
    $('detail-meta').textContent = ''
    $('trace-detail').innerHTML = emptyCard('等待可查看的请求', '选中一条留存记录后，查看模型、尝试和耗时。')
    return
  }
  const status = traceStatus(item),
    current = playbackStep()
  $('detail-meta').innerHTML =
    `<span class="status ${status}">${statusLabels[status]}</span> · <span class="mono">${item.time}</span>`
  const model = `<div class="model-pair"><div><small>客户端请求模型</small><code>${item.model || '未记录'}</code></div>${icon('arrow')}<div><small>响应确认的模型</small><code>${item.served || (status === 'active' ? '转发中，尚未确认' : '未记录')}</code></div></div>`
  const completed = ['ok', 'fallback', 'failure', 'retry'].includes(status) && item.tries.length > 0
  const replayControls = current
    ? `<div class="replay-ctl"><span class="replay-state">回放 ${state.playback.index + 1}/${state.playback.steps.length} · ${current.label}</span><button type="button" class="text-button" data-replay="next">${state.playback.index + 1 === state.playback.steps.length ? '结束' : '下一步'}</button><button type="button" class="text-button" data-replay="stop">停止</button></div>`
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
          return `<li class="step ${tone}${activeHere ? ' playing' : ''}"><i aria-hidden="true"></i><span><strong>${nameOf(attempt.target)}${attempt.seat ? ` · ${attempt.seat}` : ''}</strong> · 发往 <span class="mono">${attempt.upstream}</span><br>${text}</span>${timeButton}</li>`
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
  $('trace-detail').innerHTML =
    `<div class="detail-body">${model}<div class="replay-head"><span class="order">${item.order}</span>${replayControls}</div><ol class="steps">${steps}</ol><div class="route-metrics"><span title="从客户端请求开始至最终结束。">请求总时长 <b>${total}</b></span><span title="从客户端请求起至首次内容，包括推理或工具输出。它是时间点，不叠加进分段耗时。">请求起至首内容 <b>${ttft}</b></span>${usage}</div><section class="timing"><div class="timing-head"><h3>${timingLabel}</h3><span>${attemptNote}</span></div>${timing}</section></div>`
}
function applyTheme() {
  document.documentElement.dataset.theme = state.theme
  const dark = state.theme === 'dark',
    label = `切换为${dark ? '浅' : '深'}色主题`
  $('theme').innerHTML = icon(dark ? 'sun' : 'moon')
  $('theme').setAttribute('aria-label', label)
  $('theme').title = label
}
function renderInspector() {
  const overview = state.inspect === 'overview',
    record = state.inspect === 'record',
    item = traces[state.selected]
  $('chart').dataset.inspect = state.inspect
  $('inspector').hidden = overview
  $('trace-detail').hidden = !record
  $('focus-breakdown').hidden = state.inspect !== 'node'
  $('reset-focus').hidden = overview
  $('record-key').hidden = !record || !item
  if (overview) {
    if (state.scene === 'empty') $('focus-caption').textContent = ''
    return
  }
  const parent = record && state.focus ? nameOf(state.focus) : '全图'
  $('reset-focus').innerHTML = `${icon('back')}返回${parent}`
  if (record && item) {
    $('detail-kind').textContent = '单次请求 · 路由解释'
    $('detail-title').textContent = `${nameOf(item.client)} → ${nameOf(item.target)}`
    const attempt = playbackStep()?.attempt ?? state.attempt ?? item.tries.length - 1
    $('focus-caption').textContent = item.tries[attempt]
      ? `尝试 ${attempt + 1} / ${item.tries.length} · ${nameOf(item.tries[attempt].target)}`
      : '已标出归属渠道 · 尝试过程未留存'
    renderDetail()
  } else if (state.focus) {
    const coverage = state.focus === 'gateway' ? '计量覆盖' : '流量分布'
    $('detail-kind').textContent = `${coverage} · 最近 ${state.hours} 小时`
    $('detail-title').textContent = nameOf(state.focus)
    $('detail-meta').textContent = ''
  }
}
function renderMotion() {
  const flight = state.playback ? 'replay' : state.scene === 'offline' ? 'offline' : livePath() ? 'live' : 'idle'
  const moving = state.motion && !reducedMotion.matches && !document.hidden
  $('chart').dataset.flight = flight
  $('chart').dataset.motion = moving ? 'on' : 'off'
  const button = $('motion')
  button.disabled = reducedMotion.matches || (!state.playback && ['empty', 'offline'].includes(state.scene))
  const label = reducedMotion.matches ? '减少动态' : button.disabled ? '动效已停' : state.motion ? '暂停动效' : '开启动效'
  button.innerHTML = `${icon(moving && !button.disabled ? 'pause' : 'play')}<span>${label}</span>`
  button.setAttribute('aria-pressed', String(moving && !button.disabled))
}
function captureFocus() {
  const el = document.activeElement
  if (!el || !el.dataset) return null
  for (const attr of ['node', 'record', 'replay', 'attempt'])
    if (el.dataset[attr]) return { attr, value: el.dataset[attr], pair: el.closest('[data-pair]')?.dataset.pair }
  return null
}
function visibleButton(attr, value, pair) {
  const selector = `[data-${attr}="${value}"]`
  const inPreviousRow = pair && document.querySelector(`[data-pair="${pair}"] ${selector}`)
  if (inPreviousRow?.offsetWidth) return inPreviousRow
  return [...document.querySelectorAll(selector)].find((button) => button.offsetWidth)
}
function restoreFocus(prior) {
  if (!prior || document.activeElement !== document.body) return
  const el = visibleButton(prior.attr, prior.value, prior.pair)
  const fallback = prior.attr === 'replay' ? document.querySelector('[data-replay]') : null
  ;(el || fallback)?.focus({ preventScroll: true })
}
function render() {
  const before = captureFocus(),
    rows = ledger()
  $('scenario').value = state.scene
  renderMetrics(rows)
  renderTraces()
  renderMap(rows)
  renderInspector()
  renderMotion()
  restoreFocus(before)
}
function changeFocus(id, pair) {
  stopPlayback(false)
  state.focus = state.focus === id && state.inspect === 'node' ? null : id
  state.focusPair = state.focus ? pair : null
  state.inspect = state.focus ? 'node' : 'overview'
  state.attempt = null
  render()
  if (state.focus && window.matchMedia('(max-width: 590px)').matches) revealInspector()
  say(state.focus ? `聚焦${nameOf(state.focus)}，已显示窗口分布与相关请求。` : '已回到全部路径。')
}
function revealInspector() {
  $('detail-title').focus({ preventScroll: true })
  const inspector = $('inspector').getBoundingClientRect()
  if (inspector.top < 0 || inspector.top > innerHeight * .72)
    $('inspector').scrollIntoView({ block: 'start', behavior: 'instant' })
}
function returnLevel() {
  const record = state.inspect === 'record', previous = record ? state.selected : state.focus
  stopPlayback(false)
  if (!record) state.focus = null
  state.inspect = state.focus ? 'node' : 'overview'
  state.attempt = null
  render()
  const attr = record ? 'record' : 'node'
  const target = visibleButton(attr, previous, record ? null : state.focusPair)
  if (target) {
    target.focus({ preventScroll: true })
    const rect = target.getBoundingClientRect()
    if (rect.bottom <= 0 || rect.top >= innerHeight) target.scrollIntoView({ block: 'nearest' })
  }
  say(state.focus ? `已返回${nameOf(state.focus)}的分布。` : '已回到全部路径。')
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
  if (state.playback && state.motion && !reducedMotion.matches && !document.hidden)
    playbackTimer = setTimeout(nextPlayback, 1450)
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
$('scenario').addEventListener('change', (e) => {
  stopPlayback(false)
  state.scene = e.target.value
  state.inspect = 'overview'
  state.focus = null
  state.attempt = null
  state.selected = traceIds[state.scene][0] || null
  render()
  say(`已切换至${e.target.selectedOptions[0].textContent}样例。`)
})
$('theme').addEventListener('click', () => {
  state.theme = state.theme === 'dark' ? 'light' : 'dark'
  applyTheme()
})
$('motion').addEventListener('click', () => {
  state.motion = !state.motion
  render()
  schedulePlayback()
})
$('reset-focus').addEventListener('click', returnLevel)
document.addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  if (button.dataset.window) {
    stopPlayback(false)
    state.hours = Number(button.dataset.window)
    render()
    return
  }
  if (button.dataset.node) {
    changeFocus(button.dataset.node, button.closest('[data-pair]')?.dataset.pair)
    return
  }
  if (button.hasAttribute('data-attempt')) {
    state.attempt = Number(button.dataset.attempt)
    render()
    return
  }
  if (button.dataset.record) {
    stopPlayback(false)
    state.attempt = null
    state.selected = button.dataset.record
    state.inspect = 'record'
    render()
    revealInspector()
    say('已在流向图中展开这次请求。')
    return
  }
  if (button.dataset.replay === 'start') startPlayback()
  if (button.dataset.replay === 'next') nextPlayback()
  if (button.dataset.replay === 'stop') stopPlayback()
})
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  if (state.playback) {
    stopPlayback()
    return
  }
  if (state.inspect !== 'overview') returnLevel()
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
new ResizeObserver(() => requestAnimationFrame(drawWires)).observe($('plot'))
applyTheme()
render()
