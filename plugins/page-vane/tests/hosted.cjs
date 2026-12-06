// Test the installed plugin through Magpie Web's sandboxed iframe and service proxy.
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { origin, gateway, key, service } = JSON.parse(process.env.VANE_HOST_FIXTURE);

async function expectHostOptions(page) {
  await page.waitForFunction(async predicate => {
    const pages = await fetch('/api/plugin-pages').then(response => response.json());
    const entry = pages.find(item => item.title === 'Vane');
    if (!entry) return false;
    const options = await fetch('/api/plugin-pages/options', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spec: entry.spec }) }).then(response => response.json());
    return options[predicate] === 'translucent';
  }, 'controlMaterial');
}

async function holdDirectory(page) {
  let releaseDirectory;
  const delayed = new Promise(resolve => { releaseDirectory = resolve; });
  const endpoint = '**/api/providers';
  const delay = async route => { await delayed; await route.continue(); };
  await page.route(endpoint, delay);
  return { release: releaseDirectory, async stop() { releaseDirectory(); await page.unroute(endpoint, delay); } };
}

async function checkDirectory(surface, directory) {
  try {
    await surface.getByRole('button', { name: '设置', exact: true }).click();
    const settings = surface.getByRole('dialog', { name: '设置', exact: true });
    await settings.getByRole('tab', { name: '节点展示', exact: true }).click();
    await settings.locator('[data-pin-picker="provider"] .vane-node-picker-trigger').click();
    const picker = settings.getByRole('dialog', { name: '选择供应商节点' });
    await picker.getByText('正在读取供应商目录…', { exact: true }).waitFor();
    await picker.getByRole('searchbox').fill('quiet');
    directory.release();
    const quiet = picker.getByRole('checkbox', { name: 'quiet', exact: true });
    await quiet.waitFor();
    assert.equal(await quiet.isEnabled(), true);
    assert.equal(await picker.getByRole('searchbox').inputValue(), 'quiet');
    await picker.getByRole('button', { name: '完成' }).click();
    await settings.getByRole('tab', { name: '节点图标', exact: true }).click();
    await settings.getByRole('tab', { name: '供应商', exact: true }).click();
    for (const [id, status] of [['quiet', '已启用'], ['stopped', '已停用'], ['keyless', '已启用']]) {
      await settings.locator(`[data-icon-key="provider:${id}"]`).getByText(status, { exact: true }).waitFor();
    }
    await settings.getByRole('button', { name: '返回看板', exact: true }).click();
  } finally {
    await directory.stop();
  }
}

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
    const icon = await page.evaluate(async () => {
      const [entry] = await fetch('/api/plugin-pages').then(response => response.json());
      const response = await fetch(entry.icon);
      return { status: response.status, type: response.headers.get('Content-Type'), url: entry.icon };
    });
    assert.equal(icon.status, 200);
    assert.match(icon.type, /^image\/svg\+xml/);
    assert.match(icon.url, /\/icons\/vane\.svg$/);
    // Magpie may paint a monochrome icon as a mask using the sidebar ink.
    await button.locator('.nav-pic :is(img, .mask)').waitFor();
    const frame = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
    const embeddedDirectory = await holdDirectory(page);
    await button.click();
    await checkDirectory(frame, embeddedDirectory);
    await frame.locator('.metric-value').first().waitFor();
    assert.equal(await frame.locator('#fullscreen').isVisible(), false);
    assert.ok(await frame.locator('.brandmark use').evaluate(mark => mark.getBBox().width > 0));
    assert.ok(page.frames().some(f => f.url().includes('/_magpie/service/')));
    const request = () => fetch(`${gateway}/v1/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'fixture/m', messages: [{ role: 'user', content: 'exercise' }], stream: true, stream_options: { include_usage: true } }) });
    // The gateway learns the model's token estimate from completed usage-bearing streams.
    for (let i = 0; i < 3; i++) {
      const warm = await request();
      assert.equal(warm.status, 200);
      await warm.text();
    }
    const result = await request();
    assert.equal(result.status, 200);
    await frame.getByRole('button', { name: /实时并发.*回传中/ }).waitFor({ timeout: 5000 });
    await frame.locator('#providers .model-caption .model-name').getByText('m', { exact: true }).waitFor({ timeout: 5000 });
    await frame.locator('#providers .model-speed[data-measured]').waitFor({ timeout: 5000 });
    await result.text();
    const metric = frame.locator('[data-reading="0"] .metric-value');
    await metric.getByText(String(expected), { exact: true }).waitFor();
    await frame.locator('.request').first().click();
    await frame.locator('#trace-detail').getByText(/HTTP 200/).waitFor();
    await frame.locator('#open-standalone').click();
    await frame.getByRole('textbox', { name: '独立网页地址' }).waitFor();
    assert.equal(await frame.getByRole('textbox', { name: '独立网页地址' }).inputValue(), new URL(service).href);
    await frame.locator('#standalone-address').evaluate(popover => popover.hidePopover());
    await frame.getByRole('button', { name: '设置', exact: true }).click();
    const boardSettings = frame.getByRole('dialog', { name: '设置', exact: true });
    await boardSettings.getByRole('group', { name: '控件材质', exact: true }).getByText('半透明', { exact: true }).click();
    await boardSettings.getByRole('button', { name: '返回看板', exact: true }).click();
    await frame.locator('html[data-control-material=translucent]').waitFor({ state: 'attached', timeout: 15000 });
    await expectHostOptions(page);
    // Magpie accepts at most one write per installed plugin each second.
    await page.waitForTimeout(1050);
    await page.evaluate(() => show('settings'));
    await page.locator(':is([data-set="plugins"], .nav-sub .nav-s):visible').filter({ hasText: /^(插件|Plugins)$/ }).first().click();
    const settings = page.frameLocator('#setPage-plugins .plugin-panel iframe');
    await settings.getByRole('radio', { name: '跟随系统' }).waitFor();
    await settings.getByRole('radio', { name: '浅色' }).check();
    await settings.getByRole('button', { name: /^默认时间范围/ }).click();
    await settings.getByRole('option', { name: '今天', exact: true }).click();
    await settings.getByRole('switch', { name: '播放动效' }).uncheck();
    await settings.getByRole('switch', { name: '显示独立网页快捷入口' }).uncheck();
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
    await frame.locator('[data-reading="0"] .metric-value').getByText(String(expected), { exact: true }).waitFor();
    assert.equal(await frame.locator('#chart').getAttribute('data-motion'), 'off');
    await frame.locator('#providers .node-figure img[src="shared/icons/prism.svg"]').first().waitFor();
    const standalone = await browser.newPage();
    const standaloneDirectory = await holdDirectory(standalone);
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
    await checkDirectory(standalone, standaloneDirectory);
    assert.equal(await standalone.locator('html').getAttribute('data-theme'), 'light');
    assert.match(await standalone.locator('#period-toggle').textContent(), /今天/);
    assert.equal(await standalone.locator('#open-standalone').isVisible(), false);
    assert.equal(await standalone.locator('#fullscreen').isVisible(), true);
    if (await standalone.locator('#fullscreen').isEnabled()) {
      await standalone.locator('#fullscreen').click();
      await standalone.waitForFunction(() => Boolean(document.fullscreenElement));
      await standalone.locator('#fullscreen').click();
      await standalone.waitForFunction(() => !document.fullscreenElement);
    }
    // The browser opened by an installed, host-managed service writes the
    // same registration as the embedded board and the Installed options pane.
    await standalone.goto(new URL('?theme=light&window=today', service).href);
    await standalone.getByRole('button', { name: '设置', exact: true }).click();
    const webSettings = standalone.getByRole('dialog', { name: '设置', exact: true });
    await webSettings.getByRole('button', { name: '应用', exact: true }).waitFor({ timeout: 6000 });
    const webOptions = await standalone.evaluate(() => ({ ...preferences, ambient: 'soft', motionScale: 1.5,
      canvasMaterial: 'translucent', textColor: '#29354a', nodePadding: 8,
      nodeDisplay: { limit: 3, sort: 'tokens', showIdle: true, pins: { client: ['codex'], provider: ['fixture'] } },
      overrides: [...preferences.overrides, { role: 'client', id: 'codex', source: 'url', value: 'https://example.invalid/icon.svg', color: '#8656aa' }],
    }));
    await webSettings.locator('input[type=file]').setInputFiles({ name: 'vane-settings.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ plugin: 'ezio-magpie-page-vane', options: webOptions })) });
    await webSettings.getByRole('status').getByText(/已读取配置/).waitFor();
    await webSettings.getByRole('radio', { name: '深色' }).check();
    await webSettings.getByRole('button', { name: /^默认时间范围/ }).click();
    await webSettings.getByRole('option', { name: '近 7 天', exact: true }).click();
    await webSettings.getByRole('button', { name: '返回看板', exact: true }).click();
    await webSettings.waitFor({ state: 'hidden', timeout: 18000 }).catch(async error => {
      const persisted = await page.evaluate(async () => {
        const [entry] = await fetch('/api/plugin-pages').then(res => res.json());
        const options = await fetch('/api/plugin-pages/options', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({spec: entry.spec}) }).then(res => res.json());
        return { theme: options.theme, window: options.window };
      });
      throw Error(`Browser save did not close: ${await webSettings.getByRole('status').textContent()}; persisted ${JSON.stringify(persisted)}`, { cause: error });
    });
    assert.equal(await standalone.locator('html').getAttribute('data-theme'), 'dark');
    assert.match(await standalone.locator('#period-toggle').textContent(), /近 7 天/);
    await standalone.reload();
    await standalone.locator('html[data-theme=dark]').waitFor();
    assert.match(await standalone.locator('#period-toggle').textContent(), /近 7 天/);
    await standalone.close();

    // The Installed row can edit the same values and resets them for the next engine.
    await page.evaluate(() => show('plugins'));
    await page.getByRole('tab', { name: /已安装|Installed/ }).click();
    const installed = page.locator('.pm-row').filter({ hasText: /Vane|vane/ });
    await installed.getByRole('button', { name: /^(选项|Options)$/ }).click();
    const editor = installed.getByRole('textbox', { name: /^(选项|Options)$/ });
    const installedOptions = JSON.parse(await editor.inputValue());
    assert.equal(installedOptions.window, '7d');
    assert.equal(installedOptions.theme, 'dark');
    assert.equal(installedOptions.showStandaloneShortcut, false);
    assert.equal(installedOptions.schemaVersion, 1);
    assert.equal(installedOptions.controlMaterial, 'translucent');
    assert.deepEqual(installedOptions, { ...webOptions, window: '7d', theme: 'dark' });
    if (engine.name() === 'chromium') {
      await editor.fill('{"theme":"system","window":"24","motion":true,"icons":{}}');
      await installed.getByRole('button', { name: /^(保存|Save)$/ }).click();
      await editor.waitFor({ state: 'detached' });
    }
    // WebKit may report an aborted service fetch as a CORS pageerror while an
    // options save replaces the sandboxed frame. All post-save UI assertions
    // above still have to pass; reject any unrelated script or network errors.
    const transient = errors.filter(message => engine.name() === 'webkit' && /\/_magpie\/service\/api\/(snapshot|(?:events|summary|archive|providers)(?:\?[^ ]*)?) due to access control checks\.$/.test(message));
    assert.deepEqual(errors.filter(message => !transient.includes(message)), []);
    console.log(JSON.stringify({ browser: engine.name(), build: browser.version(), title: 'Vane概览', route: 'responding → archived', calls: expected,
      settings: 'embedded Return → host panel → hosted browser Return → Installed JSON', transientServiceErrors: transient.length }));
  } finally { await browser.close(); }
}
(async () => { await check(chromium, 4); await check(webkit, 8); })().catch(err => { console.error(err); process.exitCode = 1; });
