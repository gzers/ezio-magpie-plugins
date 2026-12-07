'use strict'

;(() => {
  const samples = {
    single: { bytes: [3384], firstText: 12200, effort: 'high' },
    fallback: {
      reason: '开发组按候选顺序尝试。GZGG-NewApi 返回 429 后，Krill-1 接手并完成答复。',
      excluded: ['A6api', '候选模型的上下文窗口不足'],
      offsets: [0, 1490], bytes: [1290, 568], firstText: 2940, speed: 568, effort: 'high', tier: '默认',
      selected: ['GZGG-NewApi/gpt-6.2-astra', 'Krill-1/gpt-6.2-astra'],
      prompt: { window: 128000, tokens: 6870, counted: true, parts: [
        ['工具结果', 3400, 'teal'], ['会话内容', 1440, 'blue'], ['系统提示词', 1040, 'gold'], ['工具', 530, 'purple'], ['文件', 460, 'coral'],
      ] },
      items: [['工具结果', 'exec_command ×4', 2800], ['会话内容', '最近 3 轮', 1440], ['系统提示词', 'Agent 指令', 1040], ['工具结果', 'read_file ×2', 600]],
    },
    reported: {
      reason: '本次仅有 1 个候选 Key，首次尝试已答复。', firstText: 1240, effort: 'max', speed: 181,
      selected: ['GZGG-NewApi/gxlq-local-deepseek-flash'],
      items: [['工具结果', 'exec_command ×98', 240000], ['技能', '技能定义', 40300], ['会话内容', '更早的 82 轮', 31700]],
    },
  }
  const readings = new Map()
  const rowMarkup = new WeakMap()
  const detailParts = new Map()
  let renderedRequest
  const exampleScenes = { single: 'normal', fallback: 'normal', partial: 'shared', reported: 'normal' }
  const escape = value => String(value ?? '').replace(/[&<>"']/g, letter => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[letter])
  const clock = value => Number.isFinite(value) ? millis(value) : '未记录'
  const milliseconds = value => value == null ? null : Math.round(value * 1000)
  const facts = rows => `<dl class="ir-facts">${rows.map(([label, value, emphasis]) => `<div><dt>${label}</dt><dd${emphasis ? ' data-emphasis' : ''}>${escape(value ?? '未记录')}</dd></div>`).join('')}</dl>`
  const segments = (parts, label) => `<div class="ir-segments" role="img" aria-label="${label}">${parts.map(([, value, color]) => `<i style="--amount:${value};--ink:var(--${color})"></i>`).join('')}</div>`
  function key(parts, format) {
    return `<ul class="ir-key">${parts.map(([label, value, color]) => `<li><i style="--ink:var(--${color})"></i>${label} <b>${format(value)}</b></li>`).join('')}</ul>`
  }
  function attemptTimeline(item, sample, index, step) {
    if (!item.tries.length) return ''
    const total = milliseconds(item.duration)
    const offsets = sample.offsets ?? (item.tries.length === 1 ? [0] : null)
    const timed = total > 0 && offsets?.length === item.tries.length
    const rows = item.tries.map((attempt, i) => {
      const pending = step && (i > index || (i === index && !step.terminal))
      const status = pending ? (i === index ? '已发出' : '等待回放') : attempt.httpStatus === 429 ? '429 限流' :
        ({ ok: '已答复', bad: '失败', active: '进行中' })[attempt.state] || attempt.result
      const lane = timed ? `<span class="ir-lane" aria-hidden="true">${pending ? '' : `<i style="--start:${100 * offsets[i] / total}%;--length:${100 * attempt.ms / total}%"></i>`}</span>` : ''
      const fullTime = timed && !pending ? `，发起于 ${clock(offsets[i])}，耗时 ${clock(attempt.ms)}` : ''
      const seat = attempt.seat ? ` · ${attempt.seat}` : ''
      return `<li><button type="button" class="ir-attempt" data-timing-attempt="${i}" data-outcome="${pending ? '' : attempt.state}" aria-pressed="${i === index}"${step ? ' disabled' : ''} aria-label="尝试 ${i + 1}，${escape(nameOf(attempt.target) + seat)}，${escape(status + fullTime)}">
        <span class="ir-attempt-name"><img src="${glyphSrc(nodes[attempt.target].file)}" alt=""><span>${escape(nameOf(attempt.target))}${seat ? `<small>${escape(seat)}</small>` : ''}</span></span>
        <span class="ir-outcome">${escape(status)}</span>${lane}<time>${pending || attempt.ms == null ? '—' : clock(attempt.ms)}</time></button></li>`
    })
    const canReplay = ['ok', 'fallback', 'failure', 'retry'].includes(traceStatus(item))
    const actions = step ? `<span class="ir-muted">${state.playback.index + 1} / ${state.playback.steps.length}</span><button data-replay="next" type="button">下一步</button><button data-replay="stop" type="button">停止</button>` :
      canReplay ? '<button data-replay="start" type="button">回放</button>' : ''
    return `<section class="ir-section" aria-label="路由尝试">
      <div class="ir-section-head"><h4>路由尝试 <small>${item.tries.length} 次</small></h4><div class="ir-actions">${actions}</div></div>
      ${timed ? `<div class="ir-axis"><span>自请求发起</span><span class="ir-axis-track">0 <span>${clock(total)}</span></span></div>` : ''}
      <ol class="ir-attempts"${timed ? ' data-timed' : ''}>${rows.join('')}</ol>
    </section>`
  }
  function attemptTiming(attempt, sample, index, step) {
    if (!attempt || (step && !step.terminal)) return ''
    const note = `<p class="ir-attempt-note">${escape(attempt.result)}</p>`
    if (!attempt.net) return note
    const [gateway, network] = attempt.net
    const head = sample.bytes?.[index]
    const parts = [['网关', gateway, 'purple'], ['连接与发送', network, 'gold']]
    if (head != null) {
      parts.push(['等待首字节', head - gateway - network, 'blue'])
      if (attempt.first != null) parts.push(['首字节至首内容', attempt.first - head, 'teal'], ['后续输出', attempt.ms - attempt.first, 'coral'])
      else parts.push(['其余耗时', attempt.ms - head, 'muted'])
    } else parts.push(['其余耗时', attempt.ms - gateway - network, 'muted'])
    const available = parts.filter(([, value]) => value > 0)
    return `<div class="ir-timing">${note}${segments(available, '这次尝试的耗时分布')}${key(available, clock)}</div>`
  }
  function modelChain(item, sample, index, step) {
    const attempt = item.tries[index]
    const sent = attempt?.upstream
    const selected = sample.selected?.[index]
    const reported = step && !step.terminal ? null : attempt?.served || (index === item.tries.length - 1 ? item.served : null)
    const mismatch = sent && reported && sent !== reported
    const rows = [['客户端请求', item.model]]
    if (selected && selected !== sent) rows.push(['选定模型', selected])
    if (sent) rows.push([selected === sent ? '选定并发出' : '发往上游', sent])
    if (attempt || reported) rows.push(['厂商回报', reported, mismatch])
    return `<section class="ir-section ir-model" aria-label="模型链路"><div class="ir-section-head"><h4>模型链路</h4>${mismatch ? '<span class="ir-warning">回报名称有差异</span>' : ''}</div>${facts(rows)}</section>`
  }
  function requestUsage(item, sample) {
    if (!item.usage?.length) return ''
    const totals = item.usage.reduce(([input, read, write, output], u) => [input + u.input, read + u.read, write + u.write, output + u.output], [0, 0, 0, 0])
    const [input, read, write, output] = totals
    const prompt = input + read + write
    const hit = prompt ? `${(100 * read / prompt).toFixed(2)}%` : null
    const fields = [['非缓存输入', number(input)], ['缓存读取', number(read)], ['缓存写入', number(write)], ['输出', number(output)], ['缓存命中', hit]]
    if (sample.effort) fields.push(['推理强度', sample.effort])
    if (sample.tier) fields.push(['服务档位', sample.tier])
    if (sample.speed) fields.push(['输出速度', `${sample.speed} tok/s`])
    const summary = `${compact(prompt + output)} Token${hit ? ` · 缓存 ${hit}` : ''}${sample.speed ? ` · ${sample.speed} tok/s` : ''}`
    return `<details class="ir-disclosure" data-pane="usage"><summary><strong>请求用量</strong><span>${summary}</span></summary>${facts(fields)}</details>`
  }
  function requestContext(prompt, items = []) {
    if (!prompt) return ''
    const share = Math.round(100 * prompt.tokens / prompt.window)
    return `<details class="ir-disclosure" data-pane="context"><summary><strong>上下文</strong><span>${compact(prompt.tokens)} / ${compact(prompt.window)} Token · ${share}%</span></summary>
      <div class="ir-capacity" role="progressbar" aria-label="上下文已用空间" aria-valuenow="${share}" aria-valuemin="0" aria-valuemax="100"><i style="--share:${share}%"></i></div>
      <p class="ir-muted">总量${prompt.counted ? '已计数' : '为估算'} · 剩余 ${number(prompt.window - prompt.tokens)} Token</p>
      ${segments(prompt.parts, '输入按类别分布')}${key(prompt.parts, number)}
      ${items.length ? `<ul class="ir-context-items">${items.map(([type, label, value]) => `<li><span>${escape(label)} <small>${escape(type)}</small></span><b>${number(value)}</b></li>`).join('')}</ul>` : ''}
      <p class="ir-muted">分类与明细 Token 为估算。</p>
    </details>`
  }
  function renderRequests(ids, markup, empty) {
    const list = $('requests'), detail = $('trace-detail')
    const node = state.focus
    const expanded = node && state.inspect === 'record' ? state.selected : null
    if ((!expanded || !ids.includes(expanded)) && detail.parentElement === list) {
      $('ir-node-detail').after(detail)
    }
    if (!ids.length) {
      delete list.dataset.node
      if (!list.firstElementChild?.classList.contains('list-empty') || list.firstElementChild.outerHTML !== empty) list.innerHTML = empty
      return
    }
    const existing = new Map([...list.querySelectorAll(':scope > [data-record]')].map(button => [button.dataset.record, button]))
    const rows = new Map(ids.map((id, i) => {
      const pressed = state.inspect === 'record' && id === state.selected
      let button = existing.get(id)
      if (!button || rowMarkup.get(button) !== markup[i]) {
        const template = document.createElement('template')
        template.innerHTML = markup[i]
        const next = template.content.firstElementChild
        if (button) {
          for (const [index, child] of [...button.children].entries()) {
            const updated = next.children[index]
            if (!child.isEqualNode(updated)) child.replaceWith(updated.cloneNode(true))
          }
        } else button = next
        rowMarkup.set(button, markup[i])
      }
      const activeAttribute = node ? 'aria-expanded' : 'aria-pressed'
      if (button.getAttribute(activeAttribute) !== String(pressed)) button.setAttribute(activeAttribute, String(pressed))
      button.removeAttribute(node ? 'aria-pressed' : 'aria-expanded')
      const target = node ? (pressed ? 'trace-detail' : null) : 'inspector'
      if (target && button.getAttribute('aria-controls') !== target) button.setAttribute('aria-controls', target)
      if (!target) button.removeAttribute('aria-controls')
      return [id, button]
    }))
    // Keep existing rows in place while one of them is being read. Incoming
    // requests take the next available positions until the row is closed.
    const order = expanded && list.dataset.node === node
      ? [...existing.keys()].filter(id => rows.has(id)).concat(ids.filter(id => !existing.has(id)))
      : ids
    list.dataset.node = node || ''
    const children = order.flatMap(id => id === expanded ? [rows.get(id), detail] : [rows.get(id)])
    let sibling = list.firstElementChild
    for (const child of children) {
      if (child === sibling) sibling = sibling.nextElementSibling
      else list.insertBefore(child, sibling)
    }
    while (sibling) {
      const next = sibling.nextElementSibling
      sibling.remove()
      sibling = next
    }
  }
  function revealRequest(id, expanded = true) {
    const row = visibleButton('record', id)
    if (!row) return
    const viewport = $('ir-node-detail')
    const visible = viewport.getBoundingClientRect(), button = row.getBoundingClientRect()
    const end = expanded ? button.bottom + 80 : button.bottom
    if (button.top < visible.top) viewport.scrollTop += button.top - visible.top
    else if (end > visible.bottom) viewport.scrollTop += end - visible.bottom
    row.focus({ preventScroll: true })
  }
  function capture() {
    const detail = $('trace-detail')
    const request = detail.dataset.request
    if (!request || $('chart').dataset.inspect !== 'record') return
    const previous = readings.get(request)
    const attempt = Number(detail.querySelector('.ir-attempt[aria-pressed=true]')?.dataset.timingAttempt)
    readings.set(request, {
      attempt: detail.dataset.replaying === 'true' || !Number.isInteger(attempt) ? previous?.attempt : attempt,
      open: new Set([...detail.querySelectorAll('details[open]')].map(pane => pane.dataset.pane)),
      scroll: detail.parentElement === $('requests') ? previous?.scroll : detail.scrollTop,
    })
  }
  function drawPart(name, markup, openPanes) {
    const part = detailParts.get(name)
    if (part.markup === markup) return
    part.markup = markup
    const focused = part.element.contains(document.activeElement) && document.activeElement.matches('summary')
    part.element.innerHTML = markup
    const disclosure = part.element.querySelector('details')
    if (disclosure) disclosure.open = openPanes.has(disclosure.dataset.pane)
    if (focused) disclosure?.querySelector('summary')?.focus({ preventScroll: true })
  }
  function updateSpeed() {
    const reading = $('trace-detail').querySelector('[data-ir-speed]')
    if (!reading || state.inspect !== 'record') return
    const flow = liveFlows().find(entry => entry.id === state.selected)
    const rate = flow && observedModelRate(flow)
    const value = Number.isFinite(rate) ? `约 ${Math.round(rate)} tok/s` : '待测'
    if (reading.textContent !== value) reading.textContent = value
  }
  function renderInlineDetail(item) {
    const detail = $('trace-detail')
    const sample = samples[state.selected] || {}
    const step = playbackStep()
    const index = step?.attempt ?? state.attempt ?? item.tries.length - 1
    const status = traceStatus(item)
    const label = ({ fallback: '改道后答复', partial: '仅有账本', retry: '换席后答复' })[status] || statusLabels[status]
    const isAccordion = detail.parentElement === $('requests')
    $('chart').dataset.routeCoverage = item.tries.length ? 'trace' : 'ledger'
    if (!isAccordion) {
      $('detail-kind').textContent = ''
      $('detail-meta').innerHTML = `<span class="ir-status" data-outcome="${status}">${escape(label)}</span><time>${escape([item.date?.slice(5), item.time].filter(Boolean).join(' '))}</time>`
    }
    const reading = readings.get(state.selected)
    const openPanes = reading?.open ?? new Set(['usage'])
    const metrics = [['总耗时', milliseconds(item.duration)], ['首内容', milliseconds(item.ttft)], ['首次正文', sample.firstText]].filter(([, value]) => value != null)
    const responding = status === 'active' && item.phase === 'responding'
    if (renderedRequest !== state.selected) {
      detailParts.clear()
      detail.replaceChildren()
    }
    detail.dataset.request = state.selected
    detail.dataset.replaying = String(Boolean(step))
    const parts = {
      summary: metrics.length || responding ? `<dl class="ir-metrics">${metrics.map(([name, value]) => `<div><dt>${name}</dt><dd>${clock(value)}</dd></div>`).join('')}${responding ? '<div><dt>回传速度</dt><dd data-ir-speed>待测</dd></div>' : ''}</dl>` : '',
      reason: `<p class="ir-reason">${escape(item.tries.length ? sample.reason || item.order : '尝试过程未留存，可查看归属渠道、请求模型与已保存的计时。')}</p>`,
      attempts: attemptTimeline(item, sample, index, step),
      timing: attemptTiming(item.tries[index], sample, index, step),
      excluded: sample.excluded ? `<details class="ir-disclosure ir-excluded" data-pane="excluded"><summary><strong>未入选候选</strong><span>${escape(sample.excluded[0])}</span></summary><p>${escape(sample.excluded[1])}</p></details>` : '',
      model: modelChain(item, sample, index, step),
      usage: requestUsage(item, sample),
      context: requestContext(sample.prompt || item.prompt, sample.items),
    }
    if (!detailParts.size) {
      const content = document.createElement('div')
      content.className = 'ir-content'
      for (const name of Object.keys(parts)) {
        const element = document.createElement('div')
        detailParts.set(name, { element, markup: null })
        content.append(element)
      }
      detail.append(content)
    }
    for (const [name, markup] of Object.entries(parts)) drawPart(name, markup, openPanes)
    if (!isAccordion) detail.scrollTop = reading?.scroll ?? 0
    renderedRequest = state.selected
    updateSpeed()
  }
  function showExample(id) {
    if (!Object.hasOwn(exampleScenes, id)) return
    resetScene(exampleScenes[id])
    state.period = readPeriod(id === 'reported' ? 'all' : '24')
    openRecord(id)
  }
  function layout() {
    const node = Boolean(state.focus)
    const body = $('ir-node-detail')
    const history = $('history')
    const target = node ? body : $('chart')
    if (history.parentElement !== target) {
      target.append(history)
      if (node) body.scrollTop = 0
    }
    body.hidden = !node
    $('ir-related-title').hidden = !node
    history.querySelector('.ledger-switch').hidden = node
  }
  function reopenableRequest() {
    const request = $('trace-detail').dataset.request
    return state.inspect === 'overview' && filteredIds().includes(request) ? request : null
  }
  window.vaneRouteDetail = {
    render: renderInlineDetail,
    layout,
    capture,
    renderRequests,
    revealRequest,
    updateSpeed,
    lastAttempt: request => readings.get(request)?.attempt,
    showExample,
    reopenableRequest,
    reopen() {
      const request = reopenableRequest()
      if (request) openRecord(request)
    },
  }
})()
