'use strict'

const dayMs = 86400000
let zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const dateParts = at => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short' }).format(at)
const clockStamp = at => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, timeStyle: 'medium' }).format(at)
const shortStamp = at => `${dateParts(at).slice(5).replace('-', '.')} ${clockStamp(at).slice(0, 5)}`
const periodNames = { '1': '近 1 小时', '6': '近 6 小时', '24': '近 24 小时', today: '今天', yesterday: '昨天', '7d': '近 7 天', '30d': '近 30 天', all: '全部', custom: '自定日期' }

function shiftDay(day, amount) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + amount * dayMs).toISOString().slice(0, 10)
}
function midnight(day) {
  // Locate the first real instant of the local date, including at DST transitions.
  const utc = Date.parse(`${day}T00:00:00Z`)
  let lower = utc - dayMs, upper = utc + dayMs
  while (upper - lower > 1) {
    const at = Math.floor((lower + upper) / 2)
    if (dateParts(at) < day) lower = at
    else upper = at
  }
  return upper
}
function validDay(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && shiftDay(day, 0) === day
}
function readPeriod(key, from, to) {
  if (!Object.hasOwn(periodNames, key)) key = '24'
  const now = Date.now(), today = dateParts(now)
  let start, end = Infinity, request = key
  if (key === 'custom') {
    if (!validDay(from) || !validDay(to) || from > to || to > today) return readPeriod('24')
    start = midnight(from)
    end = midnight(shiftDay(to, 1))
    request = `${from}..${to}`
  } else if (key === 'all') start = -Infinity
  else if (key === 'yesterday') {
    const day = shiftDay(today, -1)
    start = midnight(day)
    end = midnight(today)
    request = `${day}..${day}`
  } else if (key === 'today' || key.endsWith('d')) {
    start = midnight(shiftDay(today, key === 'today' ? 0 : 1 - parseInt(key, 10)))
  } else {
    start = now - Number(key) * 3600000
    request = `last:${key}h`
  }
  return { key, start, end, from, to, request, label: periodNames[key], live: end > now }
}
function inPeriod(time) {
  return time >= state.period.start && time < state.period.end
}
function applyPeriod(period, { updateURL = true } = {}) {
  stopPlayback(false)
  state.period = period
  if (updateURL) {
    // Preserve the range if the page must reload after a host service handover.
    const url = new URL(location.href)
    url.searchParams.set('window', period.key)
    for (const key of ['from', 'to']) {
      if (period[key]) url.searchParams.set(key, period[key])
      else url.searchParams.delete(key)
    }
    try { history.replaceState(null, '', url) } catch { /* An opaque host can disallow history writes. */ }
  }
  selectArchive()
  if (state.inspect === 'record' && !filteredIds().includes(state.selected)) {
    state.inspect = state.focus ? 'node' : 'overview'
    state.attempt = null
  }
  if (state.focus) {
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
  for (const input of [from, to]) input.max = dateParts(Date.now())
  picker.addEventListener('beforetoggle', event => {
    const open = event.newState === 'open'
    trigger.setAttribute('aria-expanded', String(open))
    if (open) {
      for (const input of [from, to]) input.max = dateParts(Date.now())
      from.value = state.period.from || dateParts(Date.now())
      to.value = state.period.to || dateParts(Date.now())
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
