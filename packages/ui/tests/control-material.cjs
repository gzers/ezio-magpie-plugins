const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

// Use the actual stylesheet order. Vane's settings dialog has ID-scoped legacy rules.
async function verify(browser, plugin, theme) {
  const dir = join(__dirname, '../../../plugins', plugin, 'page');
  const source = (path) => readFileSync(join(dir, path), 'utf8');
  const html = source(plugin === 'page-vane' ? 'board.html' : 'settings.html');
  assert.match(html, /<html[^>]*data-fields="flat"/);
  const sheets = [...html.matchAll(/<link[^>]*href="([^"?]+\.css)(?:\?[^"]*)?"/g)].map((match) => source(match[1]));
  const page = await browser.newPage({ colorScheme: theme });
  await page.setContent(`<html data-theme="${theme}" data-fields="flat"><head><style>${sheets.join('\n')}</style></head>
    <body><section ${plugin === 'page-vane' ? 'id="vane-options"' : ''}>
      <input type="search"><div class="vane-select"><button class="vane-select-trigger">Select</button></div>
      <button class="vane-node-picker-trigger">Choose</button><button class="vane-button" data-row-action>Action</button>
      <label class="vane-padding-number"><input type="number">px</label>
      <label class="vil-search"><input type="search"></label>
    </section></body></html>`);
  const fields = page.locator('section > input, button, label');
  assert.equal(await fields.count(), 6);
  for (const field of await fields.all()) {
    const style = await field.evaluate((el) => {
      const css = getComputedStyle(el);
      return [css.backgroundImage, css.boxShadow, css.backdropFilter, css.borderRadius];
    });
    assert.deepEqual(style, ['none', 'none', 'none', '6px'], `${plugin} ${theme} ${await field.evaluate(el => el.outerHTML)}`);
  }
  if (plugin === 'page-vane') {
    for (const input of await page.locator('label input').all()) {
      assert.equal(await input.evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
    }
  }
  const trigger = page.locator('.vane-select-trigger');
  const edge = () => trigger.evaluate(el => getComputedStyle(el).borderTopColor);
  const closed = await edge();
  await trigger.evaluate(el => el.setAttribute('aria-expanded', 'true'));
  await page.waitForTimeout(300);
  assert.notEqual(await edge(), closed);
  await page.close();
}

(async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const plugin of ['quill', 'page-vane', 'plugin-sync']) {
        for (const theme of ['light', 'dark']) await verify(browser, plugin, theme);
      }
      console.log(engine.name(), 'flat fields, row actions, compound fields and expanded state passed');
    } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
