const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = path.join(__dirname, '../plugins/page-vane/page/shared/icons');
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ path: path.join(__dirname, '../packages/ui/patterns/icon-color/icon-colors.js') });
    const palette = {};
    for (const file of fs.readdirSync(root, { recursive: true }).filter(file => file.endsWith('.svg')).sort()) {
      const url = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, file)).toString('base64');
      palette[file.replaceAll('\\', '/')] = await page.evaluate(src => vaneIconColors.fromSource(src), url);
    }
    console.log('globalThis.vaneBuiltinIconColors = ' + JSON.stringify(palette, null, 2) + ';');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
