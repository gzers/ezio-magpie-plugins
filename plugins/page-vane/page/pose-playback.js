'use strict'

// The board and its single visible preview each own one track. Only the board
// clock advances it. A result never changes the request data or the ledger.
const vanePlayback = (() => {
  const intervals = { low: [40, 75], normal: [15, 40], high: [6, 15] }
  const results = new Set(['success','failure','cancel','dropped'])
  function crossing(joint){
    if(joint?.player)return joint.player.crossing
    return joint?.svg.dataset.form==='changing'?joint.id:null
  }
  function duration(kind, id, rules) {
    const period = vaneForms.catalog[kind]?.periods[id] ??
      (kind === 'frog' ? vaneFrog.duration(id) : vaneBirdClips[kind][id][0])
    return period / (rules.speed || 1)
  }
  function choices(kind, rules, fixed) {
    const resolve = key => vaneBirdMotion.action(kind, rules, key, fixed)
    const other = ['failure','cancel','dropped'].map(resolve)
    const all = [...vaneBirdMotion.library[kind].actions.keys()]
    return rules.idleActions ?? all.filter(id => !other.includes(id))
  }
  function wait(rules) {
    const [min, max] = intervals[rules.frequency || 'normal']
    return 1000 * (min + Math.random() * (max - min))
  }
  function create() {
    let main = 'idle', current = null, remaining = 0, waitMs = 0, cooldown = 0
    let pool = [], previous, anchor
    function reset() {
      current = null
      remaining = waitMs = 0
    }
    function route(slot, key, arriving) {
      if (results.has(key)) {
        main = 'idle'
        // Distinct phase examples are explicit changes, even within one cycle.
        if (current?.key !== key) reset()
        result(slot, key)
        return
      }
      const crossed = !main || (main === 'idle') !== (key === 'idle')
      main = key
      if (!key || crossed || (arriving && current && !current.autonomous)) reset()
      if (current?.autonomous) {
        if (current.id === vaneBirdMotion.action(slot.kind, slot.rules, key, slot.fixed)) reset()
        else current.key = key
      }
    }
    function result(slot, key, preview = false) {
      if ((!main && !preview) || !results.has(key) || slot.key !== undefined || slot.audition) return
      if (current && !current.autonomous) return
      if (!preview && main !== 'idle' && cooldown > 0) return
      const {kind, rules, fixed} = slot
      const id = vaneBirdMotion.action(kind, rules, key, fixed)
      current = {key, id}
      remaining = rules.fullResult === false ? 900 : duration(kind, id, rules)
      waitMs = 0
      cooldown = remaining + 2500
    }
    function improvise(slot, preview = false) {
      const {kind, rules, fixed} = slot
      if (rules.autonomy === false || (!preview && current)) return
      // Skip the action already on screen. Keep the deck across ordinary flow
      // updates, including new request IDs while the board remains busy.
      const primary = vaneBirdMotion.action(kind, rules, main, fixed)
      if (anchor !== primary) { anchor = primary; pool = [] }
      if (!pool.length) pool = choices(kind, rules, fixed).filter(id => id !== primary)
      if (!pool.length) return
      const candidates = pool.length > 1 ? pool.filter(id => id !== previous) : pool
      const id = candidates[Math.floor(Math.random() * candidates.length)]
      pool.splice(pool.indexOf(id), 1)
      previous = id
      current = {key:main, id, autonomous:true}
      remaining = duration(kind, id, rules)
      waitMs = 0
    }
    function tick(slot, dt, realMs, still) {
      if (still || slot.key !== undefined || slot.audition) {
        if (current || waitMs) reset()
        return
      }
      if (dt <= 0) return
      cooldown = Math.max(0, cooldown - dt)
      if (current) {
        // Start the visible hold after the actual handoff. The first tick
        // can precede the first paint of a freshly requested action.
        if (slot.joint && (crossing(slot.joint) || (slot.joint.player ? slot.joint.player.action : slot.joint.id) !== current.id)) {
          if(!current.autonomous)cooldown=remaining+2500
          return
        }
        remaining -= dt
        if (remaining <= 0) reset()
      } else if (main && (main === 'idle' || slot.rules.busyActions !== false) && slot.rules.autonomy !== false) {
        if (!waitMs) waitMs = wait(slot.rules)
        waitMs -= realMs
        if (waitMs <= 0) {
          waitMs = 0
          improvise(slot)
        }
      }
    }
    return {route, result, improvise, tick, reset,
      configure() { pool = []; cooldown = 0; reset() },
      get main() { return main },
      get key() { return current?.key ?? main },
      get current() { return current },
    }
  }
  return {crossing, intervals, results, choices, duration, create}
})()
