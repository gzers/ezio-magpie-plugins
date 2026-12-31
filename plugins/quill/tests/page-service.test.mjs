import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'bun:test';
import { servePage } from '../page-service.mjs';

test('settings restrict frame ancestors and require the page token', async () => {
  const reservation = createServer();
  await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const { port } = reservation.address();
  await new Promise((resolve, reject) => reservation.close((error) => (error ? reject(error) : resolve())));
  const server = servePage(port, () => ({
    runtime: { status: () => ({ running: false }) },
    readProviders: () => new Map(),
  }));
  const origin = `http://127.0.0.1:${port}`;
  try {
    const page = await fetch(origin);
    assert.equal(page.status, 200);
    const ancestors = page.headers
      .get('content-security-policy')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('frame-ancestors '));
    assert.equal(ancestors, "frame-ancestors 'self' wails://localhost http://wails.localhost");
    const token = (await page.text()).match(/name="kcs-control" content="([^"]+)"/)[1];
    assert.equal((await fetch(`${origin}/api/status`)).status, 403);
    const response = await fetch(`${origin}/api/status`, { headers: { Origin: 'null', 'X-KCS-Control': token } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { running: false });
  } finally {
    server.stop(true);
  }
});
