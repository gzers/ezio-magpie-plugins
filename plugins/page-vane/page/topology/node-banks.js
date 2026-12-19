'use strict'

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
    const pins = [
      ...new Set(display.pins[role].map((id) => endpoint(role, id, providerDirectory.get(id)?.name, false))),
    ]
    const candidates = new Set([...tallies.keys(), ...live.map((flow) => flow[role]).filter(Boolean), ...pins])
    if (role === 'provider' && display.showIdle)
      for (const [id, channel] of providerDirectory)
        if (channel.status === 'enabled') candidates.add(endpoint(role, id, channel.name, false))
    const byName = (a, b) => nameOf(a).localeCompare(nameOf(b)) || a.localeCompare(b)
    const ranked = [...candidates]
      .filter((id) => !pins.includes(id))
      .sort((a, b) => {
        const metric = display.sort
        return (
          (metric === 'name' ? 0 : (tallies.get(b)?.[metric] ?? 0) - (tallies.get(a)?.[metric] ?? 0)) || byName(a, b)
        )
      })
    const ordered = [...pins, ...ranked]
    const required = record
      ? role === 'client'
        ? [record.client]
        : [...record.nodes].filter((id) => id !== record.client)
      : []
    if (focus && focus !== 'gateway' && nodes[focus]?.role === role) required.push(focus)
    const visible = [...new Set([...pins, ...required])]
    const displayOrder = [...new Set([...ordered, ...required])]
    banks[role] = { visible, ordered: displayOrder, total: displayOrder.length, tallies }
  }
  return promoteActive(banks, live, display, record, focus)
}
let savedOverview
function promoteActive(banks, live, display, record, focus) {
  const roles = ['client', 'provider']
  const seats = (role) => banks[role].visible
  const fits = (role, id) => !id || seats(role).includes(id) || seats(role).length < display.limit
  const prior = savedOverview || { client: new Set(), provider: new Set() }
  const keep = (flow) => roles.every((role) => !flow[role] || prior[role].has(flow[role]))
  // Reserve both ends together before spending an open position on an idle row.
  const focused = (flow) => (record ? flow.id === record.id : focus && [flow.client, flow.provider].includes(focus))
  const rank = (flow) =>
    (focused(flow) ? 4 : 0) + (keep(flow) ? 2 : 0) + Number(roles.some((role) => seats(role).includes(flow[role])))
  for (const flow of [...live].sort((a, b) => rank(b) - rank(a))) {
    if (!roles.every((role) => fits(role, flow[role]))) continue
    for (const role of roles) if (flow[role] && !seats(role).includes(flow[role])) seats(role).push(flow[role])
  }
  for (const role of roles) {
    const bank = banks[role]
    for (const id of bank.ordered) {
      if (bank.visible.length >= display.limit) break
      if (!bank.visible.includes(id)) bank.visible.push(id)
    }
    bank.visible = bank.ordered.filter((id) => bank.visible.includes(id))
    bank.overflow = bank.ordered.filter((id) => !bank.visible.includes(id))
  }
  if (!banks.client.overflow.length && !banks.provider.overflow.length) savedOverview = null
  else if (!record && !focus)
    savedOverview = { client: new Set(banks.client.visible), provider: new Set(banks.provider.visible) }
  return banks
}
function renderNodeOverflow(banks, live) {
  const trigger = $('node-overflow-toggle'),
    list = $('node-overflow')
  const count = banks.client.overflow.length + banks.provider.overflow.length
  const hidden = live.filter(
    (f) => banks.client.overflow.includes(f.client) || banks.provider.overflow.includes(f.provider)
  )
  trigger.hidden = !count
  if (!count) {
    trigger.textContent = ''
    trigger.removeAttribute('aria-label')
    if (list.matches(':popover-open')) list.hidePopover()
    updateLiveContent(list, '')
    return
  }
  trigger.textContent = hidden.length ? `另有 ${hidden.length} 条在途` : `其他 ${count} 个节点`
  trigger.setAttribute('aria-label', `其他 ${count} 个节点，${hidden.length} 条在途，查看明细`)
  const groups = Object.entries(banks)
    .filter(([, bank]) => bank.overflow.length)
    .map(
      ([role, bank]) =>
        `<section><h4>${role === 'client' ? 'Agent' : '供应商'}</h4>${bank.overflow
          .map((id) => {
            const traffic = live.filter((f) => f[role] === id),
              history = bank.tallies.get(id)?.requests
            return `<button type="button" data-node="${id}"><span>${nameOf(id)}</span><small>${traffic.length ? flowCounts(traffic) : history ? number(history) + ' 已归档' : '暂无归档'}</small></button>`
          })
          .join('')}</section>`
    )
    .join('')
  updateLiveContent(
    list,
    (hidden.length ? `<section><h4>在途请求 · ${hidden.length}</h4>${activityButtons(hidden)}</section>` : '') + groups
  )
}
