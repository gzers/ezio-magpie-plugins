// Test the installed plugin through Magpie Web's sandboxed iframe and service proxy.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { origin, gateway, key, service } = JSON.parse(process.env.VANE_HOST_FIXTURE);

async function check(engine, expected) {
  const browser = await engine.launch();
  const errors = [];
  const failed = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, colorScheme: 'dark' });
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400) failed.push([new URL(response.url()).pathname.split('/').at(-1), response.status()]);
    });
    await page.goto(`${origin}/?k=${encodeURIComponent(key)}`);
    const registry = await page.evaluate(async () => {
      const response = await fetch('/api/plugin-pages');
      return { status: response.status, titles: response.ok ? (await response.json()).map(p => ({ title: p.title, localized: p.titles?.zh })) : [] };
    });
    assert.deepEqual(registry, { status: 200, titles: [{ title: 'Vane', localized: 'Vane概览' }] });
    const button = page.locator('button[data-plugin-page]').filter({ hasText: /Vane|概览/ });
    await button.click();
    const frame = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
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
    await page.evaluate(() => show('settings'));
    await page.locator(':is([data-set="plugins"], .nav-sub .nav-s):visible').filter({ hasText: /^(插件|Plugins)$/ }).first().click();
    const settings = page.frameLocator('#setPage-plugins .plugin-panel iframe');
    await settings.getByRole('radio', { name: '跟随系统' }).waitFor();
    await settings.getByRole('radio', { name: '浅色' }).check();
    await settings.getByRole('button', { name: /^默认时间范围/ }).click();
    await settings.getByRole('option', { name: '今天', exact: true }).click();
    await settings.getByRole('switch', { name: '播放动效' }).uncheck();
    await settings.getByText('节点图标', { exact: true }).click();
    const provider = settings.locator('#providers option').filter({ hasText: 'fixture' });
    await provider.waitFor({ state: 'attached' });
    await settings.getByRole('button', { name: /^节点，/ }).click();
    await settings.getByRole('option', { name: await provider.textContent(), exact: true }).click();
    await settings.getByRole('radio', { name: '立方体' }).check();
    await settings.locator('.glyphs img').first().evaluate(img => img.decode());
    await settings.getByRole('button', { name: '应用', exact: true }).click();
    const status = settings.getByRole('status');
    await status.filter({ hasText: /已应用|保存失败/ }).waitFor();
    assert.match(await status.textContent(), /已应用/);
    await button.click();
    await frame.locator('html[data-theme="light"]').waitFor({ state: 'attached', timeout: 12000 }).catch(async error => {
      const observed = await frame.locator('html').evaluate(root => ({ theme: root.dataset.theme, status: root.querySelector('#live-state')?.textContent,
        options: decodeURIComponent(root.querySelector('meta[name="vane-options"]')?.content || ''), url: location.pathname.split('/').slice(-2).join('/') }));
      const direct = await fetch(service).then(r => r.text()).then(html => decodeURIComponent(html.match(/name="vane-options" content="([^"]+)/)?.[1] || '')).catch(String);
      throw Error(`Saved options did not reach the board: ${JSON.stringify({ observed, direct, failed, errors })}`, { cause: error });
    });
    await frame.locator('#period-toggle').getByText('今天').waitFor();
    assert.equal(await frame.locator('#chart').getAttribute('data-motion'), 'off');
    await frame.locator('#providers .node-figure img[src="icons/prism.svg"]').first().waitFor();
    const standalone = await browser.newPage();
    // Magpie may hand the port over after the first healthy response.
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await standalone.goto(service, { waitUntil: 'domcontentloaded', timeout: 3000 });
        assert.ok(response?.ok(), 'the local service resumed after saving settings');
        break;
      } catch (error) {
        if (attempt === 14) throw error;
        await new Promise(resolve => setTimeout(resolve, 120));
      }
    }
    assert.equal(await standalone.locator('html').getAttribute('data-theme'), 'light');
    assert.match(await standalone.locator('#period-toggle').textContent(), /今天/);
    await standalone.close();

    // The Installed row can edit the same values and resets them for the next engine.
    await page.evaluate(() => show('plugins'));
    await page.getByRole('tab', { name: /已安装|Installed/ }).click();
    const installed = page.locator('.pm-row').filter({ hasText: /Vane|vane/ });
    await installed.getByRole('button', { name: /^(选项|Options)$/ }).click();
    const editor = installed.getByRole('textbox', { name: /^(选项|Options)$/ });
    assert.equal(JSON.parse(await editor.inputValue()).window, 'today');
    await editor.fill('{"theme":"system","window":"24","motion":true,"icons":{}}');
    await installed.getByRole('button', { name: /^(保存|Save)$/ }).click();
    await editor.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ browser: engine.name(), build: browser.version(), title: 'Vane概览', route: 'responding → archived', calls: expected,
      settings: 'plugin panel → live board + standalone → Installed JSON' }));
  } finally { await browser.close(); }
}
(async () => { await check(chromium, 1); await check(webkit, 2); })().catch(err => { console.error(err); process.exitCode = 1; });
