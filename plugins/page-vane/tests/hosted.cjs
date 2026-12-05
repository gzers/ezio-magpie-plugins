// Test the installed plugin through Magpie Web's sandboxed iframe and service proxy.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { origin, gateway, key } = JSON.parse(process.env.VANE_HOST_FIXTURE);

async function check(engine, expected) {
  const browser = await engine.launch();
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/?k=${encodeURIComponent(key)}`);
    const registry = await page.evaluate(async () => {
      const response = await fetch('/api/plugin-pages');
      return { status: response.status, titles: response.ok ? (await response.json()).map(p => ({ title: p.title, localized: p.titles?.zh })) : [] };
    });
    assert.deepEqual(registry, { status: 200, titles: [{ title: 'Vane', localized: 'Vane概览' }] });
    const button = page.locator('button[data-plugin-page]').filter({ hasText: /Vane|概览/ });
    await button.click();
    const frame = page.frameLocator('iframe.plugin-frame');
    await frame.locator('.metric-value').first().waitFor();
    assert.ok(page.frames().some(f => f.url().includes('/_magpie/service/')));
    const result = await fetch(`${gateway}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'fixture/m', messages: [{ role: 'user', content: 'exercise' }], stream: true, stream_options: { include_usage: true } }) });
    assert.equal(result.status, 200);
    await frame.locator('#live-state').filter({ hasText: '回传中' }).waitFor({ timeout: 5000 });
    await result.text();
    const metric = frame.locator('[data-reading="0"] .metric-value');
    await metric.getByText(String(expected), { exact: true }).waitFor();
    await frame.locator('.request').first().click();
    await frame.locator('#trace-detail').getByText(/HTTP 200/).waitFor();
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ browser: engine.name(), build: browser.version(), title: 'Vane概览', route: 'responding → archived', calls: expected }));
  } finally { await browser.close(); }
}
(async () => { await check(chromium, 1); await check(webkit, 2); })().catch(err => { console.error(err); process.exitCode = 1; });
