const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { origin, registry, start, target, service, manifest, engine, npm } = JSON.parse(process.env.VANE_UPGRADE_FIXTURE);
const { setTimeout: delay } = require('node:timers/promises');

async function main() {
  const browser = await { chromium, webkit }[engine].launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(14000);
    await page.goto(origin);
    const tab = page.locator('button[data-plugin-page]').filter({ hasText: /Vane|概览/ });
    await tab.click();
    const board = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
    const settings = board.getByRole('button', { name: '设置', exact: true });
    await settings.waitFor();
    const version = board.locator('meta[name=vane-version]');
    assert.equal(await version.getAttribute('content'), start);
    const config = (scope, patch) => board.locator('body').evaluate(async (_, { scope, patch }) => {
      const headers = { 'X-Vane-Key': document.querySelector('meta[name=vane-api]').content, 'Content-Type': 'application/json' };
      const path = `api/config?scope=${scope}`;
      const before = await fetch(path, { headers });
      if (!before.ok) throw Error(`Read configuration returned ${before.status}`);
      const current = await before.json();
      if (!patch) return current;
      const result = await fetch(path, { method: 'POST', headers, body: JSON.stringify({ generation: current.generation, ...patch }) });
      if (!result.ok) throw Error(`Save configuration returned ${result.status}`);
      return result.json();
    }, { scope, patch });
    const binding = { role: 'provider', id: 'fixture', source: 'library', value: 'generic:cube', color: '#123456' };
    const seeded = await config('embedded', { general: { embedded: { window: '7d' }, standalone: { window: 'all' } }, options: { overrides: [binding] } });
    assert.deepEqual(seeded.options.overrides, [binding]);
    await settings.click();
    const dialog = board.getByRole('dialog', { name: '设置', exact: true });
    await dialog.getByRole('button', { name: /^内嵌默认时间范围/ }).click();
    await dialog.getByRole('option', { name: '近 6 小时', exact: true }).click();
    assert.equal((await config('embedded')).options.window, '7d', 'Draft must still be unsaved');
    const save = () => dialog.getByRole('button', { name: '返回看板', exact: true }).click();
    if (!npm) {
      // ZIP upgrades replace a local directory while the host is stopped.
      await save();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await config('embedded')).options.window, '6');
    }
    assert.ok((await page.request.post(`${registry}/fixture/upgrade`)).ok());
    if (npm) {
      await page.evaluate(async () => { await api('plugins/upgrade', { spec: 'magpie-vane' }); await window.loadPluginPages(); });
    } else {
      await page.goto(origin);
      await tab.click();
    }
    assert.equal(JSON.parse(readFileSync(manifest, 'utf8')).version, target);
    let ready;
    for (let retry = 0; retry < 100; retry++) {
      ready = await page.request.get(`${service}ready`, { timeout: 500 }).then(async r => r.ok() && (await r.json()).version === target).catch(() => false);
      if (ready) break;
      await delay(150);
    }
    assert.ok(ready, `Vane ${target} did not bind the service port`);
    if (npm) await save();
    await board.locator(`meta[name=vane-version][content="${target}"]`).waitFor({ state: 'attached' });
    await board.locator('#period-toggle').getByText('近 6 小时', { exact: true }).waitFor();
    for (const [scope, window] of [['embedded', '6'], ['standalone', 'all']]) {
      const actual = await config(scope);
      assert.equal(actual.options.window, window);
      assert.deepEqual(actual.options.overrides, [binding]);
    }
    const result = npm ? 'open draft saved and page reconnected' : 'registered directory replaced and host reopened';
    console.log(`${engine} ${npm ? 'npm' : 'ZIP'} ${start} → ${target}: ${result}; both scopes and shared binding verified`);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
