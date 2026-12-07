const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function verify(engine, viewport, colorScheme) {
  const fixture = await serve();
  const browser = await engine.launch();
  try {
    writeFileSync(fixture.providerFile, JSON.stringify({ providers: [{ id: 'quiet', name: 'Quiet', chat: 'https://example.invalid' }] }));
    const page = await browser.newPage({ viewport, colorScheme });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const start = async () => { await page.getByRole('button', { name: '设置', exact: true }).click(); await settings.waitFor(); };
    const settings = page.getByRole('dialog', { name: '设置', exact: true });
    const tab = name => settings.getByRole('tab', { name, exact: true }).click();
    const button = name => settings.getByRole('button', { name, exact: true });
    const choose = async (label, option) => {
      await settings.getByRole('button', { name: new RegExp(`^${label}`) }).click();
      await settings.getByRole('option', { name: option, exact: true }).click();
    };
    await page.goto(fixture.url);
    await start();
    assert.equal(await settings.getByRole('tab', { name: '常规' }).getAttribute('aria-selected'), 'true');
    await choose('默认时间范围', '今天');
    await tab('外观方案');
    await settings.getByRole('button', { name: /星空/ }).first().click();
    await button('关闭方案详情').click();
    await button('新增').click();
    await settings.getByRole('textbox', { name: '方案名称' }).fill('测试外观');
    await button('创建并编辑').click();
    await settings.getByRole('radio', { name: '浅色', exact: true }).check();
    await settings.getByRole('spinbutton', { name: '动画速度倍率' }).fill('2.75');
    await button('应用').click();
    await settings.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => preferences.motionScale), 2.75);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await start();
    await tab('节点展示');
    await settings.getByRole('slider', { name: '每侧直显数量' }).press('Home');
    await settings.locator('[data-pin-picker="provider"] .vane-node-picker-trigger').click();
    const picker = settings.getByRole('dialog', { name: '选择供应商节点' });
    await picker.locator('[data-node-choice=quiet]').click();
    assert.equal(await picker.getByRole('checkbox', { name: 'Quiet', exact: true }).isChecked(), true);
    assert.equal(await picker.locator('.vane-node-picker-quota').textContent(), '1/1');
    await picker.getByRole('button', { name: '完成' }).click();
    await tab('节点图标');
    await settings.getByRole('button', { name: '供应商', exact: true }).click();
    assert.equal(await settings.getByText('通用渠道', { exact: true }).count(), 1);
    await settings.getByRole('tab', { name: '节点绑定', exact: true }).click();
    await settings.locator('[data-bind-key="provider:quiet"]').click();
    const icons = settings.getByRole('dialog', { name: '选择图标' });
    await icons.getByRole('button', { name: '立方体', exact: true }).click();
    await icons.getByRole('button', { name: '应用到节点', exact: true }).click();
    await tab('关于');
    assert.equal(await settings.locator('.vane-cli-entry').count(), 22);
    await tab('常规');
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.evaluate(() => preferences.nodeDisplay.pins.provider), ['quiet']);
    assert.deepEqual(await page.evaluate(() => preferences.overrides), [{ role: 'provider', id: 'quiet', source: 'library', value: 'generic:cube' }]);
    await start();
    await tab('备份同步');
    const download = page.waitForEvent('download');
    await button('导出 ZIP').click();
    const zip = readFileSync(await (await download).path());
    assert.equal(zip.subarray(0, 2).toString(), 'PK');
    await tab('常规');
    await button('恢复默认').click();
    await button('应用').click();
    await settings.waitFor({ state: 'hidden' });
    await start();
    await tab('备份同步');
    await settings.locator('[data-restore-file]').setInputFiles({ name: 'test.zip', mimeType: 'application/zip', buffer: zip });
    const restore = settings.getByRole('dialog').filter({ hasText: '恢复 Vane 设置' });
    await restore.getByRole('button', { name: '应用' }).click();
    await restore.waitFor({ state: 'hidden' });
    await settings.getByText('已恢复并读回设置。').waitFor();
    await button('返回看板').click();
    await settings.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => preferences.window), 'today');
    await start();
    await page.route('**/api/config?*', route => route.request().method() === 'POST' ? route.fulfill({ status: 503, body: '{}' }) : route.continue());
    await choose('默认时间范围', '全部');
    await button('返回看板').click();
    await settings.getByText(/保存失败，草稿已保留/).waitFor();
    assert.equal(await page.evaluate(() => preferences.window), 'today');
    await page.unroute('**/api/config?*');
    await button('返回看板').click();
    await settings.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => preferences.window), 'all');
    await start();
    await tab('外观方案');
    assert.match(await settings.locator('#vane-scope-note').textContent(), /共用方案和版本历史/);
    await settings.locator('[data-look-id]').filter({hasText:'测试外观'}).click();
    await settings.getByRole('spinbutton', { name: '动画速度倍率' }).fill('1.25');
    const savedRevision = page.waitForResponse(response => response.url().includes('/api/config') && response.request().method() === 'POST');
    await button('保存新版本').click();
    const revisionResponse = await savedRevision;
    assert.equal(revisionResponse.status(), 200, revisionResponse.ok() ? '' : JSON.stringify({
      error: await revisionResponse.text(),
      revisions: revisionResponse.request().postDataJSON().appearance.versions.map(({name,revision,profileId})=>({name,revision,profileId})),
    }));
    assert.equal((await revisionResponse.json()).options.motionScale, 1.25);
    await settings.locator('[data-look-status]').getByText(/已保存/).waitFor({state:'attached'});
    await page.reload();
    await page.waitForFunction(() => preferences.motionScale === 1.25);
    await start();
    await tab('节点图标');
    await settings.getByRole('tab', { name: '批量配置', exact: true }).click();
    assert.equal(await settings.locator('#vil-bulk').evaluate(el => getComputedStyle(el).paddingTop), '20px');
    assert.equal(await settings.locator('.vil-prompt-box').evaluate(el => getComputedStyle(el).paddingTop), '14px');
    await tab('外观方案');
    await settings.getByRole('button', { name: /星空/ }).first().click();
    await button('应用').click();
    await settings.waitFor({ state: 'hidden' });
    assert.deepEqual(await page.locator('#vane-effect-backdrop .look-timeline').evaluate(el => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height];
    }), [0, 0, viewport.width, viewport.height]);

    assert.deepEqual(errors, []);
    console.log(engine.name(), 'scenes, appearance revisions, fixed order, icon picker, backup/restore, save failure and retry');
  } finally { await browser.close(); fixture.stop(); }
}

(async () => {
  await verify(chromium, { width: 1100, height: 760 }, 'dark');
  await verify(webkit, { width: 390, height: 844 }, 'light');
})().catch(error => { console.error(error); process.exitCode = 1; });
