// Krill's documented PAT origins. Redirects and other hosts cannot receive a saved PAT.
const krillHosts = new Set(['api-slb.kbsfdxc.net', 'api.kbsfdxc.net', 'api.kbsfdxc.com']);
const idPattern = /^[\w.-]{1,150}$/;

export function krillURL(value) {
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      krillHosts.has(url.hostname) &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
      return url;
  } catch {
    /* An absent or invalid address cannot receive credentials. */
  }
  return null;
}

export function nativeBase(value) {
  const url = krillURL(value);
  return url?.pathname.replace(/\/$/, '') === '/backend-api/codex' ? `${url.origin}/backend-api/codex` : null;
}

export function profilesOf(options) {
  const claimed = new Set();
  if (options?.profiles === undefined) return [];
  if (!Array.isArray(options.profiles)) throw Error('Invalid profiles');
  return options.profiles.map(({ providers, enabled, endpoint, address }) => {
    if (
      !Array.isArray(providers) ||
      !providers.length ||
      typeof enabled !== 'boolean' ||
      !['inherit', 'custom'].includes(endpoint) ||
      providers.some((id) => typeof id !== 'string' || !idPattern.test(id))
    ) {
      throw Error('Invalid profile');
    }
    for (const id of providers) {
      if (claimed.has(id)) throw Error('A provider is listed in more than one profile');
      claimed.add(id);
    }
    const base = endpoint === 'custom' ? nativeBase(address) : null;
    if (endpoint === 'custom' && !base) throw Error('Custom address must be a supported Krill Codex endpoint');
    return { providers, enabled, endpoint, address: base || '' };
  });
}
