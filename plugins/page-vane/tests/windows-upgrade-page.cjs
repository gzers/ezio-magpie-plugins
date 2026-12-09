'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright-core');
(async()=>{
  const browser = await chromium.launch({channel:'msedge'});
  try {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:43691/');
    const version = page.locator('meta[name="vane-version"]');
    assert.equal(await version.getAttribute('content'), '0.4.5');
    await page.waitForFunction(()=>document.querySelector('#chart')?.dataset.mood !== 'opening' && typeof archiveState!=='undefined' && archiveState==='ready');
    fs.writeFileSync('prior-page.ready','ready');
    await page.waitForFunction(()=>document.querySelector('meta[name="vane-version"]')?.content==='0.4.6',null,{timeout:150000});
    await page.waitForFunction(()=>typeof archiveState!=='undefined' && archiveState==='ready');
    assert.equal(await page.locator('#vane-settings-button').count(),1);
    console.log('Existing standalone page reconnected from 0.4.5 to 0.4.6');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
