const assert = require('node:assert/strict');

async function openNative(page, { origin, key }) {
  await page.goto(`${origin}/?k=${encodeURIComponent(key)}`);
  // A fresh Magpie 0.1.6631 profile shows onboarding above the navigation.
  await page.addStyleTag({content: '.pnote{display:none!important}'});
  await page.locator('button[data-view="routing"]').click();
  await page.locator('#view-routing .rt-stats').waitFor();
  await page.waitForFunction(() => typeof window.openRoute === 'function');
}

// The native list has no route IDs on its rows. Use the same ID-based navigation
// that Magpie's Usage page calls. Read the selected row, story and context
// breadcrumb independently after navigation; none of their values use the API.
async function readNative(page, id, { phase = 'terminal', model, time } = {}) {
  assert.ok(Number.isSafeInteger(id) && id > 0, 'A numeric Magpie route ID is required');
  assert.ok(model, 'Supply the distinct request model so the selected row can be checked');
  const live = phase === 'live' || phase === 'active';
  const view = page.locator('#view-routing');
  const routeModel = view.locator('.rt-reqs .rt-req .asked').getByText(model, { exact: true });
  // This model is unique in the fixture. Wait for the row to be rendered by
  // the native page's live trace before asking it to select this request.
  await routeModel.waitFor();
  assert.equal(await routeModel.count(), 1);
  await page.evaluate(({ id, time }) => window.openRoute(id, time, { context: true }), {
    id, time: time || new Date().toISOString(),
  });
  await page.waitForFunction(({ id, model, live }) => {
    const view = document.querySelector('#view-routing');
    const row = view.querySelector('.rt-reqs .rt-req[aria-pressed="true"]');
    const heading = view.querySelector('.rt-log:not([hidden]) .rt-steps > li');
    const crumb = view.querySelector('.ctx-crumbs');
    const crumbId = crumb?.getBoundingClientRect().height && crumb.innerText.match(/#(\d+)\s*$/)?.[1];
    const candidates = [...view.querySelectorAll('.rt-accts > li:not(.rt-gap) .mdl')];
    return row?.querySelector('.asked .m')?.innerText === model &&
      row.classList.contains('wait') === live && heading?.innerText &&
      candidates.some(name => name.getClientRects().length && name.closest('li').innerText.trim()) &&
      (!live || !!row.querySelector('.meta .recv')) &&
      (crumbId || heading.innerText.includes(model.split('/').at(-1))) &&
      (!crumbId || Number(crumbId) === id);
  }, { id, model, live }, { timeout: 15000 });

  // Magpie animates an updated context count for 620 ms. The state badge can
  // already say Counted while the visible digits still show the old estimate.
  // Wait for the displayed text itself to settle, including compact counts.
  await view.evaluate(view => new Promise(resolve => {
    const current = () => view.querySelector('.rt-ctx .ctx-stat:not(.ctx-cache) .ctx-big b')?.innerText;
    let last = current(), changed = performance.now();
    if (!last) return resolve();
    function check(now) {
      const value = current();
      if (value !== last) { last = value; changed = now; }
      if (now - changed >= 650) resolve();
      else requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  }));

  const data = await view.evaluate(view => {
    const visible = node => node && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
    const text = node => visible(node) ? node.innerText.trim() : null;
    const read = (node, selector) => text(node.querySelector(selector));
    const all = (node, selector) => [...node.querySelectorAll(selector)].filter(visible);
    const row = view.querySelector('.rt-reqs .rt-req[aria-pressed="true"]');
    const metrics = {};
    const live = [];
    for (const cell of all(row, '.meta .rt-metric')) {
      const key = [...cell.classList].find(name => name !== 'rt-metric');
      const value = { value: read(cell, '.v'), label: read(cell, '.k'), hover: cell.title };
      if (key === 'recv') live.push(value);
      else metrics[{ 'cache-hit': 'cache', 'cost-metric': 'cost' }[key] || key] = value;
    }
    const stats = { scope: view.querySelector('.rt-stats').title };
    for (const card of all(view, '.rt-stats > [data-label]')) {
      const key = card.dataset.label === 'errors your agent saw' ? 'errors' : card.dataset.label;
      stats[key] = { value: read(card, 'b'), label: read(card, 'span'), hover: card.querySelector('b').title };
    }
    const trail = read(view, '.rt-log .ctx-crumbs');
    const crumbId = trail?.match(/#(\d+)\s*$/)?.[1];
    const steps = all(view, '.rt-steps > li').map(step => ({
      kind: step.className, text: text(step),
      ...(step.classList.contains('time') && { segments: all(step, '.rt-time-parts li').map(part => ({
        label: read(part, '.k'), value: read(part, '.v'),
      })) }),
    }));
    // Magpie groups seats under request-model headings when several routes are expanded.
    const seats = all(view, '.rt-accts > li:not(.rt-gap)');
    const grouped = seats.some(item => item.matches('.rt-sub.rt-route'));
    const requested = read(row, '.asked .m');
    let selectedGroup = !grouped;
    const candidates = seats.filter(item => {
      if (!item.matches('.rt-sub.rt-route')) return selectedGroup;
      selectedGroup = read(item, '.mdl') === requested;
      return false;
    }).map(item => ({
      kind: item.className, provider: read(item, '.prov'), who: read(item, '.who'),
      model: read(item, '.mdl'), outcome: read(item, '.pick'), text: text(item),
    }));
    const context = view.querySelector('.rt-log .rt-ctx');
    const contextValue = context.querySelector('.ctx-stat:not(.ctx-cache) .ctx-big b');
    const contextState = context.querySelector('.ctx-state');
    return {
      visibleId: crumbId ? Number(crumbId) : null,
      identity: { method: 'Magpie Usage → openRoute(id, time)', trail },
      row: { at: read(row, '.at'), model: read(row, '.asked .m'), destination: read(row, '.to .said'),
        servedBadge: read(row, '.to .swap, .to .routed'),
        statusClass: [...row.classList].find(name => ['wait', 'ok', 'moved', 'gone', 'bad'].includes(name)),
        hover: row.title, retryCount: read(row, '.retry-count'), visibleText: text(row), metrics, live },
      detail: { heading: read(view, '.rt-log-head > span:first-child'), agents: all(view, '.rt-srcs .rt-src').map(text),
        stage: read(view, '.rt-what'), mode: read(view, '.rt-mode'), steps, candidates,
        context: read(context, '.ctx-head'), contextLabel: read(context, '.ctx-stat:not(.ctx-cache) .ctx-k span'),
        contextTokens: text(contextValue), contextTokensHover: visible(contextValue) ? contextValue.title : null,
        contextState: read(context, '.ctx-state-w .on'),
        contextStateKey: visible(contextState) ? [...contextState.classList].find(name => name !== 'ctx-state') : null,
        requestListScope: read(view, '.rt-req-head .note') },
      stats,
    };
  });
  assert.equal(data.row.model, model);
  if (data.visibleId !== null) assert.equal(data.visibleId, id, 'The visible native context breadcrumb must identify the requested route');
  return { requestedId: id, ...data };
}

// Refresh so the test requests appear as choices. Magpie lists days newest
// first. A run may straddle midnight, so also capture which models actually
// appear in that day's list and the date requested by the selected button.
async function readNativeDayStats(page) {
  await page.reload();
  const view = page.locator('#view-routing');
  if (!await view.isVisible()) await page.locator('button[data-view="routing"]').click();
  const choices = view.locator('.rt-days button.rt-day:not(.rt-day-more)');
  const day = choices.nth(1);
  await day.waitFor();
  const stats = view.locator('.rt-stats');
  const originalScope = await stats.getAttribute('title');
  const [query] = await Promise.all([page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname === '/api/gateway/history' && /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('day'));
  }), day.click()]);
  try {
    await page.waitForFunction(prior => {
      const stats = document.querySelector('#view-routing .rt-stats');
      return stats?.title && stats.title !== prior;
    }, originalScope);
    return {
      day: await day.innerText(), selectedDate: new URL(query.url()).searchParams.get('day'),
      models: await view.locator('.rt-reqs .rt-req .asked .m').allInnerTexts(), scope: await stats.getAttribute('title'),
      counts: await stats.locator(':scope > [data-label]').evaluateAll(cards => Object.fromEntries(cards.map(card => [
        card.dataset.label, card.querySelector('b').innerText,
      ]))), requestListScope: await view.locator('.rt-req-head .note').innerText(),
    };
  } finally { await choices.first().click(); }
}

module.exports = { openNative, readNative, readNativeDayStats };
