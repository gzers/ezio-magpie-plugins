import { expect, test } from 'bun:test';
import { diagnostics, channel } from '../diagnostics.mjs';
import { history } from '../history.mjs';

test('read-only refresh, cancellation, configuration invalidation and failure boundaries', async () => {
  let mode = 'wait',
    calls = 0;
  const provider = { id: 'fixture', models: ['small'], responses: 'http://localhost/v1' };
  const profiles = async () => new Map([['fixture', provider]]);
  const store = history(':memory:');
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      calls++;
      if (mode === 'wait') await Bun.sleep(250);
      return new Response('', { status: 401 });
    },
  });
  const suite = diagnostics(server.url, store, profiles);
  const stamp = channel(provider).stamp;
  try {
    expect(suite.get('fixture', stamp)).toBeNull();
    expect(calls).toBe(0);
    const pending = suite.run('fixture', 'small', 'single', stamp);
    while (!calls) await Bun.sleep(1);
    suite.cancel('fixture');
    expect((await pending).error).toBe('已取消');
    mode = 'denied';
    const result = await suite.run('fixture', 'small', 'trigger', stamp);
    expect(result.error).toBe('HTTP 401');
    expect(result.product).toBeUndefined();
    expect(calls).toBe(2);
    provider.off = true;
    expect(suite.get('fixture', channel(provider).stamp)).toBeNull();
    await expect(suite.run('fixture', 'small', 'trigger', stamp)).rejects.toThrow();
    expect(calls).toBe(2);
    expect(store.restrictions()).toHaveLength(0);
  } finally {
    await server.stop(true);
    store.close();
  }
});
