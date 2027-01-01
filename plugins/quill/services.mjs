import { channel, diagnostics } from './diagnostics.mjs';
import { nativeBase } from './rules.mjs';

export function services(origin, runtime, store, readProviders, version, eligible = () => true) {
  const checks = diagnostics(origin, store, readProviders, eligible);
  async function snapshot() {
    const providers = await readProviders();
    const channels = [];
    for (const raw of providers.values()) {
      const p = channel(raw);
      channels.push({
        ...p,
        result: checks.get(p.id, p.stamp),
        alerts: store.alerts(p.id),
        preference: store.preference(p.id),
      });
    }
    return {
      version,
      port: origin.port,
      channels,
      settings: store.settings(),
      railCollapsed: store.railCollapsed(),
      gateway: runtime.status(),
      restrictions: store.restrictions(),
      events: store.events(),
      legacy: runtime.logs(),
    };
  }
  async function apply(data) {
    if (!eligible()) throw Error('retired');
    const { action, ids, options, id } = data;
    if (action === 'rail') {
      store.saveRailCollapsed(data.collapsed);
      return { railCollapsed: store.railCollapsed() };
    }
    if (action === 'general') store.saveGeneral(options);
    else if (action === 'cancel') checks.cancel(id);
    else if (action === 'verify') await checks.run(id, data.model, data.mode, data.stamp);
    else {
      const providers = await readProviders();
      if (!eligible()) throw Error('retired');
      if (!Array.isArray(ids) || !ids.length || ids.some((key) => !providers.has(key)))
        throw Error('invalid_provider');
      if (action === 'preference') {
        if (
          ids.length !== 1 ||
          !['trigger', 'single'].includes(options.mode) ||
          !channel(providers.get(ids[0])).models.includes(options.model)
        )
          throw Error('invalid_settings');
        store.savePreference(ids[0], options.model, options.mode);
      } else if (action === 'alerts') store.saveAlerts(ids, options);
      else if (action === 'native') {
        for (const key of ids) {
          const p = channel(providers.get(key));
          if (
            !p.krill ||
            (options.enabled && !(options.endpoint === 'inherit' ? p.backend : nativeBase(options.address)))
          )
            throw Error('invalid_backend');
        }
        const profiles = runtime
          .status()
          .options.profiles.map((p) => ({ ...p, providers: p.providers.filter((i) => !ids.includes(i)) }))
          .filter((p) => p.providers.length);
        profiles.push({ ...options, providers: ids });
        await runtime.command({ action: 'save', revision: data.revision, options: { profiles } });
      } else throw Error('invalid_command');
    }
    return snapshot();
  }
  return { snapshot, apply, close: checks.close };
}
