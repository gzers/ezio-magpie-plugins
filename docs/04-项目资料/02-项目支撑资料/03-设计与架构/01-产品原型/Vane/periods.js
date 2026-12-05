'use strict'

// The offline archive uses a fixed Shanghai clock, including when opened in another time zone.
const fixtureDay = '2026-12-04'
const fixtureNow = Date.parse(`${fixtureDay}T17:42:00+08:00`)
const dayMs = 86400000
const midnight = (day) => Date.parse(`${day}T00:00:00+08:00`)
const fixtureToday = midnight(fixtureDay)
const periodNames = { '1': '近 1 小时', '6': '近 6 小时', '24': '近 24 小时', today: '今天', yesterday: '昨天', '7d': '近 7 天', '30d': '近 30 天', all: '全部', custom: '自定日期' }
function shanghaiStamp(at) {
  return new Date(at + 8 * 3600000).toISOString().slice(5, 16).replace('-', '.').replace('T', ' ')
}
function validDay(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(midnight(day)) &&
    new Date(midnight(day) + 8 * 3600000).toISOString().startsWith(day + 'T')
}
function readPeriod(key, from, to) {
  if (!Object.hasOwn(periodNames, key)) key = '24'
  let start, end = fixtureNow + 1
  if (key === 'custom') {
    if (!validDay(from) || !validDay(to) || from > to || to > fixtureDay) return readPeriod('24')
    start = midnight(from)
    end = Math.min(end, midnight(to) + dayMs)
  } else if (key === 'all') {
    start = -Infinity
  } else if (key === 'yesterday') {
    start = fixtureToday - dayMs
    end = fixtureToday
  } else if (key === 'today' || key.endsWith('d')) {
    const days = key === 'today' ? 1 : parseInt(key, 10)
    start = fixtureToday - (days - 1) * dayMs
  } else {
    start = fixtureNow - Number(key) * 3600000
  }
  return { key, start, end, from, to, label: periodNames[key], live: end > fixtureNow }
}
function inPeriod(time) {
  return time >= state.period.start && time < state.period.end
}
function applyPeriod(period) {
  stopPlayback(false)
  state.period = period
  if (state.inspect === 'record' && !filteredIds().includes(state.selected)) {
    state.inspect = state.focus ? 'node' : 'overview'
    state.attempt = null
  }
  if (state.focus && !ledger().some(row => row.count > 0 && (state.focus === 'gateway' || row.client === state.focus || row.provider === state.focus))) {
    state.focus = state.focusPair = null
    state.relatedOpen = false
    state.inspect = 'overview'
  }
  const picker = $('period-picker')
  if (picker.matches(':popover-open')) picker.hidePopover()
  render()
  $('period-toggle').focus({ preventScroll: true })
  say(`统计窗口已切换为${period.label}。`)
}
function preparePeriodPicker() {
  const picker = $('period-picker'), trigger = $('period-toggle'), form = $('period-form')
  const from = form.elements.from, to = form.elements.to
  for (const key of ['all', 'today', 'yesterday', '1', '6', '24', '7d', '30d']) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.window = key
    button.textContent = periodNames[key]
    picker.querySelector('.period-presets').append(button)
  }
  const align = () => {
    const r = trigger.getBoundingClientRect()
    picker.style.left = `${Math.max(8, Math.min(innerWidth - picker.offsetWidth - 8, r.right - picker.offsetWidth))}px`
    picker.style.top = `${Math.max(8, Math.min(innerHeight - picker.offsetHeight - 8, r.bottom + 6))}px`
  }
  for (const input of [from, to]) input.max = fixtureDay
  picker.addEventListener('beforetoggle', event => {
    const open = event.newState === 'open'
    trigger.setAttribute('aria-expanded', String(open))
    if (open) {
      from.value = state.period.from || fixtureDay
      to.value = state.period.to || fixtureDay
      to.setCustomValidity('')
    }
  })
  picker.addEventListener('toggle', () => { if (picker.matches(':popover-open')) align() })
  form.addEventListener('input', () => to.setCustomValidity(''))
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    to.setCustomValidity(from.value > to.value ? '结束日期须等于或晚于开始日期' : '')
    if (form.reportValidity()) applyPeriod(readPeriod('custom', from.value, to.value))
  })
  window.addEventListener('resize', () => { if (picker.matches(':popover-open')) align() })
}
