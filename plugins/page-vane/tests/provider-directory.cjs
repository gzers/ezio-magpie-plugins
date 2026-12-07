const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function verify(engine) {
  const fixture = await serve();
  const browser = await engine.launch();
  try {
    const writeDirectory = rows => writeFileSync(fixture.providerFile, JSON.stringify({ providers: rows }));
    const provider = (id, name, off) => ({ id, name, off, chat: 'http://localhost/v1', key: 'not-for-the-page' });
    const brook = provider('brook', 'Brook', false);
    writeDirectory([brook, provider('quiet', 'Quiet channel', false), provider('removed', 'Removed channel', false), provider('off', 'Stopped channel', true)]);
    const page = await browser.newPage();
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const holdLedger = async route => { await pending; await route.continue(); };
    await page.route('**/api/archive?*', holdLedger);
    await page.route('**/api/trace?*', route => route.fulfill({ json: { id: 'test', routes: [], ids: [], seq: 0 } }));
    await page.route('**/api/snapshot', async route => {
      const response = await route.fetch();
      const snapshot = await response.json();
      await route.fulfill({ response, json: { ...snapshot, routes: [] } });
    });
    await page.goto(fixture.url);
    const settings = page.getByRole('dialog', { name: '设置', exact: true });
    const open = () => page.getByRole('button', { name: '设置', exact: true }).click();
    const close = () => settings.getByRole('button', { name: '返回看板', exact: true }).click();
    await open();
    await settings.getByRole('tab', { name: '节点展示', exact: true }).click();
    await settings.locator('[data-pin-picker="client"] .vane-node-picker-trigger').click();
    const agent = settings.getByRole('dialog', { name: '选择Agent节点' });
    await agent.getByText('正在读取 Agent 请求记录…', { exact: true }).waitFor();
    release();
    const codex = agent.getByRole('checkbox', { name: 'Codex', exact: true });
    await codex.waitFor();
    assert.equal(await codex.isEnabled(), true);
    await agent.locator('[data-node-choice=codex]').click();
    assert.equal(await codex.isChecked(), true);
    await agent.getByRole('button', { name: '完成' }).click();
    await settings.getByRole('tab', { name: '节点图标', exact: true }).click();
    await settings.getByRole('tab', { name: '节点绑定', exact: true }).click();
    await settings.getByRole('button', { name: '供应商', exact: true }).click();
    const row = id => settings.locator(`[data-bind-key="provider:${id}"]`);
    await row('quiet').getByText('已启用', { exact: true }).waitFor();
    await row('off').getByText('已停用', { exact: true }).waitFor();
    await row('lake').getByText('状态未知', { exact: true }).waitFor();
    const response = await page.evaluate(async () => {
      const credential = document.querySelector('meta[name="vane-api"]').content;
      const response = await fetch('api/providers', { headers: { 'X-Vane-Key': credential } });
      return response.json();
    });
    assert.equal(response.complete, false); // The fixture has no accounts endpoint.
    assert.deepEqual(response.providers.map(p => Object.keys(p).sort()), Array(4).fill(['enabled', 'id', 'name']));

    await close();
    await settings.waitFor({ state: 'hidden' });
    let releaseDirectory;
    const directoryWait = new Promise(resolve => { releaseDirectory = resolve; });
    await page.route('**/api/providers', async route => { await directoryWait; await route.continue(); });
    try {
      writeDirectory([brook, provider('off', 'Renamed channel', false), provider('new', 'New channel', true)]);
      await open();
      await settings.getByRole('tab', { name: '节点图标', exact: true }).click();
      await settings.getByRole('tab', { name: '节点绑定', exact: true }).click();
    await settings.getByRole('button', { name: '供应商', exact: true }).click();
      await row('quiet').click();
      const icons = settings.getByRole('dialog', { name: '选择图标' });
      await icons.getByText('图片地址与节点配色', { exact: true }).click();
      const draft = icons.getByRole('textbox', { name: 'HTTPS 图片地址' });
      await draft.fill('https://example.test/unsaved.png');
      releaseDirectory();
      await row('new').getByText('已停用', { exact: true }).waitFor();
      await row('off').getByText('Renamed channel', { exact: true }).waitFor();
      await row('off').getByText('已启用', { exact: true }).waitFor();
      assert.equal(await row('removed').count(), 0);
      assert.equal(await draft.inputValue(), 'https://example.test/unsaved.png');
      await icons.getByRole('button', { name: '应用到节点' }).click();
      await row('quiet').getByText('图片地址', { exact: true }).waitFor();
      await settings.getByRole('tab', { name: '节点展示', exact: true }).click();
      assert.match(await settings.locator('[data-pin-picker="client"] .vane-node-picker-trigger').textContent(), /Codex/);
    } finally { releaseDirectory(); }
    console.log(`${engine.name()}: directory, safe projection, delayed Agent candidates and settings reopen`);
  } finally {
    await browser.close();
    fixture.stop();
  }
}

(async () => {
  const { providerCatalog } = await import('../projection.mjs');
  const configured = { providers: [{ id: 'configured', chat: 'https://localhost' }, { id: 'subscription', off: true }] };
  const seats = { data: [{ provider: 'configured', on: false }, { provider: 'subscription', on: false }, { provider: 'new-login', on: false }] };
  assert.deepEqual(providerCatalog(configured, seats), { complete: true, providers: [
    { id: 'configured', name: 'configured', enabled: true },
    { id: 'subscription', name: 'subscription', enabled: false },
    { id: 'new-login', name: 'new-login', enabled: true },
  ] });
  assert.equal(providerCatalog(undefined, seats).providers[0].enabled, null);
  for (const engine of [chromium, webkit]) await verify(engine);
})().catch(error => { console.error(error); process.exitCode = 1; });
