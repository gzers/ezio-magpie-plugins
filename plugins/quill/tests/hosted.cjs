const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const restrictedLayout = require('./restricted-layout.cjs');
const ctx = JSON.parse(process.env.KCS_FIXTURE);
const engine = require(process.env.PLAYWRIGHT_MODULE)[ctx.engine];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const path = process.env.KCS_SCREENSHOTS;
async function send(model, thread, input) {
  const res = await fetch(ctx.gateway + '/backend-api/codex/responses', {
    method: 'POST',
    headers: {
      'session-id': thread,
      'thread-id': thread,
      'content-type': 'application/json',
      originator: 'codex_cli_rs',
      'user-agent': 'codex_cli_rs/0.177.4',
    },
    body: JSON.stringify({ model: model + '/gpt-6.3-astra', stream: true, input }),
  });
  const raw = await res.text();
  if (!res.ok) return { status: res.status };
  const list = raw
    .split('\n')
    .filter((s) => s.startsWith('data: {'))
    .map((s) => JSON.parse(s.slice(5)));
  return { status: res.status, item: list.find((e) => e.type === 'response.output_item.done')?.item };
}
async function socketTurn(thread, provider, input) {
  const socket = new WebSocket(ctx.gateway.replace('http:', 'ws:') + '/backend-api/codex/responses', {
    headers: {
      'session-id': thread,
      'thread-id': thread,
      originator: 'codex_cli_rs',
      'user-agent': 'codex_cli_rs/0.177.4',
      'OpenAI-Beta': 'responses_websockets=2026-02-06',
    },
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close();
      reject(Error('WS timeout'));
    }, 6000);
    let item;
    socket.onopen = () =>
      socket.send(JSON.stringify({ type: 'response.create', model: provider + '/gpt-6.3-astra', input }));
    socket.onmessage = (e) => {
      const event = JSON.parse(e.data);
      if (event.type === 'response.output_item.done') item = event.item;
      if (['response.completed', 'error', 'response.failed'].includes(event.type)) {
        clearTimeout(timer);
        socket.close();
        resolve({ item, status: event.type === 'response.completed' ? 200 : event.status });
      }
    };
    socket.onerror = () => reject(Error('WS error'));
  });
}
async function main() {
  const browser = await engine.launch();
  const page = await browser.newPage({ viewport: { width: 1360, height: 940 } });
  const errors = [];
  const shot = async (name) => {
    if (path) await page.screenshot({ path: `${path}/${ctx.kind}-${ctx.engine}-${name}.png` });
  };
  try {
    page.setDefaultTimeout(9000);
    page.on('response', async (r) => {
      if (r.status() === 400 && r.url().endsWith('/api/models')) console.log('model error', (await r.json()).error);
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') console.log('page:', m.text().split('?')[0].slice(0, 110));
    });
    await page.goto(ctx.url);
    const nav = page.locator('button[data-plugin-page]').filter({ hasText: 'Quill' });
    await nav.click();
    const f = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
    const q = (id) => f.locator('#' + id);
    const verify = async (text, id = 'check-feedback') => {
      for (let i = 0; i < 50; i++) {
        if ((await q(id).innerText()).includes(text)) return;
        await wait(120);
      }
      throw Error('Expected ' + text + ' in ' + id + '; got ' + (await q(id).innerText()));
    };
    const delay = Number(process.env.KCS_DELAY_PORT || 0);
    if (ctx.release) {
      const status = f.locator('.service-recovery [role=status]');
      await status.filter({ hasText: '释放后将自动连接' }).waitFor({ timeout: 13500 });
      assert((await status.innerText()).includes(String(ctx.port)));
      await shot('handoff');
      const retry = f.getByRole('button', { name: '重新检查' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await status.filter({ hasText: '释放后将自动连接' }).waitFor();
      assert.equal(
        await f.locator('#startupMark img').evaluate((img) => getComputedStyle(img).animationName),
        'none',
      );
      await retry.focus();
      await retry.press('Enter');
      await wait(120);
      await status.filter({ hasText: '已重新检查' }).waitFor();
      const pre = await send('test-a', randomUUID(), [
        { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'KCS-1234567890abcdef' }] },
        { type: 'compaction_trigger' },
      ]);
      assert.equal(pre.status, 200);
      let observed;
      for (let i = 0; i < 30; i++) {
        observed = await (await fetch(new URL('/observed', ctx.release))).json();
        if (observed.count === 1) break;
        await wait(120);
      }
      assert.deepEqual(observed, { count: 1, migrated: false });
      console.log('waiting hook receipt', observed);
      const holdAt = Date.now();
      console.log('waiting', holdAt);
      await wait(delay * 1000);
      console.log('release request', Date.now());
      assert((await fetch(ctx.release)).ok);
    }
    await q('model-matches').waitFor();
    console.log('page usable', Date.now());
    await wait(350);
    await shot('home');
    await q('config-scope').click();
    assert.equal(await f.locator('.scope-list section').count(), 5);
    await shot('scope');
    await q('scope-close').click();
    const menu = readFileSync(ctx.package + '/page/icons/quill-menu.svg', 'utf8');
    assert(menu.includes('currentColor') && !menu.includes('#'));
    assert(await nav.locator('.nav-pic :is(img,.mask)').isVisible());
    const channels = f.locator('#vendor-list .vendor-choice');
    assert.equal(await channels.count(), 4);
    // Exercise the real sandboxed frame as well as the standalone responsive layout.
    await q('channel-rail-toggle').click();
    await q('vendor-compact').click();
    await q('channel-drawer').waitFor();
    assert(await q('close-channels').evaluate((el) => document.activeElement === el));
    await q('close-channels').press('Escape');
    await q('channel-drawer').waitFor({ state: 'hidden' });
    assert(await q('vendor-compact').evaluate((el) => document.activeElement === el));
    await q('channel-rail-toggle').click();
    await q('vendor-list').waitFor();
    await verify('3 / 3', 'model-matches');
    const speed = f.locator('#group-test-a .model-tier').first();
    const pickSpeed = async (value) => {
      await speed.locator('.vane-select-trigger').click();
      if (value === 'kcs:Ultrafast') await shot('tiers');
      await speed.locator('[role=option][data-value="' + value + '"]').click();
      await verify('已保存', 'save-status');
      await wait(120);
    };
    const probeSpeed = async (method, vendor, expected) => {
      const req = [
        { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'KCS-3333333333333333' }] },
      ];
      const result =
        method === 'HTTP' ? await send(vendor, randomUUID(), req) : await socketTurn(randomUUID(), vendor, req);
      assert.equal(result.status, 200);
      assert.equal((await (await fetch(ctx.tiers)).json()).at(-1), expected);
    };
    const eye = f.locator('#group-test-a .visibility-eye').first();
    const listed = async () => {
      const r = await fetch(ctx.gateway + '/backend-api/codex/models?client_version=0.177.4', {
        headers: { originator: 'codex_cli_rs', 'user-agent': 'codex_cli_rs/0.177.4' },
      });
      assert.equal(r.status, 200);
      const data = await r.json();
      return data.models.some((m) => m.slug === 'test-a/gpt-6.3-astra');
    };
    async function checkList(want) {
      for (let i = 0; i < 50; i++) {
        if ((await listed()) === want) return;
        await wait(100);
      }
      throw Error('catalog mismatch ' + want);
    }
    const eyeState = async (s) => {
      await f.locator('#group-test-a .visibility-eye[data-status=' + s + ']').waitFor();
      await wait(100);
    };
    await checkList(true);
    await eye.click();
    await eyeState('hidden');
    await checkList(false);
    await probeSpeed('HTTP', 'test-a', null);
    await shot('hidden');
    await f.locator('#client-picker .vane-select-trigger').click();
    await f.locator('#client-picker [data-value="Claude Code"]').click();
    await eyeState('shown');
    await f.locator('#client-picker .vane-select-trigger').click();
    await f.locator('#client-picker [data-value="Codex"]').click();
    await eyeState('hidden');
    const rail = f.locator('.visibility-rail[data-id="test-a"]');
    await rail.click();
    await eyeState('channel');
    await rail.click();
    await eyeState('hidden');
    await eye.click();
    await eyeState('shown');
    await checkList(true);
    await f.locator('#group-test-a .pick-model').first().check();
    await q('batch-hide').click();
    await eyeState('hidden');
    await q('model-undo').click();
    await eyeState('shown');
    await q('clear-selected').click();
    await checkList(true);
    await f.locator('#group-test-a .inline-more').first().click();
    await f.locator('#group-test-a .model-power').first().click();
    await eyeState('disabled');
    await verify('已保存', 'save-status');
    await eye.click();
    await eyeState('shown');
    await verify('已保存', 'save-status');
    await checkList(true);
    console.log(
      'Quill: Codex catalog, hidden direct inference, client isolation, channel, batch undo, global disable/enable PASS',
    );
    await pickSpeed('kcs:Ultrafast');
    await probeSpeed('HTTP', 'test-a', 'ultrafast');
    await probeSpeed('WS', 'test-a', 'ultrafast');
    await probeSpeed('HTTP', 'test-b', null);
    await f.locator('#group-test-a .tiers').first().click();
    await verify('ultrafast', 'tier-events');
    await shot('speed-diagnostics');
    await q('model-discard').click();
    await pickSpeed('kcs:Fast');
    await probeSpeed('HTTP', 'test-a', 'priority');
    await q('model-undo').click();
    await verify('已保存', 'save-status');
    await wait(120);
    await probeSpeed('WS', 'test-a', 'ultrafast');
    await pickSpeed('标准');
    await probeSpeed('HTTP', 'test-a', null);
    console.log('KCS tier UI, undo and HTTP/WS PASS');
    const limits = () =>
      JSON.parse(readFileSync(ctx.folder + '/providers.json', 'utf8')).providers.map(
        (p) => p.contexts?.['gpt-6.3-astra'] ?? null,
      );
    const limit = f.locator('#group-test-a [data-key=context]').first();
    async function checkLimits(expected) {
      for (let i = 0; i < 100; i++) {
        if (
          JSON.stringify(limits()) === JSON.stringify(expected) &&
          (await q('save-status').textContent()) === '已保存'
        )
          return;
        await wait(100);
      }
      assert.deepEqual(limits(), expected);
      assert.equal(await q('save-status').textContent(), '已保存');
    }
    await limit.fill('512K');
    await limit.press('Enter');
    await checkLimits([524288, null, null]);
    await q('workspace-templates').click();
    await q('tpl-name').waitFor();
    await shot('templates');
    const help = f.locator('#tpl-rules [data-help-version]');
    const helpColor = await help.evaluate((b) => getComputedStyle(b).color);
    await help.click();
    const pop = f.locator('.help-tip-pop:popover-open');
    await pop.waitFor();
    assert.equal(await help.evaluate((b) => getComputedStyle(b).color), helpColor);
    assert.match(await pop.innerText(), /6\.x/);
    assert.match(await pop.innerText(), /不限版本/);
    assert.equal(await q('rule-version').inputValue(), '6.x');
    await shot('help');
    await help.press('Escape');
    await pop.waitFor({ state: 'hidden' });
    await q('tpl-name').hover();
    await help.hover();
    await pop.waitFor();
    await q('tpl-name').click();
    await pop.waitFor({ state: 'hidden' });
    console.log('field help hover, pin, unchanged color and Escape PASS');
    await q('tpl-add').click();
    await f.locator('#cond-rule [data-rule=version]').fill('6.3');
    const cond = f.locator('#cond-patch [data-prop=requestTier]');
    await f.locator('#cond-patch summary').filter({ hasText: '速度档位' }).click();
    for (const k of ['fast', 'ultra']) {
      const property = f.locator('#cond-patch [data-prop=' + k + ']');
      await property.locator('.include-field').check();
      assert.equal(await property.locator('select').inputValue(), 'true');
    }
    await cond.locator('.include-field').check();
    await cond.locator('.vane-select-trigger').click();
    await cond.locator('[data-value=Ultrafast]').click();
    await shot('condition-tier');
    await q('cond-save').click();
    await q('tpl-save').click();
    await verify('已保存', 'save-status');
    await probeSpeed('WS', 'test-b', 'ultrafast');
    await q('model-undo').click();
    await verify('已保存', 'save-status');
    await probeSpeed('HTTP', 'test-b', null);
    console.log('template version tier and undo PASS');
    await f.locator('#template-detail [data-limit="262144"]').first().click();
    await q('tpl-save').click();
    await checkLimits([524288, 262144, 262144]);
    console.log('host model roundtrip and manual override PASS');
    await q('workspace-models').click();
    await channels.nth(1).click();
    await q('channel-overview').click();
    await q('refresh-providers').click();
    await wait(300);
    await q('run-check').click();
    await verify('准确读回');
    await restrictedLayout(f, ctx.release ? 1 : 0);
    if (ctx.release) assert.equal(await q('restricted-list').locator('details').count(), 1);
    else assert(await q('restricted-empty').isVisible());
    await q('channel-overview').click();
    const thread = randomUUID();
    const input = (text) => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
    const started = await send('test-a', thread, [input('KCS-0123456789abcdef'), { type: 'compaction_trigger' }]);
    assert.equal(started.item.type, 'compaction');
    const follow = [started.item, input('Recall')];
    const checkEvent = async (msg) => {
      await wait(650);
      await q('refresh-providers').click();
      await wait(300);
      await verify(msg, 'event-bar');
    };
    await checkEvent('原生压缩项');
    assert.equal((await send('test-b', thread, follow)).status, 400);
    await checkEvent('拒绝');
    await q('event-link').click();
    await shot('conflict');
    assert.equal((await send('test-a', thread, follow)).status, 200);
    await checkEvent('已恢复');
    await q('event-link').click();
    await q('restricted-list').locator('button').first().click();
    await verify('接续冲突', 'request-rows');
    await q('back-to-providers').click();
    const sibling = randomUUID();
    const ws = await socketTurn(sibling, 'test-a', [input('KCS-1111111111111111'), { type: 'compaction_trigger' }]);
    assert.equal(ws.item?.type, 'compaction');
    await checkEvent('原生压缩项');
    const messages = [ws.item, input('Recall')];
    assert.equal((await socketTurn(sibling, 'test-b', messages)).status, 400);
    await checkEvent('拒绝');
    assert.equal((await socketTurn(sibling, 'test-a', messages)).status, 200);
    await checkEvent('已恢复');
    assert.equal(await q('restricted-list').locator('details').count(), ctx.release ? 3 : 2);
    await restrictedLayout(f, ctx.release ? 3 : 2);
    await channels.nth(2).click();
    await q('channel-overview').click();
    await q('run-check').click();
    await verify('准确读回');
    assert.equal(await q('observed-mode').innerText(), 'Magpie 摘要');
    await f.locator('#check-mode + .vane-select button.vane-select-trigger').click();
    await f.locator('[role=option][data-value=single]').click();
    await q('run-check').click();
    await verify('单次原生接口', 'check-results');
    await verify('原生压缩项', 'observed-mode');
    await verify('准确读回');
    await channels.nth(3).click();
    await q('channel-native').click();
    await q('enabled').click();
    await q('apply').click();
    await verify('已保存在 Quill', 'native-status');
    await verify('尚未转发', 'native-reasons');
    await q('channel-alerts').click();
    await q('alert-enabled').click();
    await wait(400);
    await q('copy-alerts').click();
    await f.locator('#copy-picker .vane-node-picker-trigger').click();
    await f.locator('#copy-picker [data-node-choice=test-b]').click();
    await f.locator('#copy-picker [data-picker-close]').click();
    await q('copy-confirm').click();
    await q('copy-dialog').waitFor({ state: 'hidden' });
    await channels.nth(2).click();
    await q('channel-alerts').click();
    assert(!(await q('alert-enabled').isChecked()));
    await q('open-settings').click();
    await shot('settings');
    await q('tab-gateway').click();
    assert(!(await q('gateway-enabled').isChecked()));
    await q('tab-about').click();
    await verify(JSON.parse(readFileSync(ctx.package + '/package.json', 'utf8')).version, 'about-version');
    await q('back-to-providers').click();
    await page.reload();
    await nav.click();
    await q('model-matches').waitFor();
    await channels.nth(3).click();
    await q('channel-native').click();
    assert(await q('enabled').isChecked());
    await q('channel-alerts').click();
    assert(!(await q('alert-enabled').isChecked()));
    await q('channel-overview').click();
    await q('theme').click();
    await f.locator('[data-theme-choice=dark]').click();
    await wait(350);
    assert.equal(await f.locator('html').getAttribute('data-theme'), 'dark');
    await shot('dark');
    await q('theme').click();
    await f.locator('[data-theme-choice=system]').click();
    await wait(300);
    const standalone = await browser.newPage({ viewport: { width: 320, height: 770 } });
    await standalone.goto(`http://127.0.0.1:${ctx.port}/`);
    await standalone.locator('#model-matches').waitFor();
    assert(await standalone.evaluate(() => document.documentElement.scrollWidth <= 320));
    if (path) await standalone.screenshot({ path: `${path}/${ctx.kind}-${ctx.engine}-narrow.png` });
    // The embedded desktop page used to stack each model into a 108px card at 889px.
    for (const width of [464, 540, 639, 640, 641, 719, 720, 747, 748, 767, 768, 799, 800, 866, 870, 871, 889, 980, 981, 1100]) {
      await standalone.setViewportSize({ width, height: 740 });
      const narrow = width < 640;
      await standalone.locator(narrow ? '#vendor-compact' : '#vendor-list').waitFor();
      const geometry = await standalone.locator('#model-table').evaluate((table) => {
        const row = table.querySelector('.model-group .model-line');
        const cells = row.querySelectorAll('input.inline-text, .id-trigger, .vane-select-trigger, .visibility-eye, .inline-more');
        const boxes = Array.from(cells, (cell) => cell.getBoundingClientRect());
        const headings = Array.from(table.querySelector('.column-labels').children, (cell) => cell.getBoundingClientRect());
        return {
          width: innerWidth,
          rail: !!document.querySelector('#vendor-list').offsetWidth,
          height: row.offsetHeight,
          columns: headings.filter((box) => box.width).length,
          aligned: boxes.every((box, i) => Math.abs(box.top - boxes[0].top) < 2 && (!i || box.left >= boxes[i - 1].right)),
          fits: table.scrollWidth <= table.clientWidth && document.documentElement.scrollWidth <= innerWidth,
        };
      });
      assert.deepEqual(geometry, { width, rail: !narrow, height: 47, columns: 9, aligned: true, fits: true });
    }
    // Classic scrollbars in a long WebKit iframe must not collapse a 640px host.
    const spacer = await standalone.evaluateHandle(() => {
      const spacer = document.createElement('div');
      spacer.style.height = '150vh';
      document.querySelector('#model-rows').append(spacer);
      return spacer;
    });
    for (const width of [640, 639, 640]) {
      await standalone.setViewportSize({ width, height: 740 });
      await standalone.locator(width < 640 ? '#vendor-compact' : '#vendor-list').waitFor();
      assert.equal(await standalone.locator('#vendor-list').isVisible(), width >= 640);
      assert.equal(await standalone.locator('.model-group .model-line').first().evaluate(el => el.offsetHeight), 47);
    }
    const pane = standalone.locator('#channel-workspace');
    const positions = () => pane.evaluate(el => {
      const box = s => document.querySelector(s).getBoundingClientRect();
      const center = s => box(s).left + box(s).width / 2;
      return [window.scrollY, el.scrollTop, box('#model-labels').top, box('#model-sidebar').top,
        center('.channel-band .order-grip') - center('.model-group .model-line .order-grip')];
    });
    const before = await positions();
    assert(Math.abs(before[4]) < 1, 'channel and model grips share a column');
    await pane.evaluate(el => { el.scrollTop = 320; });
    await standalone.locator('#model-table[data-pinned]').waitFor();
    const after = await positions();
    assert.equal(after[0], 0);
    assert.equal(after[1], 320);
    assert(Math.abs(after[2] - before[2]) < 1 && after[3] === before[3], 'fixed labels and rail');
    await pane.evaluate(el => { el.scrollTop = 0; });
    await spacer.evaluate(el => el.remove());
    await spacer.dispose();
    const railButton = standalone.locator('#channel-rail-toggle');
    const trigger = standalone.locator('#vendor-compact');
    const drawer = standalone.locator('#channel-drawer');
    const toggleRail = async () => {
      const saved = standalone.waitForResponse(r => r.url().endsWith('/api/update') && r.request().method() === 'POST');
      await railButton.click();
      assert.equal((await saved).status(), 200);
    };
    await standalone.setViewportSize({ width: 640, height: 740 });
    await standalone.locator('.model-group .id-trigger').first().click();
    await standalone.locator('.id-bubble:popover-open').waitFor();
    await standalone.keyboard.press('Escape');
    await standalone.locator('.model-group .inline-more').first().click();
    await standalone.locator('.model-actions-menu:popover-open .menu-diagnosis').click();
    await standalone.locator('#tier-events').waitFor();
    await standalone.locator('#model-discard').click();
    await toggleRail();
    await standalone.reload();
    await trigger.waitFor();
    assert.equal(await railButton.getAttribute('aria-expanded'), 'false');
    await trigger.click();
    await drawer.locator('#vendor-search').fill('test-a');
    await drawer.locator('.vendor-choice').nth(1).click();
    await drawer.waitFor({ state: 'hidden' });
    assert.match(await trigger.innerText(), /test-a/i);
    await toggleRail();
    await standalone.setViewportSize({ width: 320, height: 740 });
    await trigger.click();
    await drawer.locator('#vendor-search').fill('');
    await drawer.locator('#sort-channels').click();
    await standalone.locator('#model-editor[open]').waitFor();
    await standalone.keyboard.press('Escape');
    await standalone.locator('#model-editor').waitFor({ state: 'hidden' });
    assert(await drawer.isVisible());
    await standalone.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    assert(await trigger.evaluate(el => document.activeElement === el));
    await standalone.setViewportSize({ width: 640, height: 740 });
    await standalone.locator('#vendor-list').waitFor();
    await standalone.reload();
    await standalone.locator('#vendor-list').waitFor();
    assert.equal(await railButton.getAttribute('aria-expanded'), 'true');
    console.log('PASS Quill rail, drawer, local preference, compact ID and diagnosis');
    await standalone.setViewportSize({ width: 1100, height: 760 });
    await standalone.locator('#vendor-list .vendor-choice').nth(1).click();
    for (const [width, theme] of [
      [1100, 'light'],
      [600, 'dark'],
      [320, 'light'],
    ]) {
      await standalone.emulateMedia({ colorScheme: theme });
      await standalone.setViewportSize({ width, height: 760 });
      await restrictedLayout(standalone, ctx.release ? 3 : 2, async (name, element) => {
        await element.scrollIntoViewIfNeeded();
        if (path) await standalone.screenshot({ path: `${path}/row-${width}-${name}.png` });
      });
      assert(await standalone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await standalone.locator('#channel-restricted').click();
    }
    await standalone.close();
    const expected = readFileSync(ctx.package + '/page/icons/quill-color.svg', 'utf8').trim();
    const image = async (img) =>
      img.evaluate(async (el) => {
        await el.decode();
        return fetch(el.currentSrc).then((r) => r.text());
      });
    await page.locator('[data-view=plugins]').first().click();
    await page
      .locator('#nav')
      .getByText(/^(Installed|已安装)$/)
      .first()
      .click();
    const color = page.locator('#view-plugins .pm-list .pm-logo img').first();
    for (const mode of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme: mode });
      await wait(300);
      assert.equal((await image(color)).trim(), expected);
      assert(await nav.locator('.nav-pic :is(img,.mask)').isVisible());
      await shot('list-' + mode);
    }
    await color.click();
    assert.equal((await image(page.locator('.pm-detail .pm-logo img').first())).trim(), expected);
    assert.deepEqual(errors, []);
  } catch (err) {
    await shot('failure');
    console.log('Errors', errors);
    throw err;
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(
    String(e).split('?k=')[0].slice(0, 340),
    e.stack
      ?.split('\n')
      .filter((l) => l.includes('hosted.cjs'))
      .slice(0, 2),
  );
  process.exitCode = 1;
});
