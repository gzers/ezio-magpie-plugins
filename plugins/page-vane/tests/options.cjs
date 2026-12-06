const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
const inOrder = options => ({ ...options, overrides: [...options.overrides].sort((a, b) => `${a.role}:${a.id}`.localeCompare(`${b.role}:${b.id}`)) });

async function verify(engine) {
  const fixture = await serve();
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 540, height: 960 }, reducedMotion: 'reduce' });
    const errors = [];
    const settledArchive = target => target.waitForFunction(() => archiveState === 'ready' && !windowRead);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(fixture.url);
    const settings = page.getByRole('button', { name: '设置', exact: true });
    await page.locator('#clients .node-card').first().waitFor();
    await settings.click();
    const settingsDialog = page.getByRole('dialog', { name: '设置' });
    const tab = name => settingsDialog.getByRole('tab', { name, exact: true }).click();
    const button = name => settingsDialog.getByRole('button', { name, exact: true });
    const fill = (payload) => settingsDialog.locator('input[type=file]').setInputFiles({
      name: 'vane-settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)),
    });
    await tab('节点展示');
    await settingsDialog.getByRole('slider', { name: '每侧直显数量' }).press('Home');
    await settingsDialog.getByRole('button', { name: /^Agent/ }).click();
    const picker = page.getByRole('dialog', { name: '选择Agent节点' });
    await picker.locator('[data-node-choice="opencode"]').click();
    assert.equal(await picker.locator('.vane-node-picker-quota').textContent(), '1/1');
    assert(await picker.getByRole('checkbox', { name: 'Codex' }).isDisabled());
    await picker.getByRole('button', { name: '完成' }).click();
    await button('返回看板').click();
    await settingsDialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => preferences.nodeDisplay.pins.client), ['opencode']);
    await settledArchive(page);
    await page.reload();
    await settings.click();
    assert.equal(await settingsDialog.getByRole('tab', { name: '常规' }).getAttribute('aria-selected'), 'true');
    const first = await page.evaluate(() => vaneOptions.defaultOptions);
    const options = { ...first, theme: 'light', window: 'all', motion: false, ambient: 'soft', motionScale: 1.5,
      canvasMaterial: 'translucent', controlMaterial: 'solid', textColor: '#29354a', nodePadding: 8, showStandaloneShortcut: false,
      nodeDisplay: { limit: 2, sort: 'tokens', showIdle: true, pins: { client: ['opencode', 'codex'], provider: ['krill-1', 'codekey'] } },
      overrides: [{ role: 'client', id: 'opencode', color: '#8656aa' }, { role: 'provider', id: 'codekey', source: 'url', value: 'https://example.invalid/logo.svg?v=7' }],
    };
    await fill({ plugin: 'ezio-magpie-page-vane', options });
    await settingsDialog.getByText('已读取配置，点「应用」保存。').waitFor();
    await button('应用').click();
    await settingsDialog.waitFor({ state: 'hidden' });
    await settledArchive(page);
    await page.reload();
    await page.locator('html[data-theme=light]').waitFor({ state: 'attached' });
    const reloaded = await page.evaluate(() => preferences);
    assert.deepEqual(inOrder(reloaded), inOrder(options));
    assert.deepEqual(await page.locator('#clients .node-card').evaluateAll(cards => cards.map(card => card.dataset.node)), ['opencode', 'codex']);
    const pinnedImages = page.locator('#providers .node-card img');
    await pinnedImages.filter({ visible: true }).nth(1).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('#providers .node-card img')].every(img => img.complete && img.naturalWidth > 0));
    await settings.click();
    await fill({ plugin: 'ezio-magpie-page-vane', options: { ...options, schemaVersion: 90 } });
    await settingsDialog.getByText(/无法导入配置/).waitFor();
    const downloadPromise = page.waitForEvent('download');
    await button('导出').click();
    const download = await downloadPromise;
    const saved = JSON.parse(require('node:fs').readFileSync(await download.path(), 'utf8'));
    assert.deepEqual(inOrder(saved.options), inOrder(options));
    await page.keyboard.press('Escape');
    await settingsDialog.waitFor({ state: 'hidden' });
    await settings.click();
    await page.route('**/api/options', route => route.request().method() === 'POST' ? route.fulfill({ status: 503 }) : route.continue());
    await settingsDialog.getByRole('radio', { name: '深色' }).check();
    await button('返回看板').click();
    await settingsDialog.getByText(/保存失败，草稿已保留/).waitFor();
    assert.equal(await settingsDialog.getByRole('radio', { name: '深色' }).isChecked(), true);
    assert.equal(await page.evaluate(() => preferences.theme), 'light');
    await page.unroute('**/api/options');
    await button('返回看板').click();
    await settingsDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => preferences.theme), 'dark');
    await settings.click();
    await fill({ theme: 'dark', window: '24', motion: true, icons: { 'provider:codekey': 'prism' } });
    await settingsDialog.getByText('已读取配置，点「应用」保存。').waitFor();
    await button('应用').click();
    await settingsDialog.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => preferences.overrides), [{ role: 'provider', id: 'codekey', source: 'library', value: 'generic:cube' }]);
    // Reopening the editor must use persisted preferences, while temporary
    // toolbar overrides stay in effect until their default is explicitly changed.
    await settledArchive(page);
    await page.goto(fixture.url + '?theme=light&window=all');
    await settledArchive(page);
    await settings.click();
    assert.equal(await settingsDialog.getByRole('radio', { name: '深色' }).isChecked(), true);
    await settingsDialog.getByRole('radio', { name: '跟随系统' }).check();
    await settingsDialog.getByRole('button', { name: /^默认时间范围/ }).click();
    await settingsDialog.getByRole('option', { name: '今天', exact: true }).click();
    await page.keyboard.press('Escape');
    await settingsDialog.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => preferences.theme), 'system');
    assert.equal(await page.evaluate(() => preferences.window), 'today');
    assert.equal(new URL(page.url()).searchParams.has('theme'), false);
    assert.equal(new URL(page.url()).searchParams.has('window'), false);
    await settledArchive(page);
    await page.reload();
    await settings.click();
    assert.equal(await settingsDialog.getByRole('radio', { name: '跟随系统' }).isChecked(), true);
    await settingsDialog.getByRole('radio', { name: '深色' }).check();
    const other = await browser.newPage();
    await other.goto(fixture.url);
    await other.getByRole('button', { name: '设置', exact: true }).click();
    await other.getByRole('radio', { name: '浅色' }).check();
    await other.getByRole('button', { name: '返回看板' }).click();
    await other.getByRole('dialog', { name: '设置' }).waitFor({ state: 'hidden' });
    await settledArchive(other);
    await other.close();
    await button('返回看板').click();
    await settingsDialog.getByRole('status').getByText(/其他入口已更新设置/).waitFor();
    assert.equal(await settingsDialog.getByRole('radio', { name: '深色' }).isChecked(), true);
    await button('读取已保存设置').click();
    await settingsDialog.getByRole('status').getByText('已读取保存的设置。').waitFor();
    assert.equal(await settingsDialog.getByRole('radio', { name: '浅色' }).isChecked(), true);
    await button('恢复默认').click();
    await button('返回看板').click();
    await settingsDialog.waitFor({ state: 'hidden' });
    await settledArchive(page);
    await page.reload();
    assert.deepEqual(await page.evaluate(() => preferences), await page.evaluate(() => vaneOptions.defaultOptions));
    await settledArchive(page);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'pinned order, full JSON round trip, legacy migration, retry, URL precedence, multi-tab conflicts and reset');
  } finally { await browser.close(); fixture.stop(); }
}
(async () => { for (const engine of [chromium, webkit]) await verify(engine); })().catch(error => { console.error(error); process.exitCode = 1; });
