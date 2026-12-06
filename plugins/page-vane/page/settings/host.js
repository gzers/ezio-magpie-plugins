'use strict'

// Service documents are sandboxed by Magpie. Use the same scoped messages as the host bridge.
const vaneHost = (() => {
  if (window.parent === window) return null
  const pending = new Map()
  let sequence = 0
  addEventListener('message', event => {
    const message = event.data
    if (event.source !== parent || message?.magpie !== 1 || !pending.has(message.id)) return
    const settle = pending.get(message.id)
    pending.delete(message.id)
    settle(message)
  })
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = `vane-${++sequence}`
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(Error('Magpie 未响应。'))
    }, 4000)
    pending.set(id, ({ error, result }) => {
      clearTimeout(timer)
      if (error) reject(Error(error))
      else resolve(result)
    })
    parent.postMessage({ magpie: 1, id, method, params }, '*')
  })
  return {
    providers: () => call('read', { name: 'providers:list' }),
    options: () => call('options.get'),
    save: options => call('options.set', { options }),
  }
})()
