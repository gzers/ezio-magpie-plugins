'use strict';
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE);
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1200,height:840}});
    page.setDefaultTimeout(45000);
    await page.goto(`${process.env.TEST_HOST_ORIGIN}/?k=${encodeURIComponent(process.env.TEST_HOST_KEY)}`);
    await page.locator('[data-view=plugins]:visible').first().click();
    const list = page.locator('#view-plugins');
    const input = list.locator('input[type=search]:visible').first();
    await input.fill('Vane');
    const card = list.locator('.pm-card[data-pkg="magpie-vane"]:visible').first();
    await card.waitFor(); await card.locator('.pm-name').click();
    const detail = page.locator('.pm-detail:visible');
    console.log('安装前详情版本字段', await detail.locator('.pm-fact').filter({hasText:/Version|版本/i}).allTextContents());
    await detail.locator('.pm-readme').getByText(/Vane/).first().waitFor();
    const response = page.waitForResponse(r=>new URL(r.url()).pathname==='/api/plugins/add',{timeout:90000});
    await detail.getByRole('button',{name:/^(安装|Install)$/i}).click();
    assert.equal((await response).status(),200);
    await detail.getByRole('button',{name:/^(关闭|Close)$/i}).click();
    await page.locator('#nav').getByText(/^(Installed|已安装)$/).first().click();
    const installed = list.locator('.pm-list').filter({hasText:'Vane'}).first();
    await installed.getByText(/0\.4\.6/).first().waitFor();
    const img=installed.locator('.pm-logo img').first();
    assert(await img.evaluate(async image=>{await image.decode();return image.naturalWidth>0;}));
    console.log('Magpie 发现页搜索 Vane、版本 0.4.6、README、安装响应 200、已安装列表与图标通过。');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err.message.replace(/([?&]k=)[^\s&]+/g,'$1[redacted]'));process.exitCode=1;});
