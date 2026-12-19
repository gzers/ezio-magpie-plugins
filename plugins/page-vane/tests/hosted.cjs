const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { origin, key, service, gateway, scenario, packageVersion, colorIcon, sidebarIcon } = JSON.parse(process.env.VANE_HOST_FIXTURE);

async function verifyAdvisor(boards, engine, initialMetrics) {
  const raw = await fetch(`${gateway}/v1/magpie/usage/requests?period=last:24h&via=through&computer=this`);
  assert.equal(raw.status, 200);
  const { rows, calls, input, output } = await raw.json();
  assert.deepEqual([calls, input, output], [2, 24, 13]);
  assert.deepEqual(rows.map(r => [r.route_id, r.model, r.ms]), [[601, 'consultant', 0], [601, 'executor', 500]]);
  const readings = [];
  for (const board of boards) {
    const record = board.locator(`#requests [data-record="${(601).toString(36)}"]`);
    await record.waitFor();
    readings.push([await board.locator('#metrics .metric-value').allTextContents(), await record.locator('.request-model').innerText(),
      await record.locator('.request-duration').innerText()]);
  }
  const expected = [['1', '37', '100.0%', '0.10s', '0'], 'executor', '0.50 s'];
  console.log(engine.name(), 'Magpie advisor + executor: two billable calls → embedded / standalone', JSON.stringify(readings));
  assert.deepEqual(initialMetrics, ['计算中', '37', '计算中', '计算中']);
  assert.deepEqual(readings, [expected, expected]);
}

async function openAdvisorDuringScan(page, engine) {
  let release;
  const resume = new Promise(resolve => { release = resolve; });
  await page.route('**/api/archive?*', async route => { await resume; await route.continue(); }, { times: 1 });
  try {
    await page.goto(service);
    await page.locator('[data-reading="1"] .metric-value').filter({ hasText: /^37$/ }).waitFor();
    const values = await page.locator('#archive-metrics .metric-value').allTextContents();
    console.log(engine.name(), 'advisor window before full ledger', JSON.stringify(values));
    return values;
  } finally { release(); }
}

async function verifyLedger(embedded, standalone, engine) {
  const raw = await fetch(`${gateway}/v1/magpie/usage/requests?period=last:24h&via=through&computer=this&limit=20`);
  assert.equal(raw.status, 200);
  const { rows, calls, errors, canceled, input, output } = await raw.json();
  assert.equal(rows.length, 6);
  assert.deepEqual([calls, errors, canceled, input, output], [5, 2, 1, 171, 62]);
  assert.equal(rows.find(row => row.route_id === 104).canceled, true);
  assert.equal(Boolean(rows.find(row => row.route_id === 105).canceled), false);
  const expected = ['5', '233', '50.0%', '0.30s', '0'];
  const readings = [];
  const breakdowns = [];
  const paths = [];
  for (const board of [embedded, standalone]) {
    await board.locator('#archive-metrics [data-reading="3"] .metric-value').filter({ hasText: '0.30s' }).waitFor();
    const values = await board.locator('#metrics .metric-value').allTextContents();
    readings.push(values);
    const quiet = board.locator('#providers .node-card').filter({ hasText: /quiet/i });
    await quiet.click();
    const focus = board.locator('#focus-breakdown');
    await focus.locator('.breakdown-share').first().waitFor();
    breakdowns.push([await focus.locator('.coverage-total strong').innerText(),
      await focus.locator('.breakdown-share').first().innerText()]);
    const node = await quiet.getAttribute('data-node');
    paths.push({ tooltip: await quiet.getAttribute('title'), quantity: await board.locator(`#mobile-map [data-pair="codex-${node}"] .mono`).textContent(),
      dashed: await board.locator(`#branch-${node}`).getAttribute('stroke-dasharray') });
    await board.locator('#close-detail').click();
    await board.locator('#gateway').click();
    assert.deepEqual(await focus.locator('.coverage-key b').allTextContents(), ['2 条', '3 条']);
    await board.locator('#close-detail').click();
  }
  console.log(engine.name(), 'Magpie ledger → embedded / standalone', JSON.stringify(readings),
    'handed-on provider tokens and share', JSON.stringify(breakdowns));
  assert.deepEqual(breakdowns, [['13', '100.0%'], ['13', '100.0%']]);
  assert.deepEqual(readings, [expected, expected]);
  for (const path of paths) {
    assert.match(path.tooltip, /13 已计量 Token/);
    assert.equal(path.quantity, '13已知部分');
    assert.equal(path.dashed, null);
  }
}

async function verifyStream(boards) {
  const reading = (board, index, value) => board.locator(`[data-reading="${index}"] .metric-value`).filter({ hasText: value });
  const reply = await fetch(`${gateway}/v1/chat/completions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'codex_cli_rs/0.1' },
    body: JSON.stringify({ model: 'fixture/m', messages: [{ role: 'user', content: 'fixture' }], stream: true,
      stream_options: { include_usage: true } }),
  });
  assert.equal(reply.status, 200);
  const completed = reply.text();
  await Promise.all(boards.map(async board => {
    await board.locator('#live-metric-value').filter({ hasText: /^1$/ }).waitFor();
    await board.locator('.current-marker[data-direction="return"]').first().waitFor({ state: 'attached' });
  }));
  assert.match(await completed, /\[DONE\]/);
  await Promise.all(boards.map(async board => {
    await board.locator('#live-metric-value').filter({ hasText: /^0$/ }).waitFor();
    await reading(board, 0, /^6$/).waitFor();
    await reading(board, 1, /^309$/).waitFor();
  }));
  const ledger = await (await fetch(`${gateway}/v1/magpie/usage/requests?period=last:24h&via=through&computer=this`)).json();
  const last = ledger.rows[0];
  assert.deepEqual([ledger.calls, last.provider, last.model, last.in, last.out], [6, 'fixture', 'm', 4, 72]);
  console.log('Hosted stream: both boards showed the returning request and archived the same 76 tokens as Magpie');
}

async function verify(engine) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 840 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/?k=${encodeURIComponent(key)}`);
    // A fresh Magpie 0.1.6631 profile shows onboarding above the navigation.
    await page.addStyleTag({content: '.pnote{display:none!important}'});
    const data = await page.evaluate(async () => {
      const [entry] = await fetch('/api/plugin-pages').then(response => response.json());
      const image = await fetch(entry.icon);
      return { title: entry.titles.zh, mime: image.headers.get('Content-Type'), svg: await image.text() };
    });
    assert.equal(data.title, 'Vane概览');
    assert.match(data.mime, /^image\/svg/);
    assert.equal(data.svg, sidebarIcon);
    const navigation = page.locator('button[data-plugin-page]').filter({ hasText: /Vane|概览/ });
    await navigation.locator('.nav-pic :is(img, .mask)').waitFor();
    await navigation.click();
    const frame = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
    await frame.getByRole('button', { name: '设置', exact: true }).click();
    assert.equal(await frame.locator('meta[name=vane-version]').getAttribute('content'), packageVersion);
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
    const backup = settings.locator('[data-backup-result]');
    await backup.waitFor();
    assert.equal(await backup.evaluate(el => el.open), false);
    await backup.locator('summary').click();
    await settings.getByText(/ZIP 已保存到/).waitFor();
    await settings.getByRole('button', { name: '返回看板', exact: true }).click();
    await settings.waitFor({ state: 'hidden' });
    await frame.locator('#period-toggle').getByText('近 7 天', { exact: true }).waitFor();

    const independent = await browser.newPage();
    let initialMetrics;
    if (scenario === 'advisor') initialMetrics = await openAdvisorDuringScan(independent, engine);
    else await independent.goto(service);
    await independent.locator('#period-toggle').getByText('近 24 小时', { exact: true }).waitFor();
    assert.equal(await independent.locator('#open-standalone').isVisible(), false);
    assert.equal(await independent.locator('#fullscreen').isVisible(), true);
    const shared = await independent.evaluate(() => preferences.overrides.find(row => row.id === 'fixture'));
    assert.equal(shared.value, 'generic:cube');
    if (scenario === 'advisor') await verifyAdvisor([frame, independent], engine, initialMetrics);
    else {
      await verifyLedger(frame, independent, engine);
      if (engine === webkit) await verifyStream([frame, independent]);
    }

    await page.evaluate(() => show('settings'));
    await page.locator(':is([data-set="plugins"], .nav-sub .nav-s):visible').filter({ hasText: /^(插件|Plugins)$/ }).first().click();
    const panel = page.frameLocator('#setPage-plugins .plugin-panel iframe');
    const panelDialog = panel.getByRole('dialog', { name: '设置', exact: true });
    await panelDialog.waitFor();
    assert.equal(await panelDialog.getByRole('tab', { name: '常规' }).getAttribute('aria-selected'), 'true');
    if (process.env.VANE_VERIFY_INSTALL_ICONS === '1') {
      const expected = decodeURIComponent(colorIcon.split(',')[1]);
      const readIcon = image => image.evaluate(async img => { await img.decode(); return fetch(img.currentSrc).then(response => response.text()); });
      await page.locator('[data-view=plugins]').first().click();
      await page.locator('#nav').getByText(/^(Installed|已安装)$/).first().click();
      const icon = page.locator('#view-plugins .pm-list .pm-logo img').first();
      for (const mode of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: mode });
        assert.equal(await readIcon(icon), expected);
        assert.ok(await navigation.locator('.nav-pic :is(img, .mask)').isVisible());
      }
      await icon.click();
      assert.equal(await readIcon(page.locator('.pm-detail .pm-logo img').first()), expected);
      console.log(engine.name(), 'color icon in installed list and detail, sidebar icon in light and dark');
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'sidebar, host settings, CLI binding, ZIP export, display scopes and fullscreen controls');
  } finally { await browser.close(); }
}

(async () => {
  const requested = process.env.VANE_HOST_ENGINE;
  const engines = [chromium, webkit].filter(engine => !requested || engine.name() === requested);
  assert.ok(engines.length, 'VANE_HOST_ENGINE must be chromium or webkit');
  for (const engine of engines) await verify(engine);
})().catch(error => { console.error(error); process.exitCode = 1; });
