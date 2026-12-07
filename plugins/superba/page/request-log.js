'use strict'

{
  const log = document.querySelector('.request-log')
  const list = log.querySelector('#request-rows')
  const scroll = log.querySelector('#request-scroll')
  const empty = log.querySelector('#request-empty')
  const filter = log.querySelector('#request-filter')
  const follow = log.querySelector('#request-follow')
  const latest = log.querySelector('#request-latest')
  const formatter = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  const records = []
  let following = true
  let unseen = 0
  const atBottom = () => scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 3
  const matches = record => filter.value === 'all' || (filter.value === 'native' ? record.native : record.failed)
  const element = (tag, text, className = '') => {
    const node = document.createElement(tag)
    node.textContent = text
    node.className = className
    return node
  }

  function row({ time, operation, detail, result, duration, failed }) {
    const entry = element('li', '', 'request-row')
    const stamp = element('time', formatter.format(time))
    stamp.dateTime = new Date(time).toISOString()
    const operationCell = element('span', operation, 'request-operation')
    if (detail) operationCell.append(element('small', detail))
    const resultCell = element('span', result, 'request-result')
    if (duration) resultCell.append(element('small', duration < 1000 ? `${duration} ms` : `${(duration / 1000).toFixed(2)} s`))
    resultCell.toggleAttribute('data-failed', Boolean(failed))
    entry.append(stamp, operationCell, resultCell)
    return entry
  }

  function updateControls() {
    empty.hidden = list.childElementCount > 0
    empty.textContent = records.length ? '没有符合当前筛选的记录。' : '暂无记录。请求经 Superba 后会显示在这里。'
    follow.setAttribute('aria-pressed', String(following))
    latest.hidden = following
    latest.textContent = unseen ? `回到最新 · ${unseen} 条新记录` : '回到最新'
  }

  function goLatest() {
    following = true
    unseen = 0
    scroll.scrollTop = scroll.scrollHeight
    updateControls()
  }

  function rebuild() {
    list.replaceChildren(...records.filter(matches).map(row))
    goLatest()
  }
  mountVaneSelects(log)
  filter.addEventListener('change', rebuild)
  scroll.addEventListener('scroll', () => {
    if (log.hidden) return
    if (atBottom() && !following) goLatest()
    else if (!atBottom() && following) { following = false; updateControls() }
  })
  follow.onclick = () => {
    if (!following) goLatest()
    else { following = false; updateControls() }
  }
  latest.onclick = goLatest
  window.addEventListener('superba-settings-tab', ({ detail }) => {
    if (detail === 'tab-log' && following) goLatest()
  })
  let serial = ''
  window.updateRequestLog = next => {
    const snapshot = JSON.stringify(next)
    if (serial === snapshot) return
    serial = snapshot
    const previous = new Set(records.map(record => record.id))
    const top = scroll.scrollTop
    records.splice(0, records.length, ...next)
    const visible = records.filter(matches)
    const oldRows = new Map([...list.children].map(node => [Number(node.dataset.id), node]))
    const anchor = [...list.children].find(node => node.offsetTop + node.offsetHeight > top + list.offsetTop)
    const oldOffset = anchor?.offsetTop
    list.replaceChildren(...visible.map(record => {
      const element = row(record)
      element.dataset.id = record.id
      if (!previous.has(record.id) && !following) unseen++
      if (!oldRows.has(record.id)) element.classList.add('request-arrival')
      return element
    }))
    if (following && !log.hidden) goLatest()
    else {
      const replacement = anchor && list.querySelector(`[data-id="${anchor.dataset.id}"]`)
      if (!log.hidden) scroll.scrollTop = replacement ? top + replacement.offsetTop - oldOffset : top
      updateControls()
    }
  }
  updateControls()
}
