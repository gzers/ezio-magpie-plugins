const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const ui = join(__dirname, '..');
const source = path => readFileSync(join(ui, path), 'utf8');

async function verify(engine, width) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 740 } });
    await page.setContent('<div id="single"></div><div id="profile"></div><div id="second"></div>');
    for (const path of ['styles/theme.css', 'styles/tokens.css', 'controls/select/select.css', 'patterns/node-picker/node-picker.css']) {
      await page.addStyleTag({ content: source(path) });
    }
    for (const path of ['controls/select/select.js', 'patterns/node-picker/node-picker.js']) {
      await page.addScriptTag({ content: source(path) });
    }
    await page.evaluate(() => {
      const entries = [
        { key: 'krill-1', id: 'krill-1', name: 'Krill-1', status: 'used' },
        { key: 'krill-2', id: 'krill-2', name: 'Krill-2', status: 'ready' },
        { key: 'a6', id: 'a6', name: 'A6', status: 'ready' },
      ];
      const data = { role: 'provider', label: '供应商', statuses: { ready: '可选择', used: '其他配置已使用' },
        eligible: 'ready', entries, sortOptions: { name: '名称升序' }, getIcon: () => '',
        onChange(role, value) { document.body.dataset.selected = value.join(','); },
      };
      const make = (id, mode) => mountVaneNodePicker(document.getElementById(id), { ...data, mode, selectedLabel: '已选择' });
      make('profile', 'multiple').update({ selected: [], limit: Infinity, tallies: new Map() });
      make('second', 'multiple');
      make('single', 'single');
    });
    const profile = page.locator('#profile');
    const action = profile.locator('.vane-node-picker-trigger');
    assert.equal(await page.locator('dialog').evaluateAll(nodes => new Set(nodes.map(node => node.id)).size), 3);
    await action.click();
    const dialog = profile.locator('dialog');
    assert(await dialog.evaluate(node => node.getBoundingClientRect().right <= innerWidth));
    await dialog.getByRole('button', { name: /^筛选供应商状态/ }).click();
    await dialog.getByRole('option', { name: '全部状态' }).click();
    assert(await dialog.getByRole('checkbox', { name: 'Krill-1', exact: true }).isDisabled());
    await dialog.locator('[data-node-choice="krill-2"]').click();
    assert.equal(await page.locator('body').getAttribute('data-selected'), 'krill-2');
    await dialog.getByRole('button', { name: '完成' }).click();
    assert(await action.evaluate(node => document.activeElement === node));
    const single = page.locator('#single');
    await single.locator('.vane-node-picker-trigger').click();
    assert.equal(await single.locator('.vane-node-picker-selection').count(), 0);
    await single.locator('[data-node-choice="a6"]').click();
    assert.equal(await page.locator('body').getAttribute('data-selected'), 'a6');
    assert.equal(await single.locator('dialog').isVisible(), false);
    console.log(engine.name(), width, 'Superba-style eligibility, Vane shared component, single mode, instance IDs, focus');
  } finally { await browser.close(); }
}
(async () => { for (const engine of [chromium, webkit]) for (const width of [1100, 360]) await verify(engine, width); })()
  .catch(error => { console.error(error); process.exitCode = 1; });
