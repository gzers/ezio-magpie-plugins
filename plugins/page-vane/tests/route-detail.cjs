const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function check(engine) {
  const browser = await engine.launch();
  const fixture = await serve(['brook', 'lake', 'river']);
  try {
    for (const viewport of [{ width: 1100, height: 760 }, { width: 540, height: 960 }, { width: 390, height: 700 }]) {
      fixture.fake.load(['brook', 'lake', 'river']);
      fixture.fake.keepTrace(true);
      fixture.fake.traceStatus(200);
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce', colorScheme: viewport.width === 390 ? 'light' : 'dark' });
      page.setDefaultTimeout(9000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto(fixture.url);
        await page.locator('#providers .node-card').getByText('lake', { exact: true }).click();
        const inspector = page.locator('#inspector');
        const title = inspector.getByRole('heading', { name: 'lake', exact: true });
        await title.waitFor();
        await inspector.getByRole('heading', { name: '相关请求' }).waitFor();
        const live = inspector.locator('[data-record="5l"]');
        await live.click();
        await inspector.getByText('实时回传', { exact: true }).waitFor();
        assert.equal(await live.getAttribute('aria-expanded'), 'true');
        const liveRow = await live.elementHandle();
        const usage = inspector.locator('#trace-detail [data-pane="usage"]');
        assert.equal(await usage.count(), 0);
        const endpoint = { agent: 'claude', provider: 'lake', model: 'fixture/model', time: new Date().toISOString() };
        const ended = { ...endpoint, id: '5l', attempt: 1, phase: 'done', status: 200 };
        const completed = { ...endpoint, id: 201, done: true, status: 200, ms: 1520, ttft: 350,
          tries: [{ model: endpoint.model, done: true, status: 200, ms: 1480, ttft: 310 }], usage: [{ in: 11, out: 22 }] };
        fixture.fake.publish([ended], [completed]);
        await live.locator('.status.ok').waitFor();
        await inspector.locator('.ir-metrics').getByText('1.52 s', { exact: true }).waitFor();
        await usage.locator('summary').filter({ hasText: '33 Token' }).waitFor();
        assert.equal(await usage.locator('dt').filter({ hasText: /^非缓存输入$/ }).isVisible(), true, 'New terminal usage opens by default');
        await usage.locator('summary').click();
        fixture.fake.publish([ended], [{ ...completed, usage: [{ in: 12, out: 22 }] }]);
        await usage.locator('summary').filter({ hasText: '34 Token' }).waitFor();
        assert.equal(await usage.locator('dt').first().isVisible(), false, 'Updated usage keeps the reader’s closed disclosure');
        assert.ok(await liveRow.evaluate(row => row === document.querySelector('[data-record="5l"]') && row.nextElementSibling.id === 'trace-detail'));
        const fallback = inspector.locator('[data-record="2s"]');
        await fallback.click();
        const details = inspector.locator('#trace-detail');
        await details.getByText('规则 2', { exact: false }).waitFor();
        await details.getByText('回报模型有差异').waitFor();
        assert.match(await details.textContent(), /选定模型.*fixture\/model.*发往上游.*outgoing.*厂商回报.*actual/s);
        await details.locator('[data-pane=excluded] summary').click();
        await details.getByText('上下文窗口不足').waitFor();
        await details.locator('.ir-attempt').first().click();
        await details.locator('.ir-attempt-note').getByText(/HTTP 429/).waitFor();
        await details.locator('[data-pane=context] summary').click();
        const snapshot = await page.evaluateHandle(() => {
          const summary = document.querySelector('[data-pane=context] summary');
          summary.focus();
          const reading = document.getElementById('ir-node-detail');
          reading.scrollTop = reading.scrollHeight;
          return { reading, scroll: reading.scrollTop, summary, row: document.querySelector('[data-record="2s"]') };
        });
        fixture.fake.keepTrace(false);
        fixture.fake.event(0, 'attempt');
        await details.getByText('当前保留所读快照').waitFor();
        const retained = await snapshot.evaluate(({ reading, scroll, summary, row }) => ({
          shift: reading.scrollTop - scroll, focus: summary === document.activeElement, expanded: row.isConnected && row.getAttribute('aria-expanded') === 'true',
        }));
        assert.ok(Math.abs(retained.shift) < 5 && retained.focus && retained.expanded, JSON.stringify(retained));
        assert.equal(await details.locator('.ir-attempt').first().getAttribute('aria-pressed'), 'true');
        await title.waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await fallback.getAttribute('aria-expanded'), 'false');
        await inspector.getByRole('button', { name: /按模型筛选/ }).click();
        await page.getByRole('option', { name: 'fixture/model', exact: true }).click();
        assert.equal(await page.locator('#request-model-filter').inputValue(), 'fixture/model');
        await inspector.getByRole('button', { name: /按状态筛选/ }).click();
        await page.getByRole('option', { name: '最终错误', exact: true }).click();
        await inspector.getByText('没有符合条件的请求').waitFor();
        assert.ok(await inspector.evaluate(() => document.documentElement.scrollHeight === innerHeight && document.documentElement.scrollWidth === innerWidth));
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
      console.log(engine.name(), `${viewport.width}×${viewport.height}`, 'accordion, terminal evidence, anonymous seat, timings, retained reading and filters');
    }
    fixture.fake.traceStatus(403);
    const page = await browser.newPage();
    await page.goto(fixture.url);
    await page.locator('[data-record="2s"]').click();
    await page.locator('#trace-detail').getByText(/宿主拒绝读取尝试轨迹/).waitFor();
    await page.close();
    const time = Date.now();
    const row = { agent: 'codex', provider: 'lake', status: 200, in: 10, out: 900, reasoning: 300, ms: 4000, ttft_ms: 1000 };
    fixture.fake.setLedger([
      { ...row, route_id: 301, t: new Date(time - 1000).toISOString(), req: 'group', model: 'chosen', wire: 'outbound', served: 'reported', upstream: 'relay', swapped: true },
      { ...row, route_id: 302, t: new Date(time - 2000).toISOString(), model: 'legacy-selected' },
    ], { calls: 2, input: 20, output: 1800 });
    const ledgerPage = await browser.newPage();
    try {
      await ledgerPage.goto(fixture.url);
      await ledgerPage.locator(`[data-record="${(301).toString(36)}"]`).first().click();
      const detail = ledgerPage.locator('#trace-detail');
      await detail.getByText('仅有账本', { exact: true }).waitFor();
      await detail.locator('[data-pane=usage] summary').getByText('终态账本用量', { exact: true }).waitFor();
      assert.match(await detail.locator('.ir-model').textContent(), /客户端请求group.*选定模型chosen.*发往上游outbound.*厂商回报reported.*上游归属relay/);
      assert.match(await detail.locator('[data-pane=usage]').textContent(), /输出速度下限≥ 200 tok\/s/);
      const filters = await ledgerPage.locator('#request-model-filter option').allTextContents();
      for (const name of ['group', 'chosen', 'outbound', 'reported']) assert.ok(filters.includes(name));
      await ledgerPage.keyboard.press('Escape');
      await ledgerPage.locator(`[data-record="${(302).toString(36)}"]`).first().click();
      assert.match(await detail.locator('.ir-model').textContent(), /客户端请求未记录.*选定模型legacy-selected/);
    } finally { await ledgerPage.close(); }
  } finally { await browser.close(); fixture.stop(); }
}

Promise.allSettled([chromium, webkit].map(check)).then(results => {
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1; }
});
