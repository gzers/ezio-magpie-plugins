'use strict';

const assert = require('node:assert/strict');

async function openVane(page, fixture, presentation) {
  let board;
  if (presentation === 'embedded') {
    await page.goto(`${fixture.origin}/?k=${encodeURIComponent(fixture.key)}`);
    // A fresh Magpie 0.1.6631 profile shows onboarding above the navigation.
    await page.addStyleTag({content: '.pnote{display:none!important}'});
    await page.locator('button[data-plugin-page]').filter({ hasText: /Vane/ }).click();
    board = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
  } else {
    assert.equal(presentation, 'standalone');
    await page.goto(fixture.service);
    board = page;
  }
  await board.locator('#metrics .metric-value').first().waitFor();
  return board;
}

async function readVaneTotals(board) {
  return board.locator('#metrics').evaluate(element => ({
    window: element.ownerDocument.querySelector('#period-toggle').getAttribute('aria-label'),
    metrics: Object.fromEntries([...element.querySelectorAll('button')].map(button => [
      button.querySelector('.metric-name').innerText.trim(), button.querySelector('.metric-value').innerText.trim(),
    ])),
  }));
}

function visibleDetail(element, part) {
  const text = node => {
    if (!node?.getClientRects().length || getComputedStyle(node).visibility !== 'visible') return null;
    const closed = node.closest('details:not([open])');
    if (closed && !closed.querySelector('summary')?.contains(node)) return null;
    return node.innerText.trim() || null;
  };
  const list = selector => [...element.querySelectorAll(selector)].map(text).filter(Boolean);
  const facts = selector => {
    const fields = {};
    for (const term of element.querySelectorAll(`${selector} dt`)) {
      const label = text(term), value = text(term.nextElementSibling);
      if (label && value) fields[label] = value;
    }
    return fields;
  };
  if (part === 'attempt') {
    const button = element.querySelector('[data-timing-attempt][aria-pressed="true"]');
    return {
      index: Number(button.dataset.timingAttempt) + 1,
      provider: text(button.querySelector('.ir-attempt-name > span'))?.split(' · ')[0].trim(),
      seat: text(button.querySelector('.ir-attempt-name small'))?.replace(/^·\s*/, '') ?? null,
      result: text(button.querySelector('.ir-outcome')),
      duration: text(button.querySelector('time')),
      label: button.getAttribute('aria-label'),
      timing: text(element.querySelector('.ir-attempt-note')),
      segments: list('.ir-timing .ir-key li'),
      model: facts('.ir-model'),
      warning: text(element.querySelector('.ir-model .ir-warning')),
    };
  }
  const row = element.ownerDocument.querySelector(`#requests [data-record="${element.dataset.request}"]`);
  const status = row.querySelector('.status');
  return {
    id: element.dataset.request,
    row: {
      time: row.querySelector('time').getAttribute('title'), route: text(row.querySelector('.request-route')),
      model: text(row.querySelector('.request-model')), duration: text(row.querySelector('.request-duration')),
      status: [...status.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent.trim()).join(' '),
      phase: status.getAttribute('data-phase'),
    },
    coverage: text(element.querySelector('.ir-coverage')),
    reason: text(element.querySelector('.ir-reason')),
    metrics: facts('.ir-metrics'),
    candidates: list('[data-pane="candidates"] .ir-evidence li'),
    excluded: list('[data-pane="excluded"] .ir-evidence li'),
    model: facts('.ir-model'),
    usage: facts('[data-pane="usage"]'),
    usageSummary: text(element.querySelector('[data-pane="usage"] summary')),
    context: text(element.querySelector('[data-pane="context"]')),
  };
}

async function readVane(board, routeId, { phase = 'terminal', waitForRate = false } = {}) {
  assert.ok(Number.isSafeInteger(routeId) && routeId > 0, 'Supply the numeric Magpie trace ID.');
  const id = routeId.toString(36);
  const detail = board.locator(`#trace-detail[data-request="${id}"]`);
  const row = board.locator(`#requests button[data-record="${id}"]`);
  const active = phase === 'responding' || phase === 'live' || phase === 'active';
  if (!await detail.isVisible()) {
    // Open the central node's related list. It also exposes requests beyond the five overview rows.
    if (await board.locator('#close-detail').isVisible()) await board.locator('#close-detail').click();
    await board.locator('#gateway').click();
    await row.waitFor();
    await row.click();
  }
  await detail.waitFor();
  if (active) await row.locator('.status[data-phase="responding"]').waitFor();
  else await row.locator('.status:not(.active):not(.stale)').waitFor();
  await detail.locator('.ir-coverage').filter({ hasText: '含近期轨迹' }).waitFor();
  if (!active) {
    await detail.locator('.ir-metrics dt').filter({ hasText: '总耗时' }).waitFor();
    // Every terminal comparison fixture reports metered usage, which can arrive after the status event.
    await detail.locator('[data-pane="usage"] > summary').waitFor();
  }
  if (active && waitForRate) {
    // Allow separate observations at first content and after two sampled token estimates.
    await detail.locator('[data-ir-speed]').filter({ hasText: /tok\/s/ }).waitFor({ timeout: 6500 }).catch(error => {
      if (error.name !== 'TimeoutError') throw error;
    });
  }

  // Use actual disclosure controls so innerText only contains information a user can reveal.
  for (const name of ['candidates', 'excluded', 'usage', 'context']) {
    const closed = detail.locator(`details[data-pane="${name}"]:not([open]) > summary`);
    if (await closed.count()) await closed.click();
  }
  const attempts = [];
  const buttons = detail.locator('[data-timing-attempt]');
  const totalAttempts = await buttons.count();
  for (let index = 0; index < totalAttempts; index++) {
    const button = buttons.nth(index);
    if (await button.getAttribute('aria-pressed') !== 'true') await button.click();
    await detail.locator(`[data-timing-attempt="${index}"][aria-pressed="true"]`).waitFor();
    attempts.push(await detail.evaluate(visibleDetail, 'attempt'));
  }
  if (!active) {
    const usage = detail.locator('[data-pane="usage"][open]');
    for (const label of ['非缓存输入', '输出']) await usage.getByText(label, { exact: true }).waitFor();
  }
  const reading = await detail.evaluate(visibleDetail, 'request');
  assert.equal(reading.id, id);
  return { ...reading, attempts };
}

module.exports = { openVane, readVane, readVaneTotals };
