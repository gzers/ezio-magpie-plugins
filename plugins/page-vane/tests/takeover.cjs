const assert = require('node:assert/strict');
const { dirname } = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function main() {
  const fixture = await serve();
  let second, browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(fixture.url + '?window=all');
    const live = page.getByRole('button', { name: /实时并发.*3 条并发/ });
    await live.waitFor();
    const firstKey = await page.locator('meta[name="vane-api"]').getAttribute('content');
    const init = `const module = await import(${JSON.stringify(fixture.modulePath)}); await module.default.server(); console.log('ready'); setInterval(() => {}, 1000);`;
    second = spawn(process.env.VANE_BUN || 'bun', ['--eval', init], {
      env: { ...process.env, MAGPIE_ADDR: fixture.fake.address, XDG_CONFIG_HOME: dirname(fixture.modulePath) }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((resolve, reject) => {
      second.stdout.once('data', data => data.includes('ready') ? resolve() : reject(Error('host did not start')));
      second.once('exit', code => reject(Error(`host exited ${code}`)));
    });
    fixture.bun.kill();
    await page.waitForFunction(old => {
      const meta = document.querySelector('meta[name="vane-api"]');
      return meta && meta.content !== old;
    }, firstKey, { timeout: 10000 });
    await live.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('window'), 'all');
    console.log('compatible host takes over, the open page reconnects and keeps its time window');
  } finally {
    await browser?.close();
    second?.kill();
    fixture.stop();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
