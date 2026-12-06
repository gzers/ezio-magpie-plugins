'use strict'

function filteredIds() {
  return Object.values(traces).filter(item => {
    if (!(item.status === 'active' && state.period.live) && !inPeriod(item.at)) return false
    return !state.focus || state.focus === 'gateway' ||
      [item.client, item.target, ...item.tries.map(t => t.target)].includes(state.focus)
  }).sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.at - a.at).map(item => item.id)
}
function traceStatus(item) {
  return connection === 'offline' && item.status === 'active' ? 'stale' : item.status
}
function emptyCard(title, text) {
  return `<div class="list-empty">${icon('branch')}<h3>${title}</h3><p>${text}</p></div>`
}
function renderTraces() {
  const ids = filteredIds(), active = new Map(liveFlows().map(flow => [flow.id, flow]))
  if (!ids.includes(state.selected)) {
    state.selected = ids[0] || null
    state.attempt = null
  }
  $('requests').innerHTML = ids.length
    ? [...new Set([...ids.slice(0, 5), ...(state.inspect === 'record' ? [state.selected] : [])])].filter(Boolean)
        .map((id) => {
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
            ? `${nodeImage(item.client)}${nameOf(item.client)} ${arrow} ${nodeImage(item.target)}${nameOf(item.target)}`
            : `<i style="--node-color:${nodeColor(item.client)}" aria-hidden="true"></i>${nameOf(item.client)} ${arrow} ${nameOf(item.target)}`
          return `<button type="button" class="request" data-record="${id}" aria-pressed="${state.inspect === 'record' && state.selected === id}" aria-controls="inspector"><time class="time" title="${item.date} ${item.time}">${item.date ? item.date.slice(5).replace('-', '.') + ' ' + item.time.slice(0, 5) : item.time}</time><span class="request-route">${routeLabel}</span><span class="request-model">${item.model || '模型未记录'}</span><span class="request-duration">${duration}</span><span class="status ${status}"${activeFlow ? ` data-phase="${activeFlow.phase}"` : ''}>${activeFlow ? directionLabel(activeFlow) : statusLabels[status]}</span>${icon('arrow')}</button>`
        })
        .join('')
    : emptyCard(
        '没有保留的请求记录',
        state.focus ? '当前节点没有对应的近期跟踪。' : '有近期跟踪时，可以在这里查看路由尝试。',
      )
  $('trace-note').textContent =
    connection === 'offline' && state.period.live
      ? (snapshotAt ? `保留 ${clockStamp(snapshotAt)} 的最近快照。` : '等待 Magpie 网关。')
      : archiveState === 'loading' ? '正在计算归档路径与首内容 P50。'
      : archiveState === 'error' ? '归档明细暂不可用，正在重试。' : ''
}
function renderLedgerView() {
  const paths = state.ledgerView === 'paths' && !$('plot').hidden
  $('requests').hidden = paths
  $('mobile-map').hidden = !paths
  const dock = $('history')
  const title = paths ? '路径明细' : '最近请求'
  const related = portraitDock() && state.inspect === 'node' && state.relatedOpen
  dock.setAttribute('aria-label', related ? `${nameOf(state.focus)} · ${title}` : title)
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
  const share = prompt.window ? Math.round(prompt.tokens / prompt.window * 100) : null
  const parts = [...prompt.parts, ...(prompt.window ? [['剩余空间', Math.max(0, prompt.window - prompt.tokens), 'neutral']] : [])]
  const segments = parts.map(([label, count, color]) => `<i style="flex:${count};background:var(--${color})" title="${label} ${number(count)}"></i>`).join('')
  const legend = parts.map(([label, count, color]) => `<span style="--part:var(--${color})">${label} <b>${(count / 1000).toFixed(1)}K</b></span>`).join('')
  return `<section class="context-pane"><div class="context-title"><strong>${share === null ? '—' : `${share}%`}</strong><span>${compact(prompt.tokens)}${prompt.window ? ` / ${compact(prompt.window)}` : ''} · 总量${prompt.counted ? '已计数' : '估算'}</span></div><div class="context-strip" aria-hidden="true">${segments}</div><div class="context-legend" aria-label="分类估算与剩余空间">${legend}</div><small class="context-item">分类为估算 · 最大项 ${prompt.largest}</small></section>`
}
function renderDetail() {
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
  const model = `<div class="model-pair"${item.swapped ? ' title="上游请求与厂商回报的模型不同"' : ''}><div><small>客户端请求模型</small><code>${item.model || '未记录'}</code></div>${icon('arrow')}<div><small>厂商回报模型</small><code>${item.served || (status === 'active' ? '转发中，尚未确认' : '未记录')}</code></div></div>`
  const completed = ['ok', 'fallback', 'failure', 'retry', 'cancel'].includes(status) && item.tries.length > 0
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
          const stepMark = lensStudy ? nodeImage(attempt.target) : ''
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
  if (compact && lastView && lastView !== view && state.motion && !reducedMotion) {
    $('trace-detail').querySelector('.detail-body').animate([{ opacity: .35 }, { opacity: 1 }], { duration: 160 })
  }
}
