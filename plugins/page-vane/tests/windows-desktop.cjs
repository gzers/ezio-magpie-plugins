const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright-core');

async function run() {
  const service = 'http://127.0.0.1:43691/';
  let client;
  for (let i = 0; i < 60 && !client; i++) {
    client = await chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 1500 }).catch(() => null);
    if (!client) await delay(1000);
  }
  assert(client, 'Magpie WebView2 window started');
  const context = client.contexts()[0];
  const page = context.pages().find(p => p.url().includes('wails.localhost')) || context.pages()[0];
  console.log('WebView2', client.version(), 'origin', new URL(page.url()).origin);
  await page.locator('button[data-plugin-page]').filter({ hasText: /Vane/i }).first().click({timeout:45000});
  const board = page.frameLocator('iframe.plugin-frame:not(.plugin-panel-frame)');
  const settings = board.getByRole('button', { name: '设置', exact: true });
  await settings.click();
  assert.equal(await board.locator('meta[name=vane-version]').getAttribute('content'), '0.4.5');
  const dialog = board.getByRole('dialog', { name:'设置', exact:true });
  await dialog.getByRole('button', {name:/^内嵌默认时间范围/}).click();
  await dialog.getByRole('option', {name:'近 7 天', exact:true}).click();
  await dialog.getByRole('button', {name:'返回看板'}).click();
  await board.locator('#period-toggle').getByText('近 7 天',{exact:true}).waitFor();
  await settings.click();
  await dialog.getByRole('button', {name:/^内嵌默认时间范围.*近 7 天/}).waitFor();
  await dialog.getByRole('button', {name:'返回看板'}).click();
  console.log('Native sidebar and settings save/reopen passed');
  const browser = await chromium.launch({channel:'msedge'});
  const standalone = await browser.newPage();
  const html = await (await fetch(service)).text();
  const refs = [...html.matchAll(/<(?:link|script)\b[^>]*(?:src|href)="([^"]+)"/g)].map(m=>m[1]).filter(p=>/\.(js|css)(?:\?|$)/.test(p));
  assert.equal(refs.length,48);
  for(const ref of refs){const response=await fetch(new URL(ref,service));assert.equal(response.status,200,ref);assert((await response.arrayBuffer()).byteLength>0);}
  assert.equal((await (await fetch(service+'ready')).json()).version,'0.4.5');
  await standalone.goto(service);
  await standalone.locator('#live-metric-value').filter({hasText:/^0$/}).waitFor();
  const response=await fetch('http://127.0.0.1:3425/v1/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'codex_cli_rs/0.1'},body:JSON.stringify({model:'fixture/m',messages:[{role:'user',content:'fixture'}],stream:true})});
  assert.equal(response.status,200);
  const completed=response.text();
  await standalone.locator('#live-metric-value').filter({hasText:/^1$/}).waitFor();
  assert.match(await completed,/\[DONE\]/);
  await standalone.locator('#live-metric-value').filter({hasText:/^0$/}).waitFor();
  console.log('Standalone Edge',browser.version(),'48 assets and live request passed');
  await page.evaluate(()=>show('settings'));
  await page.locator(':is([data-set="plugins"], .nav-sub .nav-s):visible').filter({hasText:/^(插件|Plugins)$/}).first().click();
  await page.frameLocator('#setPage-plugins .plugin-panel iframe').getByRole('dialog',{name:'设置',exact:true}).waitFor();
  console.log('Plugin settings panel passed');
  await browser.close();await client.close();
}
run().catch(error=>{console.error(error);process.exit(1)});
