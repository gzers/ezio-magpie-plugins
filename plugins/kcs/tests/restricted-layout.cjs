const assert = require('node:assert/strict');

// Run the same checks on the packaged page and on the offline channel prototype.
module.exports = async function restrictedLayout(f, count, capture = async () => {}) {
  const toggle = f.locator('#channel-restricted');
  const panel = f.locator('#view-restricted');
  const tip = panel.locator('h2 [data-help-key="channel.resume"]');
  await toggle.waitFor();
  if (await panel.isVisible()) await toggle.click();
  const layout = await toggle.evaluate((el) => {
    const box = (node) => node.getBoundingClientRect();
    const title = box(el.querySelector('span'));
    const summary = el.querySelector('#restricted-count');
    if (!summary) throw Error('Count escaped the disclosure button');
    return {
      status: summary.innerText,
      row: box(el.parentElement).height,
      gap: box(el).right - box(summary).right,
      centerOffset: Math.abs(title.top + title.height / 2 - box(summary).top - box(summary).height / 2),
      extraHeight: box(el.parentElement).height - box(el).height,
      width: innerWidth,
    };
  });
  assert.equal(layout.status, count ? `${count} 条需原账号接续` : '暂无记录');
  assert(layout.gap >= 0 && layout.gap <= 4 && layout.centerOffset < 2, JSON.stringify(layout));
  assert(layout.extraHeight <= 1 && layout.row <= 40, JSON.stringify(layout));
  assert.equal(await tip.count(), 1);
  assert(await tip.isHidden());
  await capture('collapsed', toggle);
  await toggle.press('Enter');
  await tip.waitFor();
  assert(await panel.locator('#restrictions-log').isVisible());
  assert.equal(await tip.evaluate((el) => el.closest('h2').innerText.trim()), '需原账号接续');
  await tip.click();
  const pop = f.locator('.help-tip-pop:popover-open');
  await pop.waitFor();
  await capture('expanded', panel);
  await tip.press('Escape');
  await pop.waitFor({ state: 'hidden' });
  assert(await panel.isVisible());
  await tip.press('Enter');
  await pop.waitFor();
  await tip.press('Escape');
  await tip.press('Escape');
  assert(await panel.isHidden());
  assert(await toggle.evaluate((el) => el === document.activeElement));
  assert(await tip.isHidden());
  await toggle.click();
  console.log('Restricted layout PASS', JSON.stringify(layout));
};
