import { acquire } from './ownership.mjs';

// Each attempt owns a stack of resources. Never retry a write, and never
// release ownership before the adapter has drained work already in progress.
export function createLocalService(adapter) {
  let state = Object.freeze({ phase: 'starting', port: adapter.port, writer: false });
  let timer, pending, stopping, interval = 250, generation = 0;
  const events = new Set(), cancel = new AbortController(), releases = [];
  const current = () => !cancel.signal.aborted && (adapter.enabled?.() ?? true);
  function update(phase, reason, nextCheckMs) {
    state = Object.freeze({ phase, reason, port: adapter.port, generation, nextCheckMs,
      writer: phase === 'ready', canRetry: phase === 'waiting' || phase === 'failed' });
    for (const fn of events) { try { fn(state); } catch {} }
    return state;
  }
  async function cleanup() {
    while (releases.length) await releases.pop()();
  }
  function later(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!current()) return void stop();
      if (state.phase === 'ready' && !adapter.blocked?.()) return later(1000);
      void checkNow();
    }, ms);
    timer.unref?.();
  }
  async function attempt() {
    if (!current()) return;
    if (state.phase === 'ready') {
      if (!adapter.blocked?.()) return later(1000);
      update('stopping');
      await cleanup();
    }
    const ctx = { signal: cancel.signal, defer: fn => releases.push(fn), current };
    let reason;
    try {
      if (!generation++) update('starting');
      try { await adapter.bind(ctx); }
      catch (error) {
        if (error.code !== 'EADDRINUSE') throw error;
        reason = adapter.identify?.() || 'occupied';
      }
      if (!reason && current() && adapter.directory) {
        const release = acquire(adapter.directory);
        if (release) ctx.defer(release);
        else reason = 'ownerBusy';
      }
      if (!reason && current()) reason = adapter.blocked?.();
      if (!reason && current()) {
        update('initializing');
        await adapter.initialize(ctx);
        if (!current()) return;
        reason = adapter.blocked?.();
        if (!reason) {
          adapter.activate(ctx);
          update('ready');
          interval = 250;
          return later(1000);
        }
      }
      await cleanup();
      if (current()) {
        update('waiting', reason, interval);
        later(interval);
        interval = Math.min(interval * 2, 1000);
      }
    } catch (error) {
      await cleanup();
      if (current()) {
        update('failed', ['EACCES','EPERM','EROFS'].includes(error.code) ? 'permission' : 'initFailed', 5000);
        later(5000);
      }
    }
  }
  function checkNow() {
    if (stopping) return stopping;
    if (pending) return pending;
    clearTimeout(timer);
    pending = Promise.resolve().then(attempt).finally(() => {
      pending = undefined;
      if (!current()) void stop();
    }).then(() => state);
    return pending;
  }
  function stop() {
    if (stopping) return stopping;
    cancel.abort();
    clearTimeout(timer);
    stopping = Promise.resolve(pending).then(async () => {
      update('stopping');
      await cleanup();
      adapter.dispose?.();
      update('stopped');
      events.clear();
      return state;
    });
    return stopping;
  }
  return { start: checkNow, checkNow, status: () => state, stop,
    subscribe(fn) { events.add(fn); fn(state); return () => events.delete(fn); } };
}
