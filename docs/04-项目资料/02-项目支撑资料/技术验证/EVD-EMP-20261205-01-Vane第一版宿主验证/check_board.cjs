'use strict';

// Serve the adopted prototype directory over HTTP, then run this script with Node.
// node <script> chromium http://127.0.0.1:53842/
// node <script> webkit   http://127.0.0.1:53842/
// PLAYWRIGHT_MODULE may point to an installed package directory or package name.
const assert = require('node:assert/strict');
const path = require('node:path');

function loadPlaywright() {
  const override = process.env.PLAYWRIGHT_MODULE;
  const choices = override ? [override] : ['playwright', 'playwright-core'];
  for (const name of choices) {
    const moduleName = name.startsWith('.') ? path.resolve(name) : name;
    let entry;
    try {
      entry = require.resolve(moduleName, { paths: [process.cwd(), __dirname] });
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
      continue;
    }
    return require(entry);
  }
  throw new Error(
    `找不到 ${choices.join(' 或 ')}。请安装含目标浏览器的 Playwright，或设置 PLAYWRIGHT_MODULE。`,
  );
}

// Check geometry before Playwright can scroll an element while clicking it. A hit at
// the centre catches a button covered by another panel as well as off-screen controls.
async function checkVisibleRegions(page, expectations) {
  const problems = await page.evaluate((specs) => {
    const problems = [];
    for (const [selector, count, hitTest = false] of specs) {
      const elements = Array.from(document.querySelectorAll(selector));
      if (elements.length !== count) problems.push(`${selector}: expected ${count}, found ${elements.length}`);
      for (const element of elements) {
        const r = element.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.left < -1 || r.top < -1 ||
            r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ||
            getComputedStyle(element).visibility !== 'visible') {
          problems.push(`${selector}: outside viewport or hidden`);
        } else if (hitTest) {
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          if (!hit || !element.contains(hit) || element.closest('[inert]')) problems.push(`${selector}: covered`);
        }
      }
    }
    return problems;
  }, expectations);
  assert.deepEqual(problems, [], '可见区域和操作应在当前视口内');
}

function readMotion(page) {
  return page.evaluate(() => {
    const button = document.querySelector('#motion');
    return {
      media: matchMedia('(prefers-reduced-motion: reduce)').matches,
      state: document.querySelector('#chart').dataset.motion,
      disabled: button.disabled,
      label: button.title,
    };
  });
}

function motionMatches(state, reduced) {
  return state.media === reduced && state.disabled === reduced &&
    state.state === (reduced ? 'off' : 'on') &&
    state.label === (reduced ? '减少动态' : '暂停动效');
}

// Exercise live media changes without reloading. Keep them distinct from initial
// preference reads, and keep engine emulation limits visible in the report.
async function probeLiveMotion(page, openBoard) {
  const transitions = [];
  for (const fromReduced of [false, true]) {
    const requested = !fromReduced;
    // Start each direction on a fresh page in the source state. A failed switch
    // to reduce must not turn an already-running board into a false resume pass.
    await page.emulateMedia({ reducedMotion: fromReduced ? 'reduce' : 'no-preference' });
    await openBoard('design=lens&scene=normal');
    assert(motionMatches(await readMotion(page), fromReduced), '切换前的页面应采用初始系统偏好');
    await page.evaluate(() => {
      window.boardProbeMedia = matchMedia('(prefers-reduced-motion: reduce)');
      window.boardProbeEvents = [];
      window.boardProbeMedia.addEventListener('change', (event) => window.boardProbeEvents.push(event.matches));
    });
    await page.emulateMedia({ reducedMotion: requested ? 'reduce' : 'no-preference' });
    let state;
    let delivered;
    const deadline = Date.now() + 1800;
    do {
      state = await readMotion(page);
      delivered = await page.evaluate((value) => window.boardProbeEvents.includes(value), requested);
      if (delivered && motionMatches(state, requested)) break;
      await page.waitForTimeout(60);
    } while (Date.now() < deadline);
    transitions.push({
      from: fromReduced ? 'reduce' : 'no-preference',
      requested: requested ? 'reduce' : 'no-preference',
      ...state,
      mediaEvent: delivered,
      status: !delivered ? 'no-media-event' : motionMatches(state, requested) ? 'applied' : 'ui-stale',
    });
  }
  return transitions;
}

async function main() {
  const engine = process.argv[2] || 'chromium';
  if (!['chromium', 'webkit'].includes(engine))
    throw new Error('引擎参数可用 chromium 或 webkit');
  const baseUrl = new URL(process.argv[3] || 'http://127.0.0.1:53842/');
  // A caller can point at either the served directory or its entry page.
  if (!baseUrl.pathname.endsWith('/') && !baseUrl.pathname.endsWith('.html'))
    baseUrl.pathname += '/';
  const browser = await loadPlaywright()[engine].launch();
  const desktop = { width: 1366, height: 768 };
  const portrait = { width: 540, height: 960 };
  const passed = [];
  const errors = [];
  const viewportChecks = [];
  try {
    const page = await browser.newPage({ viewport: desktop });
    page.setDefaultTimeout(10000);
    page.on('pageerror', (error) => errors.push(error.message));
    const byId = (id) => page.locator(`#${id}`);
    const metricValues = () => page.locator('.metric-value').allInnerTexts();
    async function openBoard(params = '') {
      const url = new URL('board.html', baseUrl);
      url.search = params;
      await page.goto(url.href);
      await page.locator('.metric-value').first().waitFor();
    }
    function fitsScreen() {
      return page.evaluate(
        () =>
          document.documentElement.scrollHeight <= innerHeight + 1 &&
          document.documentElement.scrollWidth <= innerWidth + 1,
      );
    }
    async function check(name, run) {
      try {
        await run();
      } catch (cause) {
        throw new Error(`${name}失败`, { cause });
      }
      passed.push(name);
    }

    await check('24 小时及指标分母', async () => {
      await openBoard();
      assert.deepEqual(
        (await metricValues()).map((text) => text.replace(/\s/g, '')),
        ['2,284', '2.09M', '99.1%', '1.01s'],
      );
      assert.equal(await page.locator('#requests [data-record]').count(), 4);
      await page.locator('[data-reading="3"]').click();
      assert.match(await byId('metric-detail').innerText(), /1,706/);
      await page.keyboard.press('Escape');
    });
    await check('全部、历史与上下文', async () => {
      await openBoard();
      await page.locator('.segmented [data-window="all"]').click();
      assert.equal((await metricValues())[0], '4,062');
      await byId('period-toggle').click();
      await page.locator('#period-picker [data-window="yesterday"]').click();
      const yesterday = (await metricValues())[0];
      assert.equal(await byId('live-state').innerText(), '历史时段');
      await page.locator('[data-record="reported"]').click();
      await page.locator('[data-detail-view="context"]').click();
      assert.match(await page.locator('.context-pane').innerText(), /83%/);
      assert.match(await page.locator('.context-legend').innerText(), /259\.0K/);
      await byId('close-detail').click();

      const form = byId('period-form');
      await byId('period-toggle').click();
      await form.locator('[name="from"]').fill('2026-12-03');
      await form.locator('[name="to"]').fill('2026-12-02');
      await form.locator('[type="submit"]').click();
      assert(await byId('period-picker').isVisible(), '倒置日期应该留在筛选面板');
      await form.locator('[name="to"]').fill('2026-12-03');
      await form.locator('[type="submit"]').click();
      assert.equal((await metricValues())[0], yesterday);
    });
    await check('跨渠道 429、单条回放与停止', async () => {
      await openBoard('scene=normal&request=fallback');
      assert.match(await page.locator('.steps').innerText(), /HTTP 429/);
      assert.equal(await page.locator('[data-attempt]').count(), 2);
      await page.locator('[data-attempt="0"]').click();
      await page.locator('[data-replay="start"]').click();
      assert.equal(await byId('chart').getAttribute('data-flight'), 'replay');
      await page.locator('[data-replay="next"]').click();
      await page.locator('[data-replay="stop"]').click();
      assert.notEqual(await byId('chart').getAttribute('data-flight'), 'replay');
    });
    await check('同渠道换席', async () => {
      await openBoard('scene=seats&request=seats');
      assert.match(await page.locator('.steps').innerText(), /429/);
      const attempts = await page.locator('.steps .step strong').allInnerTexts();
      assert.equal(attempts.length, 2);
      assert.notEqual(attempts[0], attempts[1], '两次使用不同席位');
      assert.equal(
        attempts[0].split(' · ')[0],
        attempts[1].split(' · ')[0],
        '两次属于同一渠道',
      );
    });
    await check('轨迹缺失与计量缺失', async () => {
      await openBoard('scene=shared&request=partial');
      assert.match(await page.locator('.steps').innerText(), /尝试过程未留存/);
      assert.equal(await page.locator('[data-replay="start"]').count(), 0);
      await byId('close-detail').click();
      await byId('gateway').click();
      assert.match(await byId('focus-breakdown').innerText(), /计量缺失/);
    });
    await check('断连保留快照', async () => {
      await openBoard('scene=offline');
      assert.match(await byId('trace-note').innerText(), /17:42:10/);
      assert.equal(await byId('chart').getAttribute('data-flight'), 'offline');
    });
    await check('有效空窗', async () => {
      await openBoard('scene=empty');
      assert.deepEqual(await metricValues(), ['0', '—', '—', '—']);
      assert(await byId('chart-empty').isVisible());
      assert(await fitsScreen());
    });
    for (const viewport of [desktop, portrait, { width: 390, height: 844 }]) {
      const size = `${viewport.width}×${viewport.height}`;
      await check(`总图与请求详情一屏 ${size}`, async () => {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await openBoard('design=lens&scene=normal');
        assert(await fitsScreen());
        const shared = [['.metric-trigger', 4, true], ['#plot', 1], ['#gateway', 1, true]];
        await checkVisibleRegions(page, shared.concat([
          ['#clients .node-card', 3, true], ['#providers .node-card', 3, true],
          ['#requests [data-record="fallback"]', 1, true],
        ]));
        const plot = await byId('plot').boundingBox();
        const clients = await byId('clients').boundingBox();
        const providers = await byId('providers').boundingBox();
        assert(clients.x + clients.width < providers.x, '节点应分列拓扑两侧');
        await page.locator('#requests [data-record="fallback"]').click();
        await page.locator('#chart[data-inspect="record"]').waitFor();
        // The inspector animates from the bottom or side. Wait for its actual
        // close control to accept a hit before measuring the settled layout.
        await page.waitForFunction(() => {
          const close = document.querySelector('#close-detail');
          const r = close.getBoundingClientRect();
          return r.width > 0 && close.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        });
        await checkVisibleRegions(page, shared.concat([
          ['#inspector', 1], ['#detail-title', 1], ['#close-detail', 1, true],
          ['[data-replay="start"]', 1, true], ['[data-attempt]', 2, true],
        ]));
        assert(await fitsScreen());
        await page.locator('[data-attempt="0"]').click();
        if (viewport.height > viewport.width) {
          const routeTab = page.locator('[data-detail-view="route"]');
          await checkVisibleRegions(page, [['[data-detail-view="route"]', 1, true]]);
          await routeTab.click();
        }
        await page.locator('[data-replay="start"]').click();
        await checkVisibleRegions(page, [['[data-replay="stop"]', 1, true]]);
        await page.locator('[data-replay="stop"]').click();
        await byId('close-detail').click();
        await page.locator('#chart[data-inspect="overview"]').waitFor();
        assert(await fitsScreen());
        assert.deepEqual(await page.evaluate(() => [scrollX, scrollY]), [0, 0], '页面不应随详情操作滚动');
        viewportChecks.push({ viewport: size, plotHeight: Math.round(plot.height), overview: true, record: true });
      });
    }
    await check('首次加载遵循系统动效偏好', async () => {
      for (const reduced of [true, false]) {
        await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
        await openBoard('design=lens&scene=normal');
        assert(motionMatches(await readMotion(page), reduced), '首屏媒体偏好、控件和动画状态一致');
      }
    });
    await check('双岸竖屏、相关请求和主题', async () => {
      await page.setViewportSize(portrait);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openBoard('scene=normal');
      await page.waitForFunction(() => document.querySelector('#motion').disabled);
      assert.equal(await byId('chart').getAttribute('data-motion'), 'off');
      const clients = await byId('clients').boundingBox();
      const providers = await byId('providers').boundingBox();
      assert(
        clients && providers && clients.x + clients.width < providers.x,
        '竖屏左右节点分列',
      );
      await page.locator('#clients [data-node="codex"]').click();
      await byId('node-records').click();
      await page.locator('[data-record="fallback"]').click();
      assert(await fitsScreen());
      await page.keyboard.press('Escape');
      assert(await byId('back-distribution').isVisible());
      await byId('back-distribution').click();
      await byId('close-detail').click();
      await byId('theme').click();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
      assert(await fitsScreen());
    });
    await check('评审分层与并发三路独立调速', async () => {
      await page.setViewportSize(desktop);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto(new URL('index.html?design=lens&scene=concurrent', baseUrl).href);
      await byId('speed-route').waitFor();
      const boardFrame = page
        .frames()
        .find((frame) => new URL(frame.url()).pathname.endsWith('/board.html'));
      assert(boardFrame, '产品看板应在独立画布中');
      assert.equal(
        await boardFrame.locator('#review-tools,#speed-route,#phase-step').count(),
        0,
      );
      const route = byId('speed-route');
      assert.equal(await route.locator('option').count(), 2);
      await route.selectOption('stream-1');
      await page.locator('[data-rate="104"]').click();
      // Read the fixture's painted routes to validate direction and speed for each simultaneous request.
      await boardFrame.waitForFunction(() =>
        paintedFlows.some((flow) => flow.id === 'stream' && flow.rate === 104),
      );
      const flows = await boardFrame.evaluate(() =>
        paintedFlows.map(({ id, returning, rate }) => ({ id, returning, rate })),
      );
      assert.equal(flows.length, 3);
      assert.equal(flows.filter((flow) => flow.returning).length, 2);
      assert(
        flows.some((flow) => flow.id === 'reply' && flow.rate !== 104),
        '另一路回传保持自己的速率',
      );
      const canvas = await byId('board').boundingBox();
      const panel = await byId('review-tools').boundingBox();
      assert(canvas && panel && canvas.x + canvas.width <= panel.x + 1, '右栏不覆盖产品画布');
    });
    const liveMotion = await probeLiveMotion(page, openBoard);
    assert.deepEqual(errors, [], '浏览器页面脚本错误');
    console.log(
      JSON.stringify({ engine, version: browser.version(), passed: passed.length, cases: passed,
        viewportChecks, liveMotion, errors }, null, 2),
    );
    // A media query that emits a change but leaves the UI stale is a product
    // failure. A missing media event is reported as an emulation limitation.
    assert(liveMotion.every((step) => step.status !== 'ui-stale'),
      '系统媒体已触发 change，但动效或控件未切换，详见 liveMotion');
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
