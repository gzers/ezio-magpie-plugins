'use strict'
;(() => {
  let active,
    openDelay,
    closeDelay,
    seq = 0
  const icon = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.55"><circle cx="10" cy="10" r="8.5"/><path d="M7.5 7.5a2.52 2.37 0 1 1 3.74 2.07c-.95.54-1.24.99-1.24 1.96"/><circle cx="10" cy="14.2" r=".98" fill="currentColor" stroke="none"/></svg>`
  function dismiss() {
    clearTimeout(openDelay)
    clearTimeout(closeDelay)
    if (!active) return
    const { trigger, pop, observer } = active
    active = null
    observer.disconnect()
    trigger.setAttribute('aria-expanded', 'false')
    trigger.removeAttribute('data-pinned')
    if (pop.matches(':popover-open')) pop.hidePopover()
  }
  function position() {
    if (!active) return
    const { trigger, pop } = active
    const r = trigger.getBoundingClientRect()
    const w = document.documentElement.clientWidth,
      h = window.innerHeight
    if (!trigger.isConnected || r.bottom <= 0 || r.top >= h || !r.width) return dismiss()
    const gap = 9,
      edge = 10
    const below = h - r.bottom - gap - edge,
      above = r.top - gap - edge
    const top = below < pop.scrollHeight + 2 && above > below
    pop.style.maxHeight = Math.max(0, top ? above : below) + 'px'
    const left = Math.max(edge, Math.min(w - pop.offsetWidth - edge, r.left + r.width / 2 - 24))
    pop.style.left = Math.round(left) + 'px'
    pop.style.top = Math.round(top ? r.top - gap - pop.offsetHeight : r.bottom + gap) + 'px'
  }
  function open(trigger, pop, pin = false) {
    clearTimeout(closeDelay)
    clearTimeout(openDelay)
    if (active?.trigger !== trigger) {
      dismiss()
      const observer = new ResizeObserver(position)
      active = { trigger, pop, observer }
      pop.showPopover()
      trigger.setAttribute('aria-expanded', 'true')
      observer.observe(trigger)
      observer.observe(pop)
    }
    if (pin) trigger.setAttribute('data-pinned', '')
    position()
  }
  const pinned = () => active?.trigger.hasAttribute('data-pinned')
  function leave() {
    clearTimeout(openDelay)
    clearTimeout(closeDelay)
    if (!pinned())
      closeDelay = setTimeout(() => {
        if (!pinned() && !active?.pop.matches(':hover') && !active?.trigger.matches(':hover, :focus-visible'))
          dismiss()
      }, 160)
  }
  function mount(trigger, content) {
    if (trigger.hasAttribute('aria-controls')) return
    const pop = document.createElement('span')
    pop.className = 'help-tip-pop'
    pop.id = 'field-help-' + ++seq
    pop.setAttribute('popover', 'manual')
    pop.setAttribute('role', 'tooltip')
    pop.append(content)
    trigger.type = 'button'
    trigger.classList.add('help-tip-trigger')
    trigger.innerHTML = icon
    trigger.setAttribute('aria-controls', pop.id)
    trigger.setAttribute('aria-describedby', pop.id)
    trigger.setAttribute('aria-expanded', 'false')
    trigger.after(pop)
    trigger.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch' || pinned()) return
      clearTimeout(closeDelay)
      clearTimeout(openDelay)
      openDelay = setTimeout(() => {
        if (trigger.isConnected) open(trigger, pop)
      }, 300)
    })
    trigger.addEventListener('pointerleave', leave)
    pop.addEventListener('pointerenter', () => clearTimeout(closeDelay))
    pop.addEventListener('pointerleave', leave)
    trigger.addEventListener('focus', () => {
      if (trigger.matches(':focus-visible')) open(trigger, pop)
    })
    trigger.addEventListener('blur', leave)
    trigger.addEventListener('click', () => {
      if (active?.trigger === trigger && pinned()) dismiss()
      else open(trigger, pop, true)
    })
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!active?.trigger.contains(e.target) && !active?.pop.contains(e.target)) dismiss()
    },
    true,
  )
  document.addEventListener('focusin', (e) => {
    if (active && !active.trigger.contains(e.target) && !active.pop.contains(e.target)) dismiss()
  })
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && active) {
        e.preventDefault()
        e.stopPropagation()
        dismiss()
      }
    },
    true,
  )
  document.addEventListener('scroll', position, true)
  window.addEventListener('resize', position)
  window.addEventListener('blur', dismiss)
  window.mountHelpTip = mount
  window.helpContent = entry => {
    const body = document.createElement('span')
    const part=(tag, value, parent=body, style='')=>{
      const el=document.createElement(tag)
      if(style)el.className=style
      el.textContent=value
      parent.append(el)
      return el
    }
    if(entry.title)part('b',entry.title)
    part('span',entry.text)
    for(const [term,meaning] of entry.examples||[]){
      const line=part('span','',body,'help-example')
      part(/^[0-9]/.test(term)?'code':'span',term,line)
      part('span',meaning,line)
    }
    if(entry.note)part('span',entry.note,body,'help-aside')
    return body
  }
})()
