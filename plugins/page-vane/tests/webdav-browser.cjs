const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

async function run() {
  const { origins, config } = JSON.parse(process.env.VANE_SYNC_FIXTURE);
  const browser = await chromium.launch();
  try {
    const errors = [];
    async function open(origin, viewport, colorScheme) {
      const page = await browser.newPage({viewport,colorScheme});
      page.setDefaultTimeout(7000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin);
      await page.getByRole('button',{name:'设置',exact:true}).click();
      const settings = page.getByRole('dialog',{name:'设置',exact:true});
      const tab = name => settings.getByRole('tab',{name,exact:true}).click();
      const button = name => settings.getByRole('button',{name,exact:true});
      const sync = settings.locator('#vane-sync');
      const outcome = text => sync.locator('[data-sync-message]').getByText(text,{exact:true}).waitFor();
      const api = (path, body) => page.evaluate(async ({path,body}) => {
        const response = await fetch(path,{method:body?'POST':'GET',headers:{
          'X-Vane-Key':document.querySelector('meta[name="vane-api"]').content,'Content-Type':'application/json',
        },...(body && {body:JSON.stringify(body)})});
        return {status:response.status,body:await response.json()};
      }, {path,body});
      async function connect() {
        await tab('备份同步');
        for (const [field,value] of Object.entries({davUrl:config.url,davAccount:config.account,davPassword:config.password,davPhrase:config.phrase})) {
          if (field === 'davPhrase') await sync.locator(`[name=${field}]`).pressSequentially(value);
          else await sync.locator(`[name=${field}]`).fill(value);
        }
        await button('测试连接').click();
        await outcome('连接成功。');
        assert.equal(await sync.locator('[name=davPassword]').inputValue(),'');
        await sync.locator('[data-sync-interval-note]').getByText(/未返回可用的强 ETag.*双向仅手动/).waitFor();
        assert.equal(await sync.locator('[name=davInterval]').isDisabled(),true);
      }
      return {page,settings,tab,button,outcome,api,connect};
    }
    const a = await open(origins[0],{width:1100,height:760},'dark');
    const b = await open(origins[1],{width:390,height:700},'light');
    assert.equal((await a.page.request.get(`${origins[0]}/api/webdav`)).status(),403);
    const baseline = (await b.api('/api/config?scope=embedded')).body;
    const input = (await a.api('/api/config?scope=embedded')).body;
    const changed = await a.api('/api/config?scope=embedded', {generation:input.generation,display:{general:{window:'7d'}}});
    assert.equal(changed.status,200,JSON.stringify(changed.body));
    await a.connect();
    await a.button('预览同步').click();
    await a.button('确认上传').waitFor();
    await a.settings.getByText(/同时上传时可能互相覆盖/).waitFor();
    assert.equal(await a.button('立即同步').isVisible(),false);
    await a.button('取消').click();
    await a.button('立即同步').click();
    await a.button('确认上传').click();
    await a.outcome('同步完成。');
    await b.connect();
    await b.button('预览同步').click();
    await b.settings.getByRole('radio',{name:'恢复远端',exact:true}).check();
    await b.button('确认恢复').click();
    await b.outcome('同步完成。');
    assert.equal((await b.api('/api/config?scope=embedded')).body.options.window,'7d');
    const status = JSON.stringify((await b.api('/api/webdav')).body);
    for (const secret of [config.phrase,config.password]) assert.equal(status.includes(secret),false);
    const download = b.page.waitForEvent('download');
    await b.button('导出 ZIP').click();
    const backup = readFileSync(await (await download).path());
    for (const secret of [config.phrase,config.password,'device.json']) assert.equal(backup.includes(Buffer.from(secret)),false);
    assert.equal(await b.settings.evaluate(node=>node.scrollWidth>node.clientWidth),false);
    await b.button('还原同步前配置').click();
    await b.outcome('已还原本机配置，同步已停用。');
    assert.equal((await b.api('/api/config?scope=embedded')).body.options.window,baseline.options.window);
    assert.equal((await a.api('/api/config?scope=embedded')).body.options.window,'7d');
    assert.deepEqual(errors,[]);
    console.log('Chromium: two Vane services, preview/cancel, upload, restore, ZIP, undo and narrow layout');
  } finally {
    await browser.close();
  }
}

run().catch(error=>{ console.error(error); process.exitCode=1; });
