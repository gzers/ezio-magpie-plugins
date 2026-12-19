const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
const expectText = (page, selector, text) => page.waitForFunction(([sel, expected]) => document.querySelector(sel)?.textContent.trim() === expected, [selector, text]);
const pickWindow = async (page, w) => {
  const picker = page.locator('#period-picker');
  if (!await picker.isVisible()) await page.locator('#period-toggle').click();
  await picker.locator(`[data-window="${w}"]`).click();
};

async function embeddedVisibility(browser, fixture) {
  fixture.fake.load(['brook', 'lake', 'river']);
  const page = await browser.newPage();
  try {
    const host = fixture.url + 'host';
    await page.route(host, route => route.fulfill({ contentType: 'text/html',
      body: `<iframe sandbox="allow-scripts" src="${fixture.url}"></iframe>` }));
    await page.goto(host);
    const frame = page.frameLocator('iframe');
    await frame.getByRole('button', { name: /实时并发.*3 条在途/ }).waitFor();
    const expectStreams = async count => {
      for (let attempt = 0; attempt < 60 && fixture.fake.streamCount() !== count; attempt++) await page.waitForTimeout(50);
      assert.equal(fixture.fake.streamCount(), count);
    };
    const notify = visible => page.evaluate(value => {
      document.querySelector('iframe').contentWindow.postMessage({ magpie: 1, event: 'visibility', data: { visible: value } }, '*');
    }, visible);
    await expectStreams(1);
    await notify(false);
    await expectStreams(0);
    assert.equal(await frame.locator('#chart').getAttribute('data-motion'), 'off');
    fixture.fake.load(['river']);
    await notify(true);
    await frame.getByRole('button', { name: /实时并发.*1 条在途 · 1 发出/ }).waitFor();
    await expectStreams(1);
  } finally { await page.close(); }
}

async function idleLifecycle(browser, fixture) {
  fixture.fake.load([]);
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  try {
    await page.goto(fixture.url);
    const chart = page.locator('#chart');
    await page.waitForFunction(() => document.getElementById('chart').dataset.mood === 'idle');
    const orbitPhase = () => orbitClock.angle;
    const before = await page.evaluate(orbitPhase);
    await page.waitForFunction(phase => orbitClock.angle !== phase, before);
    assert.equal(await chart.getAttribute('data-motion'), 'on');
    assert.equal(await page.locator('.current-marker').count(), 0);
    fixture.fake.load(['lifecycle-fixture']);
    fixture.fake.event(0, 'responding');
    const fresh = page.locator('#providers .node-card').filter({ hasText: 'lifecycle-fixture' });
    await fresh.waitFor();
    const leaving = await fresh.elementHandle();
    await page.waitForFunction(() => Number(document.querySelector('.current-marker')?.style.opacity) > 0);
    fixture.fake.event(0, 'dropped');
    await page.waitForFunction(() => document.getElementById('chart').dataset.mood === 'idle' && !document.querySelector('.current-marker'));
    await page.waitForFunction(() => [...document.querySelectorAll('#providers .node-card')].some(card => card.inert && card.textContent.includes('lifecycle-fixture')));
    const replacement = {id:'fresh', time:new Date().toISOString(), attempt:1, provider:'lifecycle-fixture', agent:'codex'};
    fixture.fake.publish([{ ...replacement, phase:'responding' }]);
    await page.waitForFunction(card => card.isConnected && !card.inert, leaving);
    assert.equal(await fresh.count(), 1);
    fixture.fake.publish([{ ...replacement, phase:'dropped' }]);
    await fresh.waitFor({ state: 'detached' });
    assert.equal(await chart.getAttribute('data-motion'), 'on');
  } finally { await page.close(); }
}

async function openingSequence(browser, fixture) {
  for (const [width, height] of [[1100, 760], [540, 960]]) {
    fixture.fake.load(['lake', 'lake', 'new-channel', null]);
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'no-preference' });
    try {
      await page.addInitScript(() => {
        const samples = [];
        window.openingSamples = samples;
        let openingObserved = false;
        function sample() {
          const bird = document.querySelector('.hub-visual .hub');
          const lens = document.querySelector('.hub-lens');
          const ring = document.querySelector('.hub-arrival-ring');
          openingObserved ||= Boolean(ring && !ring.hidden);
          if (bird && lens && ring && openingObserved) {
            const phase = bird.getAnimations()[0];
            const transform = getComputedStyle(bird).transform;
            const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform);
            const cards = [...document.querySelectorAll('#plot .node-card:not([inert])')];
            const ports = Object.fromEntries(cards.map(card => [card.dataset.node, {
              presence: Number(card.style.getPropertyValue('--port-presence') || 0),
              connected: Boolean(document.getElementById(`branch-${card.dataset.node}`)?.getAttribute('d')),
            }]));
            const lights = [...document.querySelectorAll('.current-marker')].filter(marker => Number(marker.style.opacity) > 0)
              .flatMap(marker => (paintedFlows.find(beam => beam.marker === marker)?.rows || []).map(row =>
                ({ id: row.id, segment: marker.dataset.segment, direction: marker.dataset.direction })));
            samples.push({ time: performance.now(), flight: phase?.currentTime, scale: Math.hypot(matrix.m11, matrix.m12),
              turn: matrix.m33, x: matrix.m41, y: matrix.m42, lens: Number(getComputedStyle(lens).opacity),
              ripple: Number(getComputedStyle(ring).opacity), ports, lights });
          }
          const last = samples.at(-1);
          if (last && ['5k','5l','5m','5n'].every(id => samples.some(s => s.lights.some(l => l.id === id))) && Object.values(last.ports).every(port => port.presence === 1)) {
            window.openingSampleComplete = true;
          } else requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
      await page.goto(fixture.url);
      await page.waitForFunction(() => logicalFlows.length === 4 && document.querySelectorAll('.current-marker[data-direction=return]').length === 4);
      // Shared segments can carry different requests as their dispatches reach the hub.
      await page.waitForFunction(() => window.openingSampleComplete);
      await page.waitForFunction(() => [...document.querySelectorAll('#plot .node-card')]
        .every(card => Number(card.style.getPropertyValue('--port-presence')) === 1));
      const observed = await page.evaluate(() => ({ samples: openingSamples,
        nodes: Object.fromEntries([...document.querySelectorAll('#plot .node-card')].map(card => [card.dataset.node, nodes[card.dataset.node].stable])) }));
      const { samples } = observed;
      const flying = samples.filter(frame => frame.flight >= 0 && frame.flight < 1000);
      assert.ok(flying.some(frame => frame.scale < .33) && flying.some(frame => frame.scale > .8), 'the bird approaches from a distance');
      assert.ok(flying.some(frame => frame.x < 0) && flying.some(frame => frame.x > 0) && flying.some(frame => frame.y > 0), 'the bird spirals around the hub');
      assert.ok(flying.some(frame => frame.turn < -.2), 'the bird turns over along the arc');
      const bubble = samples.find(frame => frame.lens > .05 && frame.ripple > .05);
      assert.ok(bubble && bubble.flight === undefined, 'glass and ripple follow the bird');
      const reveal = Object.fromEntries(Object.keys(observed.nodes).map(id => [id, samples.find(frame => frame.ports[id]?.presence > .02)?.time]));
      const arrivals = Object.values(reveal);
      assert.ok(arrivals.every(time => time > bubble.time), `no port arrives ahead of the ripple: ${JSON.stringify({ bubble: bubble.time, reveal, nodes: observed.nodes })}`);
      assert.ok(Math.max(...arrivals) - Math.min(...arrivals) > 170, 'arrivals have independently staggered starts');
      const labels = Object.fromEntries(Object.entries(observed.nodes).map(([id, label]) => [label, id]));
      const paths = { '5k': [labels.codex, labels.lake], '5l': [labels.claude, labels.lake], '5m': [labels.opencode, labels['new-channel']], '5n': [labels.codex] };
      for (const { ports, lights } of samples) {
        if (ports[labels['new-channel']]?.connected) {
          assert.equal(ports[labels['new-channel']].presence, 1);
          // On a live route the sending side need not wait for its peer to enter.
        }
        for (const light of lights) {
          assert.ok(paths[light.id]?.includes(light.segment) && ports[light.segment]?.connected && ports[light.segment].presence === 1, `request ${light.id} leaves before its route is connected`);
        }
      }
      assert.ok(samples.some(frame => frame.lights.some(light => light.id === '5n' && light.direction === 'send')), 'a request can reach the hub before provider selection');
    } finally { await page.close(); }
  }
}

async function denseTopology(browser, fixture) {
  fixture.fake.load(['brook', 'lake', 'river', 'dense-one', 'dense-two', 'dense-three']);
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  try {
    await page.goto(fixture.url);
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const settings = page.getByRole('dialog', { name: '设置', exact: true });
    await settings.getByRole('tab', { name: '外观方案', exact: true }).click();
    await settings.locator('button[data-category=settings]').click();
    await settings.locator('input[name=nodePadding][type=range]').press('End');
    await settings.getByRole('tab', { name: '节点展示' }).click();
    await settings.getByRole('slider', { name: '每侧直显数量' }).press('End');
    await settings.getByRole('button', { name: '返回看板', exact: true }).click();
    await settings.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelectorAll('#providers .node-card').length === 6);
    assert.equal(await page.evaluate(() => preferences.nodePadding), 12);
    for (const [width, height] of [[1100, 760], [800, 520], [540, 960], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const result = await page.evaluate(() => {
        const plot = document.querySelector('#plot').getBoundingClientRect();
        const gateway = document.querySelector('#gateway .hub-visual').getBoundingClientRect();
        const cards = [...document.querySelectorAll('#providers .node-card')];
        const rings = cards.map(card => card.querySelector('.node-symbol').getBoundingClientRect());
        const edgeDistance = cards.map((card, index) => {
          const path = document.getElementById(`branch-${card.dataset.node}`);
          const point = path.getPointAtLength(path.getTotalLength());
          const tip = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM());
          return Math.hypot(tip.x - rings[index].left, tip.y - (rings[index].top + rings[index].height / 2));
        });
        return { noScroll: document.documentElement.scrollHeight <= innerHeight, edgeDistance,
          stacked: rings.some((ring, index) => index && ring.top <= rings[index - 1].bottom),
          inside: rings.every(ring => ring.left > gateway.right && ring.top >= plot.top && ring.bottom <= plot.bottom) };
      });
      assert.equal(result.noScroll, true, `one screen at ${width} × ${height}`);
      assert.equal(result.stacked, false, `ring spacing at ${width} × ${height}`);
      assert.equal(result.inside, true, `provider position at ${width} × ${height}`);
      assert.ok(result.edgeDistance.every(distance => distance < 2.3), `attached provider ports at ${width} × ${height}: ${result.edgeDistance}`);
      await page.locator('#providers .node-card').last().click();
      await page.locator('#chart[data-inspect=node]').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#chart[data-inspect=overview]').waitFor();
    }
  } finally { await page.close(); }
}

async function check(engine) {
  const fixture = await serve();
  const browser = await engine.launch();
  const browserErrors = [];
  try {
    assert.equal((await fetch(new URL('api/summary?window=today', fixture.url))).status, 403);
    const page = await browser.newPage({ viewport: { width: 540, height: 960 }, reducedMotion: 'no-preference', colorScheme: 'dark' });
    page.on('pageerror', e => browserErrors.push(e.message));
    await page.goto(fixture.url);
    await expectText(page, '#live-state', '3 条在途 · 1 发出 / 2 回传');
    await expectText(page, '[data-reading="3"] .metric-value', '1.10s');
    assert.deepEqual(await page.locator('.metric-value').allTextContents(), ['5', '118', '75.0%', '1.10s', '3']);
    await page.locator('#live-metric').press('Enter');
    await page.locator('#live-metric-detail').getByText('3 条在途 · 1 发出 / 2 回传').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#live-metric').evaluate(el => document.activeElement === el), true);
    await page.waitForFunction(() => logicalFlows.length === 3 && document.querySelectorAll('.current-marker').length === 6);
    assert.deepEqual((await page.locator('.current-marker').evaluateAll(nodes => nodes.map(n => n.dataset.direction))).sort(), ['return', 'return', 'return', 'return', 'send', 'send']);
    assert.equal(await page.locator('#plot .node-card').count(), 7);
    await page.locator('[data-record="2s"]').click();
    await page.locator('[data-replay="start"]').waitFor();
    await page.locator('.ir-attempt').getByText('429 限流').waitFor();
    await page.locator('.ir-attempt-note').getByText(/HTTP 200/).waitFor();
    assert.doesNotMatch(await page.locator('#trace-detail').textContent(), /secret[123]|raw upstream body|raw file path|private\/rule/);
    await page.locator('[data-pane="context"] summary').click();
    assert.match(await page.locator('[data-pane="context"]').textContent(), /134 \/ 256 Token · 52%.*总量已计数/s);
    await page.locator('[data-replay="start"]').click();
    await page.locator('.ir-actions [data-replay=next]').waitFor();
    await page.locator('[data-replay="next"]').click();
    await page.locator('[data-replay="stop"]').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#chart').getAttribute('data-inspect'), 'overview');
    await page.locator('.window-group > .segmented > [data-window="all"]').click();
    await expectText(page, '[data-reading="3"] .metric-value', '计算中');
    const range = page.locator('#period-picker #window-range');
    assert.equal(await range.isVisible(), false);
    await page.locator('#period-toggle').click();
    assert.equal(await range.isVisible(), true);
    await pickWindow(page, 'yesterday');
    await expectText(page, '[data-reading="0"] .metric-value', '0');
    // The delayed full-history result cannot displace yesterday's empty state.
    await page.waitForTimeout(800);
    await expectText(page, '[data-reading="0"] .metric-value', '0');
    await expectText(page, '#live-state', '历史时段');
    await pickWindow(page, '24');
    await expectText(page, '#live-state', '3 条在途 · 1 发出 / 2 回传');
    fixture.fake.event(0, 'responding');
    await expectText(page, '#live-state', '3 条在途 · 3 回传');
    fixture.fake.event(2, 'dropped');
    await expectText(page, '#live-state', '2 条在途 · 2 回传');
    fixture.fake.setOnline(false);
    await expectText(page, '#live-state', '实时断开 · 保留快照');
    fixture.fake.load(['river']);
    fixture.fake.setOnline(true);
    await expectText(page, '#live-state', '1 条在途 · 1 发出');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: '减少动态' }).waitFor();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.getByRole('button', { name: '暂停动效' }).waitFor();
    await page.locator('#motion').click();
    assert.equal(await page.locator('#chart').getAttribute('data-motion'), 'off');
    const scroll = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
    assert.ok(scroll[0] <= scroll[1], `portrait scrolls: ${scroll}`);
    for (const [width, height] of [[1366, 768], [390, 844], [540, 960]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => document.querySelector('.node-card')?.getBoundingClientRect().width > 0);
      const floor = () => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight);
      assert.ok(await floor(), `overview scrolls at ${width} × ${height}`);
      await page.locator('[data-record="2s"]').click();
      assert.ok(await floor(), `request detail scrolls at ${width} × ${height}`);
      await page.keyboard.press('Escape');
    }
    for (const [width, height] of [[320, 640], [390, 844], [670, 480], [800, 520], [900, 640], [901, 640], [1060, 720], [1240, 720]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const overlaps = await page.evaluate(() => {
        const bounds = selector => document.querySelector(selector).getBoundingClientRect();
        const { right, left } = bounds('.overview');
        const metrics = [...document.querySelectorAll('.metric-trigger')];
        const clipped = metrics.some(cell => [...cell.querySelectorAll('span')].some(text => text.getBoundingClientRect().right > cell.getBoundingClientRect().right + 1));
        return clipped || bounds('.controls').right > right + 1 || bounds('.window-group').left < left - 1 ||
          bounds('.window-group').right > bounds('.controls').left + 1;
      });
      assert.equal(overlaps, false, `overview toolbar overlaps at ${width} × ${height}`);
      const aligned = await page.locator('.metric-trigger').evaluateAll(cells => {
        const positions = cells.map(cell => {
          const label = cell.querySelector('.metric-name').getBoundingClientRect();
          const value = cell.querySelector('.metric-value').getBoundingClientRect();
          return { labelTop: label.top, valueTop: value.top, offset: Math.abs((label.left + label.right) - (value.left + value.right)) / 2 };
        });
        return positions.every(pos => pos.offset < .5 && Math.abs(pos.labelTop - positions[0].labelTop) < .5 &&
          Math.abs(pos.valueTop - positions[0].valueTop) < .5);
      });
      assert.ok(aligned, `metric labels and values are misaligned at ${width} × ${height}`);
      const toolbar = await page.evaluate(() => {
        const period = document.querySelector('.window-group .segmented').getBoundingClientRect();
        const controls = document.querySelector('.overview .controls').getBoundingClientRect();
        return { centerDelta: period.y + period.height / 2 - controls.y - controls.height / 2,
          heightDelta: period.height - controls.height };
      });
      assert.ok(Math.abs(toolbar.centerDelta) <= .5 && Math.abs(toolbar.heightDelta) <= .5,
        `overview toolbar is misaligned at ${width} × ${height}: ${JSON.stringify(toolbar)}`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `overview scrolls at ${width} × ${height}`);
    }
    const pickTheme = async mode => {
      await page.locator('#theme').click();
      await page.locator(`[data-theme-choice="${mode}"]`).click();
    };
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await pickTheme('dark');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await pickTheme('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
    await pickTheme('system');
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.close();
    for (let i = 0; i < 30 && fixture.fake.streamCount(); i++) await new Promise(r => setTimeout(r, 30));
    assert.equal(fixture.fake.streamCount(), 0);
    assert.deepEqual(browserErrors, []);
    await embeddedVisibility(browser, fixture);
    const retry = await browser.newPage();
    await retry.route(url => url.pathname.endsWith('/live.js'), route => route.fulfill({ status: 502 }), { times: 1 });
    try {
      await retry.goto(fixture.url);
      await expectText(retry, '#live-state', '1 条在途 · 1 发出');
      assert.equal(new URL(retry.url()).searchParams.get('_vane_retry'), '1');
    } finally { await retry.close(); }
    await idleLifecycle(browser, fixture);
    await openingSequence(browser, fixture);
    await denseTopology(browser, fixture);
    console.log(`${engine.name()} ${browser.version()} · overview, node lifecycle and staggered opening, geometry, history race, routing, context, replay, events, recovery, stream cleanup: passed`);
  } finally { await browser.close(); fixture.stop(); }
}
(async () => { for (const engine of [chromium, webkit]) await check(engine); })().catch(error => { console.error(error); process.exitCode = 1; });
