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
        fixture.fake.finish(1);
        await live.locator('.status.ok').waitFor();
        await inspector.locator('.ir-metrics').getByText('1.52 s', { exact: true }).waitFor();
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
  } finally { await browser.close(); fixture.stop(); }
}

Promise.allSettled([chromium, webkit].map(check)).then(results => {
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason); process.exitCode = 1; }
});
