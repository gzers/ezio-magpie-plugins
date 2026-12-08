const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { origin, key, service } = JSON.parse(process.env.VANE_HOST_FIXTURE);

async function verify(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 840 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/?k=${encodeURIComponent(key)}`);
    const data = await page.evaluate(async () => {
      const [entry] = await fetch('/api/plugin-pages').then(response => response.json());
      const image = await fetch(entry.icon);
      return { title: entry.titles.zh, mime: image.headers.get('Content-Type') };
    });
    assert.equal(data.title, 'Vane概览');
    assert.match(data.mime, /^image\/svg/);
    const navigation = page.locator('button[data-plugin-page]').filter({ hasText: /Vane|概览/ });
    await navigation.locator('.nav-pic :is(img, .mask)').waitFor();
    await navigation.click();
    const frame = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
    await frame.getByRole('button', { name: '设置', exact: true }).click();
    const settings = frame.getByRole('dialog', { name: '设置', exact: true });
    await settings.waitFor();
    assert.equal(await frame.locator('html').getAttribute('data-base'), 'off');
    assert.equal(await frame.locator('#fullscreen').isVisible(), false);
    await settings.getByRole('tab', { name: '节点图标' }).click();
    await settings.getByRole('tab', { name: '节点绑定' }).click();
    await settings.getByRole('button', { name: '供应商', exact: true }).click();
    await settings.locator('[data-bind-key="provider:fixture"]').getByText('立方体', { exact: true }).waitFor();
    await settings.getByRole('tab', { name: '常规' }).click();
    await settings.getByRole('button', { name: /^内嵌默认时间范围/ }).click();
    await settings.getByRole('option', { name: '近 7 天', exact: true }).click();
    await settings.getByRole('tab', { name: '备份同步', exact: true }).click();
    await settings.getByRole('button', { name: '导出 ZIP', exact: true }).click();
    await settings.getByText(/ZIP 已保存到/).waitFor();
    await settings.getByRole('button', { name: '返回看板', exact: true }).click();
    await settings.waitFor({ state: 'hidden' });
    await frame.locator('#period-toggle').getByText('近 7 天', { exact: true }).waitFor();

    const independent = await browser.newPage();
    await independent.goto(service);
    await independent.locator('#period-toggle').getByText('近 24 小时', { exact: true }).waitFor();
    assert.equal(await independent.locator('#open-standalone').isVisible(), false);
    assert.equal(await independent.locator('#fullscreen').isVisible(), true);
    const shared = await independent.evaluate(() => preferences.overrides.find(row => row.id === 'fixture'));
    assert.equal(shared.value, 'generic:cube');

    await page.evaluate(() => show('settings'));
    await page.locator(':is([data-set="plugins"], .nav-sub .nav-s):visible').filter({ hasText: /^(插件|Plugins)$/ }).first().click();
    const panel = page.frameLocator('#setPage-plugins .plugin-panel iframe');
    const panelDialog = panel.getByRole('dialog', { name: '设置', exact: true });
    await panelDialog.waitFor();
    assert.equal(await panelDialog.getByRole('tab', { name: '常规' }).getAttribute('aria-selected'), 'true');
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'sidebar, host settings, CLI binding, ZIP export, display scopes and fullscreen controls');
  } finally { await browser.close(); }
}

(async () => {
  for (const engine of [chromium, webkit]) await verify(engine);
})().catch(error => { console.error(error); process.exitCode = 1; });
