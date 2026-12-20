const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { origin, registry, start, target, service, gateway, manifest, engine, npm, hostStep } = JSON.parse(process.env.VANE_UPGRADE_FIXTURE);
const { setTimeout: delay } = require('node:timers/promises');
const dwellSeconds = Number(process.env.VANE_UPGRADE_DWELL_SECONDS || 0);

async function dwell(stage, seconds, check) {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    await check(stage);
    await delay(Math.max(0, Math.min(15000, until - Date.now())));
  }
}

async function main() {
  const browser = await { chromium, webkit }[engine].launch({ channel: process.env.VANE_UPGRADE_CHANNEL });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(14000);
    const openHost = async () => {
      await page.goto(origin);
      // A new temporary Magpie profile shows the host privacy note above the
      // plugin iframe. Suppress just that first-run overlay, as in hosted.cjs.
      await page.addStyleTag({ content: '.pnote{display:none!important}' });
    };
    await openHost();
    const tab = page.locator('button[data-plugin-page]').filter({ hasText: /Vane|概览/ });
    const desktop = hostStep && process.env.VANE_HOST_SURFACE === 'direct';
    const webRestart = hostStep && !desktop;
    let board;
    if (desktop) {
      // Exercise the local iframe used on desktop without driving the user's
      // window. The isolated real hosts still own the gateway and listener.
      const shell = await browser.newPage();
      shell.setDefaultTimeout(14000);
      await shell.setContent(`<iframe sandbox="allow-scripts" style="position:fixed;inset:0;width:100%;height:100%;border:0" src="${service}?presentation=embedded"></iframe>`);
      board = shell.frameLocator('iframe');
    } else {
      await tab.click();
      board = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
    }
    const settings = board.getByRole('button', { name: '设置', exact: true });
    await settings.waitFor();
    const version = board.locator('meta[name=vane-version]');
    assert.equal(await version.getAttribute('content'), start);
    const side = await browser.newPage({ viewport: { width: 800, height: 1237 } });
    const sideVersion = side.locator('meta[name=vane-version]');
    const metrics = side.locator('#metrics .metric-value');
    await side.goto(`${service}?window=24`);
    await side.locator('#live-metric-value').filter({ hasText: /^0$/ }).waitFor();
    assert.equal(await sideVersion.getAttribute('content'), start);
    const initial = await metrics.allTextContents();
    const evidence = { engine, browser: browser.version(), channel: npm ? 'npm' : 'zip', start, target, initial,
      visibility: await side.evaluate(() => document.visibilityState), navigations: [], transport: [] };
    const clients = { embedded: board, standalone: side };
    async function connected(surface, changed = false) {
      await surface.locator('body').evaluate((_, changed) => new Promise((resolve, reject) => {
        const started = performance.now();
        function poll() {
          if (typeof connection !== 'undefined' && connection === 'online' && archiveState === 'ready' &&
              lastCursor && !stream.signal.aborted && pageVisible() && (!changed || stream !== window.priorStream)) {
            delete window.priorStream;
            return resolve();
          }
          if (performance.now() - started > 12000) return reject(Error('Upgraded board did not receive its initial snapshot'));
          setTimeout(poll, 50);
        }
        poll();
      }), changed);
    }
    async function switchHost() {
      const begin = Date.now();
      if (hostStep !== 'after') {
        for (const surface of Object.values(clients)) {
          await connected(surface);
          await surface.locator('body').evaluate(() => { window.priorStream = stream; });
        }
      }
      const response = await page.request.post(`${registry}/fixture/switch-host`);
      assert(response.ok());
      const versions = await response.json();
      assert.notEqual(versions.before, versions.after);
      const change = evidence.host = { ...versions, hostStep, startedMs: Date.now() - begin,
        surface: desktop ? 'direct-frame' : 'web-reopened' };
      if (checkWebHint) {
        const note = dialog.locator('[data-web-reconnect]');
        await note.waitFor();
        assert.match(await note.textContent(), /先记下未保存的修改/);
        assert.match(await board.locator('#trace-note').textContent(), /重新打开 Vane/);
        change.noticeMs = Date.now() - begin;
        await save();
        await dialog.locator('.vane-settings-status').filter({ hasText: /保存失败，草稿已保留/ }).waitFor();
        assert(await note.isVisible());
        assert(await dialog.getByRole('button', { name: /^内嵌默认时间范围.*近 1 小时/ }).isVisible());
        change.draftRetainedOnOldPage = true;
        change.reopenAtMs = Date.now() - begin;
      }
      // Magpie Web owns the proxied entry of each server lifetime. The old
      // document cannot reissue it. Use a fresh, authenticated shell for Web.
      if (webRestart || hostStep === 'before') await openHost();
      if (webRestart) {
        await tab.click();
        // The Web entry navigates from the host's loader to Vane. Wait for
        // the actual board before evaluating state in its document.
        await settings.waitFor();
        assert.equal(await version.getAttribute('content'), hostStep === 'before' ? start : target);
      }
      if (hostStep !== 'after') {
        await Promise.all(Object.entries(clients).map(async ([key, surface]) => {
          await connected(surface, true);
          change[key + 'Ms'] = Date.now() - begin;
        }));
      }
      if (desktop) assert(await dialog.isVisible(), 'An open settings draft survived the isolated host handoff');
    }
    const capture = (event, kind, value) => {
      if (!evidence.begin || evidence.transport.length >= 60) return;
      if (!['document', 'fetch', 'script'].includes(event.resourceType())) return;
      evidence.transport.push({ ms: Date.now() - evidence.begin, type: event.resourceType(), [kind]: value });
    };
    side.on('requestfailed', request => capture(request, 'error', request.failure()?.errorText?.match(/ERR_[A-Z_]+/)?.[0] || 'interrupted'));
    side.on('response', response => {
      if (response.request().isNavigationRequest() || response.status() >= 400)
        capture(response.request(), 'status', response.status());
    });
    if (process.env.VANE_UPGRADE_FULLSCREEN === '1') {
      await side.locator('#fullscreen').click();
      await side.waitForFunction(() => Boolean(document.fullscreenElement));
      evidence.fullscreenBefore = true;
    }
    const record = () => {
      if (process.env.VANE_UPGRADE_EVIDENCE) writeFileSync(process.env.VANE_UPGRADE_EVIDENCE, JSON.stringify(evidence, null, 2) + '\n');
    };
    side.on('framenavigated', frame => {
      if (frame === side.mainFrame()) evidence.navigations.push({ ms: Date.now() - evidence.begin, automatic: true,
        serviceDocument: frame.url().startsWith(service) });
    });
    const config = (scope, patch) => board.locator('body').evaluate(async (_, { scope, patch }) => {
      const headers = { 'X-Vane-Key': document.querySelector('meta[name=vane-api]').content, 'Content-Type': 'application/json' };
      const path = `api/config?scope=${scope}`;
      const before = await fetch(path, { headers });
      if (!before.ok) throw Error(`Read configuration returned ${before.status}`);
      const current = await before.json();
      if (!patch) return current;
      const result = await fetch(path, { method: 'POST', headers, body: JSON.stringify({ generation: current.generation, ...patch }) });
      if (!result.ok) throw Error(`Save configuration returned ${result.status}`);
      return result.json();
    }, { scope, patch });
    const binding = { role: 'provider', id: 'fixture', source: 'library', value: 'generic:cube', color: '#123456' };
    const behavior = start === '0.5.1' ? { fullResult: false }
      : ['0.5.2', '0.5.3', '0.5.4'].includes(start) ? { switchMode: 'natural', busyActions: true } : {};
    const appearance = ['0.5.0', '0.5.1', '0.5.2', '0.5.3', '0.5.4'].includes(start) ? { active: 'old:1', versions: [{ id: 'old:1', profileId: 'old',
      name: 'Old', revision: 1, settings: {}, tokens: {}, bird: 'paper', poseBindings: { paper: { arrival: 'boat', output: 'glide', ...behavior } } }] } : undefined;
    const seeded = await config('embedded', { appearance, general: { embedded: { window: '7d' }, standalone: { window: 'all' } }, options: { overrides: [binding] } });
    assert.deepEqual(seeded.options.overrides, [binding]);
    await settings.click();
    const dialog = board.getByRole('dialog', { name: '设置', exact: true });
    await dialog.getByRole('button', { name: /^内嵌默认时间范围/ }).click();
    await dialog.getByRole('option', { name: '近 6 小时', exact: true }).click();
    assert.equal((await config('embedded')).options.window, '7d', 'Draft must still be unsaved');
    const save = () => dialog.getByRole('button', { name: '返回看板', exact: true }).click();
    const checkWebHint = webRestart && hostStep === 'only' && start === '0.5.4';
    if (!npm || webRestart) {
      // Save before a full Web shell restart. Direct frames retain a live draft.
      await save();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await config('embedded')).options.window, '6');
    }
    if (checkWebHint) {
      // Keep a second, unsaved change on the original page. The normal
      // re-entry below must load only the first, successfully saved draft.
      await settings.click();
      await dialog.getByRole('button', { name: /^内嵌默认时间范围/ }).click();
      await dialog.getByRole('option', { name: '近 1 小时', exact: true }).click();
      assert(await dialog.locator('[data-web-reconnect]').isHidden());
      // A transient interruption can also trigger the advice. A fresh
      // snapshot must clear it without closing the dialog or saving the draft.
      const snapshots = '**/api/snapshot';
      let missed = 0;
      const offline = route => { missed++; return route.abort(); };
      await page.route(snapshots, offline);
      await board.locator('body').evaluate(() => { void connect(); });
      await dialog.locator('[data-web-reconnect]').waitFor();
      assert.equal(missed, 3);
      await page.unroute(snapshots, offline);
      await connected(board);
      await dialog.locator('[data-web-reconnect]').waitFor({ state: 'hidden' });
      assert(await dialog.getByRole('button', { name: /^内嵌默认时间范围.*近 1 小时/ }).isVisible());
      assert.equal((await config('embedded')).options.window, '6');
      evidence.transientWeb = { missed, clearedOnSnapshot: true, unsavedDraft: true };
    }
    evidence.begin = Date.now();
    if (hostStep === 'before' || hostStep === 'only') await switchHost();
    if (hostStep !== 'only') {
      assert.ok((await page.request.post(`${registry}/fixture/upgrade`)).ok());
      if (npm) {
        await page.evaluate(async () => { await api('plugins/upgrade', { spec: 'magpie-vane' }); await window.loadPluginPages(); });
      } else {
        await openHost();
        await tab.click();
      }
    }
    if (hostStep === 'after') await switchHost();
    assert.equal(JSON.parse(readFileSync(manifest, 'utf8')).version, target);
    let ready;
    for (let retry = 0; retry < 100; retry++) {
      ready = await page.request.get(`${service}ready`, { timeout: 500 }).then(async r => r.ok() && (await r.json()).version === target).catch(() => false);
      if (ready) break;
      await delay(150);
    }
    assert.ok(ready, `Vane ${target} did not bind the service port`);
    evidence.serviceReadyMs = Date.now() - evidence.begin;
    if (npm && !webRestart) await save();
    const embeddedReady = () => board.locator(`meta[name=vane-version][content="${target}"]`).waitFor({ state: 'attached' });
    try { await embeddedReady(); }
    catch (error) {
      evidence.embeddedUpgradeFailure = error.message;
      evidence.embeddedLastVersion = await version.getAttribute('content', { timeout: 1000 }).catch(() => null);
      record();
      if (!dwellSeconds) throw error;
      // The sustained run needs both new surfaces. Reopen only the host page and retain the finding.
      await openHost();
      await tab.click();
      await embeddedReady();
      evidence.embeddedManuallyReopened = true;
    }
    await board.locator('#period-toggle').getByText('近 6 小时', { exact: true }).waitFor();
    for (const [scope, window] of [['embedded', '6'], ['standalone', 'all']]) {
      const actual = await config(scope);
      assert.equal(actual.options.window, window);
      assert.deepEqual(actual.options.overrides, [binding]);
      if (appearance && scope === 'embedded') {
        assert.equal(actual.appearance.active, appearance.active);
        assert.deepEqual(actual.appearance.versions[0].poseBindings, appearance.versions[0].poseBindings);
      }
    }
    record();
    try {
      await side.locator(`meta[name=vane-version][content="${target}"]`).waitFor({ state: 'attached', timeout: 25000 });
      evidence.pageReadyMs = Date.now() - evidence.begin;
      if (evidence.fullscreenBefore) evidence.fullscreenAfter = await side.evaluate(() => Boolean(document.fullscreenElement));
      if (start !== target) assert.ok(evidence.navigations.length >= 1, 'Original tab must navigate automatically');
      assert.equal(new URL(side.url()).searchParams.get('window'), '24');
      // The new document (and its version meta tag) precedes initial data.
      // Check both clients' actual connection and archive, not just navigation.
      await Promise.all(Object.entries(clients).map(async ([scope, surface]) => {
        await surface.locator('#live-metric-value').filter({ hasText: /^0$/ }).waitFor();
        await connected(surface);
        evidence[scope + 'ReadyMs'] = Date.now() - evidence.begin;
      }));
      evidence.dataReadyMs = Date.now() - evidence.begin;
      const reading = async (stage, active, archived) => {
        if (!evidence.dwell) evidence.dwell = [];
        const surfaces = [];
        for (const surface of [board, side]) {
          const values = await surface.locator('#metrics .metric-value').allTextContents();
          assert.equal(Number(values[0]), archived);
          assert.equal(Number(values[4]), active);
          surfaces.push(values);
        }
        evidence.dwell.push({ time: new Date().toISOString(), stage, surfaces });
        record();
      };
      await dwell('idle', dwellSeconds, stage => reading(stage, 0, 0));
      const response = await page.request.post(`${registry}/case/stream`);
      assert.ok(response.ok(), `Starting the isolated stream returned HTTP ${response.status()}`);
      const stream = await response.json();
      const row = side.locator(`#requests button[data-record="${stream.requestId}"]`);
      try {
        await row.locator('.status[data-phase="responding"]').waitFor();
        await side.locator('#live-metric-value').filter({ hasText: /^1$/ }).waitFor();
        await board.locator('#live-metric-value').filter({ hasText: /^1$/ }).waitFor();
        evidence.live = { routeId: stream.id, text: await row.locator('.status').innerText(), concurrency: 1 };
        if (dwellSeconds) await dwell('busy', Math.min(dwellSeconds, 75), stage => reading(stage, 1, 0));
      } finally {
        const release = await page.request.post(`${registry}/case/release`);
        if (!release.ok()) throw Error(`Ending the isolated stream returned HTTP ${release.status()}: ${await release.text()}`);
        const ended = await release.json();
        assert.equal(ended.id, stream.id);
      }
      await row.locator('.status.ok').waitFor();
      await side.locator('#live-metric-value').filter({ hasText: /^0$/ }).waitFor();
      await metrics.first().filter({ hasText: /^1$/ }).waitFor();
      await board.locator('#metrics .metric-value').first().filter({ hasText: /^1$/ }).waitFor();
      const ledger = await (await fetch(`${gateway}/v1/magpie/usage/requests?period=last:24h&via=through&computer=this`)).json();
      assert.equal(ledger.calls, 1);
      assert.equal(ledger.rows[0].route_id, stream.id);
      evidence.final = { routeId: stream.id, status: ledger.rows[0].status, metrics: await metrics.allTextContents() };
      await dwell('recovery', dwellSeconds, stage => reading(stage, 0, 1));
    } catch (error) {
      evidence.failure = error.message;
      evidence.clients = await Promise.all([board, side].map(surface => surface.locator('body').evaluate(() => ({
        visible: pageVisible(), connection, archiveState, active: activityRows.size,
        cursor: lastCursor?.seq, traceAccess, phases: [...activityRows.values()].map(row => row.phase),
        states: [...document.querySelectorAll('#requests .status')].map(item => item.dataset.phase),
      })).catch(() => null)));
      evidence.lastVersion = await sideVersion.getAttribute('content', { timeout: 1000 }).catch(() => null);
      throw error;
    } finally { record(); }
    const result = webRestart ? 'saved settings read after reopening Magpie Web' : npm ? 'open draft saved and page reconnected' : 'registered directory replaced and host reopened';
    console.log(`${engine} ${npm ? 'npm' : 'ZIP'} ${start} → ${target}: ${result}; both scopes and shared binding verified`);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
