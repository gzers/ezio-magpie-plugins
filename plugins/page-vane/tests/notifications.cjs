const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

async function verify(engine, width, height, embedded) {
  const fixture = await serve();
  const browser = await engine.launch();
  try {
    const host = await browser.newPage({viewport:{width,height},colorScheme:embedded?'dark':'light',reducedMotion:'reduce'});
    const errors = [];
    host.on('pageerror', error => errors.push(error.message));
    host.setDefaultTimeout(7500);
    if (embedded) await host.setContent(`<iframe sandbox="allow-scripts" style="position:fixed;inset:0;border:0;width:100%;height:100%" src="${fixture.url}?presentation=embedded"></iframe>`);
    else await host.goto(fixture.url);
    const page = embedded ? host.frames()[1] : host;
    const dialog = page.locator('#vane-options');
    const notice = page.locator('.ui-notification');
    const tab = id => dialog.locator(`[data-tab=${id}]`).click();
    const reset = dialog.locator('[data-action=reset]:visible');
    const open = () => page.locator('#vane-settings-button').click();
    await open();
    const expected = Math.min(width - (width < 800 ? 24 : 28), 1280);
    let header;
    for (const id of ['general','appearance','nodes','icons','backup','about']) {
      await tab(id);
      const boxes = await dialog.evaluate(el => {
        const bounds = selector => {
          const {x,y,width} = el.querySelector(selector).getBoundingClientRect();
          return [x,y,width];
        };
        return [bounds('.vane-options-head'),bounds('.vane-options-tabs'),bounds('.vane-settings-back'),bounds('.vane-options-content > :not([hidden])'),el.scrollWidth];
      });
      header ??= boxes.slice(0,3);
      assert.deepEqual(boxes.slice(0,3),header,id);
      for (const box of [boxes[0],boxes[3]]) assert.deepEqual([box[0],box[2]],[(width-expected)/2,expected],id);
      assert.equal(boxes[4],width,id);
      assert.equal(await reset.count(),Number(['general','nodes','appearance'].includes(id)));
    }
    assert.equal(await dialog.locator('[data-action=save]').count(),0);
    assert.equal(await notice.count(),0);
    await tab('nodes');
    await dialog.locator('[name=limit]').press('End');
    await reset.click();
    assert.equal(await dialog.locator('[name=limit]').inputValue(),'4');
    await notice.waitFor();
    assert.equal(await notice.count(),1);
    const {x,y,width:cardWidth} = await notice.boundingBox();
    assert.ok(Math.abs(x+cardWidth/2-width/2)<1 && y===12 && x>=12);
    assert.equal(await notice.evaluate(el=>getComputedStyle(el).animationName),'none');
    const close = notice.getByRole('button',{name:'关闭提示'});
    assert.deepEqual(await close.evaluate(el=>[el.offsetWidth,el.offsetHeight,getComputedStyle(el).borderRadius]),[30,30,'50%']);
    await dialog.locator('.ui-notification-live[role=status]').getByText(/已恢复/).waitFor({state:'attached'});
    await notice.evaluate(el=>el.dataset.marker='repeat');
    await reset.focus();
    await reset.press('Enter');
    assert.equal(await notice.getAttribute('data-marker'),'repeat');
    if (width===1100) {
      await close.hover();
      await host.waitForTimeout(4100);
      assert.ok(await notice.isVisible());
      await close.focus();
      await host.mouse.move(0,0);
      await host.waitForTimeout(4100);
      assert.ok(await notice.isVisible());
    }
    await close.click();
    assert.ok(await reset.evaluate(el=>el===document.activeElement));
    await tab('appearance');
    await dialog.locator('[data-look-id=builtin-stars]').click();
    await dialog.locator('.combo-close').click();
    await reset.click();
    await notice.getByText(/回澜/).waitFor();
    await dialog.locator('.look-header [data-look=new]').click();
    await dialog.locator('[data-create-name]').fill('   ');
    await dialog.locator('[data-look=create]').click();
    await dialog.locator('[data-look-error=name]').getByText('请输入方案名称。').waitFor();
    await dialog.locator('[data-create-name]').fill('新方案');
    await dialog.locator('[data-look=create]').click();
    await notice.getByText(/已创建/).waitFor();
    await dialog.locator('[data-look=browse]').click();
    await dialog.locator('button[data-category=settings]').click();
    await dialog.locator('.vane-look-tokens summary').click();
    await dialog.locator('[data-look-tokens]').fill('{');
    await dialog.locator('[data-look=tokens]').click();
    await dialog.locator('[data-look-error=tokens]:not(:empty)').waitFor();
    await tab('icons');
    await dialog.locator('[data-lib-view=bulk]').click();
    await page.evaluate(()=>{
      Object.defineProperty(navigator, 'clipboard', {value:{writeText:()=>Promise.reject(Error('denied'))}});
      document.execCommand = () => false;
    });
    await dialog.locator('[data-copy-prompt]').click();
    await dialog.getByText(/已选中提示词/).waitFor();
    await dialog.locator('[data-lib-view=bindings]').click();
    await reset.click();
    await tab('backup');
    await dialog.locator('[name=davUrl]').fill('http://example.invalid/');
    await dialog.locator('#vane-sync [type=submit]').click();
    await dialog.locator('[data-connect-error]:not(:empty)').waitFor();
    assert.equal(await notice.count(),0);
    if (embedded) {
      const backup = '**/api/backup?*';
      await host.route(backup, route=>route.fulfill({status:503,json:{error:'未能写入备份'}}));
      await dialog.locator('[data-action=export]').click();
      await dialog.locator('[data-backup-error]').getByText('未能写入备份').waitFor();
      await host.unroute(backup);
      let hold;
      const held = new Promise(resolve=>{ hold = resolve; });
      await host.route(backup,route=>hold(route));
      await dialog.locator('[data-action=export]').click();
      const request = await held;
      await tab('about');
      await request.fulfill({json:{file:'fixture.zip'}});
      await dialog.locator('[data-backup-result]').getByText(/fixture.zip/).waitFor({state:'attached'});
      assert.equal(await notice.count(),0);
    }
    await tab('general');
    await dialog.locator('[name=showStandaloneShortcut]').evaluate(el=>el.click());
    await host.route('**/api/config?*', route=>route.request().method()==='POST' ? route.fulfill({status:409,json:{error:'请读取最新设置。'}}) : route.continue());
    await dialog.locator('[data-action=dismiss]').click();
    await dialog.locator('[data-action=refresh]').waitFor();
    assert.match(await dialog.locator('.vane-settings-status').textContent(),/草稿已保留/);
    await host.unroute('**/api/config?*');
    await dialog.locator('[data-action=dismiss]').click();
    await page.locator('body > .ui-notifications .ui-notification').getByText('设置已保存。').waitFor();
    if (width===360) await notice.waitFor({state:'detached',timeout:5500});
    await open();
    assert.equal(await dialog.locator('[name=showStandaloneShortcut]').isChecked(),false);
    await reset.click();
    assert.equal(await dialog.locator('[name=showStandaloneShortcut]').isChecked(),true);
    await host.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log(engine.name(),width,embedded?'embedded':'standalone',expected,'six aligned panes, reset, round notification, WebDAV error, conflict and retry passed');
  } finally {await browser.close();fixture.stop();}
}
(async()=>{
  await verify(chromium,1100,760,true);
  await verify(webkit,540,960,false);
  await verify(chromium,360,780,false);
  await verify(webkit,1440,850,true);
})().catch(error=>{console.error(error);process.exitCode=1});
