import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'bun:test';
import { openBindings } from '../state.mjs';

test('the new plugin host binds the settings port after an old listener releases it', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'superba-host-startup-'));
  const previous = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('old listener') });
  const origin = `http://127.0.0.1:${previous.port}`;
  const entry = new URL('../index.mjs', import.meta.url).href;
  const script = `
    import plugin from ${JSON.stringify(entry)};
    console.log('starting');
    await plugin.server({ directory: process.argv[1] }, { controlPort: Number(process.argv[2]) });
    console.log('ready');
  `;
  await mkdir(join(directory, 'kcs'));
  const db = openBindings(join(directory, 'kcs', 'threads.sqlite'));
  db.reserve('inflight', { provider: 'p', key: 'fixture', base: 'fixture' });
  const child = Bun.spawn([process.execPath, '-e', script, directory, String(previous.port)], { stdout: 'pipe' });
  const reader = child.stdout.getReader();
  const decoder = new TextDecoder();
  let output = '';
  async function waitFor(text) {
    while (!output.includes(text)) {
      const { value, done } = await reader.read();
      assert.ok(!done, `Plugin host exited before ${text}`);
      output += decoder.decode(value, { stream: true });
    }
  }
  try {
    await waitFor('starting');
    await Bun.sleep(500);
    assert.equal(await (await fetch(origin)).text(), 'old listener');
    assert.equal(db.get('inflight').ready, 0);
    previous.stop(true);
    await waitFor('ready');
    assert.equal(db.get('inflight'), null);
    const response = await fetch(origin);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<title>KCS for Magpie/);
  } finally {
    previous.stop(true);
    db.close();
    child.kill();
    await child.exited;
    await rm(directory, { recursive: true, force: true });
  }
});
