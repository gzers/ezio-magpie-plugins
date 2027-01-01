// Run with Bun and PLAYWRIGHT_MODULE. Only the remote WebDAV server is simulated.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { createService } from '../service.mjs';
import { pageController } from '../http.mjs';

const playwright = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const engine = process.env.PLAYWRIGHT_BROWSER || 'chromium';
const browser = await playwright[engine].launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined,
});
const root = await mkdtemp(join(tmpdir(), 'plugin-sync-page-'));
const profile = join(root, 'magpie');
const config = {
  name: 'Demo',
  url: 'https://example.invalid/',
  account: 'demo',
  password: 'fixture',
  phrase: 'sample phrase',
};
let pageHost,
  service,
  writes = 0,
  failures = 0,
  reads = 0;
const objects = new Map();
async function fetcher(url, { method, headers, body }) {
  const key = url.pathname;
  const saved = objects.get(key);
  if (method === 'PROPFIND') return new Response(null, { status: 207 });
  if (method === 'GET') {
    reads++;
    if (failures > 0) {
      failures--;
      throw Object.assign(Error('private'), { code: 'ECONNRESET' });
    }
    return saved
      ? new Response(saved.body, { headers: { etag: saved.tag } })
      : new Response(null, { status: 404 });
  }
  if (method === 'DELETE') objects.delete(key);
  else {
    assert.equal(method, 'PUT');
    if ((headers['If-Match'] && saved?.tag !== headers['If-Match']) || (headers['If-None-Match'] && saved))
      return new Response(null, { status: 412 });
    objects.set(key, { body, tag: `"${++writes}"` });
  }
  return new Response(null, { status: 204 });
}
try {
  service = await createService(profile, { fetcher });
  await writeFile(join(profile,'plugins.json'), JSON.stringify({plugins:[{spec:join(import.meta.dir,'../../quill')}]}));
  await writeFile(join(profile,'providers.json'),JSON.stringify({providers:[{id:'fixture',models:['group/model']}]}));
  for (let i = 0; i < 10; i++) {
    const file = join(root, `fixture-${i}.txt`),
      id = `p-${randomUUID()}`;
    await writeFile(file, 'fixture');
    await service.execute('custom_save', {
      package: `custom-${randomUUID()}`,
      name: `Item ${i}`,
      sources: [{ id, label: 'demo', kind: 'file' }],
      bindings: { [id]: file },
    });
  }
  await service.execute('test', config);
  await service.execute('connect', config);
  const temp = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const port = temp.port;
  await temp.stop(true);
  pageHost = pageController(port, profile, async () => service);
  await pageHost.start();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(7000);
  await page.goto(`http://127.0.0.1:${port}`);
  const el = (selector) => page.locator(selector);
  const checkBar = async () => {
    const metrics = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      const list = document.querySelector('.preview-items');
      list.scrollTop = list.scrollHeight;
      return [
        innerHeight - box('#apply').bottom,
        box('#content').right - box('#apply').right,
        list.scrollTop > 0,
        box('.preview-items').bottom <= box('.preview-actions').top,
        document.querySelector('#content').scrollWidth <= box('#content').width + 1,
      ];
    });
    assert.deepEqual(metrics, [12, 0, true, true, true]);
  };
  const initialWrites = writes;
  for (const [width, height] of [
    [1100, 760],
    [540, 960],
    [360, 580],
    [884, 470],
  ]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: width === 540 ? 'dark' : 'light' });
    await el('#preview').click();
    await el('#apply').waitFor();
    await checkBar();
    assert.equal(await el('[data-pick^="kcs-"]').count(),6);
    if (!await el('[data-fold="kcs-models"]').evaluate(d=>d.open)) await el('[data-fold="kcs-models"] summary').click();
    await el('[data-fold="kcs-models"] .kcs-diff').scrollIntoViewIfNeeded();
    await el('[data-fold="kcs-models"] .kcs-diff').waitFor();
    if(process.env.SYNC_SCREENSHOTS) await page.screenshot({path:join(process.env.SYNC_SCREENSHOTS,engine+'-'+width+'.png')});
    await checkBar();
    await el('#allItems').uncheck();
    assert.ok(await el('#apply').isDisabled());
    await checkBar();
    await el('#close').click();
    await el('.sync-controls details summary').click();
    await el('#restore').click();
    await el('#apply').waitFor();
    await checkBar();
    await el('#close').click();
    await el('.sync-controls details summary').click();
  }
  failures = 2;
  const before = reads;
  await el('#syncNow').click();
  await el('#syncNow[data-waiting]').waitFor();
  await el('#apply').waitFor();
  assert.equal(reads, before + 3);
  assert.equal(await el('.ui-notification-inline:not(:empty)').count(), 0);
  failures = 3;
  await el('#apply').click();
  await el('#apply[data-waiting]').waitFor();
  await checkBar();
  await el('#dialogMessage.ui-notification-inline:not(:empty)').filter({ hasText: '已重试 2 次' }).waitFor();
  await checkBar();
  assert.equal(writes, initialWrites);
  assert.equal(reads, before + 6);
  assert.equal(await el('.ui-notification').count(), 0);
  assert.deepEqual(errors, []);
  console.log(engine, 'preview and restore at 4 sizes, busy, retry, retained actions and no writes passed');
} finally {
  await pageHost?.stop();
  service?.close();
  await browser.close();
  await rm(root, { recursive: true, force: true });
}
