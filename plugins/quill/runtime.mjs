import { createGateway } from './gateway.mjs';
import { readOptions } from './state.mjs';
import { requestLog } from './request-log.mjs';

export const codexBase = '/quill/backend-api/codex';

export function createRuntime({
  upstream,
  controlPort,
  state,
  bindings,
  readProviders,
  version,
  send,
  eligible = () => true,
}) {
  const log = requestLog();
  let { options, revision } = state.read();
  let listener, receivedAt, error;
  let queue = Promise.resolve(),
    retired = false,
    retry,
    firstBind = true;
  const draining = new Set();
  const current = () => !retired && eligible();
  function drain(active) {
    const done = Promise.resolve(active.server.stop(false));
    draining.add(done);
    void done.finally(() => draining.delete(done));
  }
  const address = (port) => `http://127.0.0.1:${port}${codexBase}`;
  // Plugin Sync can update rules on disk, never the active port or start policy.
  function refreshRules() {
    const saved = state.read();
    if (
      saved.revision > revision &&
      saved.options.port === options.port &&
      saved.options.autoStart === options.autoStart
    ) {
      options = readOptions(saved.options, Number(upstream.port));
      revision = saved.revision;
      if (listener) listener.handle = handler(options, listener);
    }
  }
  function status() {
    refreshRules();
    return {
      options,
      revision,
      address: address(listener?.server.port ?? options.port),
      running: Boolean(listener),
      receivedAt,
      error,
    };
  }
  function bind(config) {
    if (config.port === controlPort) throw Error('invalid_port');
    const active = { handle: undefined };
    active.handle = handler(config, active);
    try {
      active.server = Bun.serve({
        hostname: '127.0.0.1',
        port: config.port,
        idleTimeout: 0,
        maxRequestBodySize: 16 * 1024 * 1024,
        fetch(req) {
          if (req.method === 'GET' && new URL(req.url).pathname === '/healthz')
            return Response.json({ service: 'superba', version });
          if (!current() || active !== listener) return new Response(null, { status: 503 });
          refreshRules();
          return active.handle(req);
        },
      });
    } catch (cause) {
      throw Error(cause.code === 'EADDRINUSE' ? 'port_in_use' : 'listen_failed', { cause });
    }
    return active;
  }
  function handler(config, owner) {
    return createGateway({
      upstream,
      profiles: config.profiles,
      readProviders,
      bindings,
      send,
      observe(event) {
        if (owner === listener && event.authorized && event.outcome === 'headers') receivedAt = Date.now();
        log.record(event);
      },
    });
  }
  function start() {
    if (listener) return;
    const active = bind(options);
    try {
      // A retiring 0.2.0 gateway may still be streaming on this address.
      if (firstBind) bindings.clearPending();
      firstBind = false;
      listener = active;
    } catch (error) {
      active.server.stop(true);
      throw error;
    }
    receivedAt = undefined;
    log.event('网关启动', '运行中', address(options.port));
  }
  function stop() {
    if (!listener) return;
    const previous = listener;
    listener = undefined;
    receivedAt = undefined;
    drain(previous);
    log.event('网关停止', '已关闭');
  }
  async function apply(command) {
    if (!current()) throw Error('retired');
    refreshRules();
    if (command.action === 'stop' || command.action === 'start') clearTimeout(retry);
    const priorError = error;
    error = undefined;
    try {
      if (command.action === 'start') start();
      else if (command.action === 'stop') stop();
      else if (command.action === 'save') {
        if (revision !== command.revision) throw Error('configuration_changed');
        const next = readOptions({ ...options, ...command.options }, Number(upstream.port));
        if (next.port === controlPort) throw Error('invalid_port');
        if (JSON.stringify(next) === JSON.stringify(options)) return status();
        const previous = listener;
        const replacement = previous && next.port !== options.port ? bind(next) : undefined;
        try {
          state.write(revision, next);
        } catch (cause) {
          replacement?.server.stop(true);
          throw cause;
        }
        options = next;
        revision++;
        if (replacement) {
          listener = replacement;
          receivedAt = undefined;
          drain(previous);
          log.event('网关切换端口', '运行中', address(next.port));
        } else if (listener) listener.handle = handler(next, listener);
      } else throw Error('invalid_command');
    } catch (cause) {
      error = cause.message;
      if (!command.automatic || priorError !== error) log.event('网关操作', error, undefined, true);
      throw cause;
    }
    return status();
  }
  const command = (input) => {
    const operation = queue.then(() => apply(input));
    queue = operation.catch(() => {});
    return operation;
  };
  return {
    status,
    command,
    logs: log.list,
    async check() {
      const active = listener;
      if (!active) return { health: 'stopped' };
      let health = 'unavailable';
      try {
        const response = await fetch(`http://127.0.0.1:${active.server.port}/healthz`, {
          signal: AbortSignal.timeout(1000),
        });
        const info = await response.json();
        if (response.ok && info.service === 'superba' && info.version === version) health = 'healthy';
      } catch {
        /* A failed loopback check is shown in the settings page. */
      }
      return { health: listener === active ? health : 'changed' };
    },
    async startIfConfigured() {
      async function attempt() {
        if (!options.autoStart || !current() || listener) return;
        try {
          await command({ action: 'start', automatic: true });
        } catch (e) {
          if (e.message === 'port_in_use' && current() && options.autoStart) {
            retry = setTimeout(attempt, 1000);
            retry.unref();
          }
        }
      }
      clearTimeout(retry);
      await attempt();
    },
    async retire() {
      retired = true;
      clearTimeout(retry);
      await queue;
      stop();
      await Promise.all(draining);
    },
  };
}
