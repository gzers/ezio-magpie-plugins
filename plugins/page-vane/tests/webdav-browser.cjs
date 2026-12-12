const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGOIOrD2PwgzwBgAYDILGbSTeagAAAAASUVORK5CYII=';
const portable = ({generation,...config}) => config;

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
      const outcome = text => settings.locator('[data-sync-message], .ui-notification').getByText(text,{exact:true}).waitFor();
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
        await sync.getByText('连接详情',{exact:true}).click();
        await sync.locator('[data-sync-capability]').getByText(/未返回可用的强 ETag/).waitFor();
        await sync.getByText('连接详情',{exact:true}).click();
        assert.equal(await sync.getByRole('button',{name:/^检查间隔，/}).isVisible(),false);
        await sync.getByRole('button',{name:/^自动同步，/}).click();
        assert.deepEqual(await sync.getByRole('option').allTextContents(),['关闭','自动接收']);
        await sync.getByRole('option',{name:'关闭',exact:true}).click();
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
    const icons = await a.api('/api/icon-change',{action:'icons_apply',generation:changed.body.generation,manifest:{format:'vane-icon-library',version:1,assets:[
      {id:'a-test',role:'agent',name:'Attached',dataUrl:`data:image/png;base64,${pixel}`},
      {id:'p-test',role:'provider',name:'Unbound',dataUrl:`data:image/png;base64,${pixel}`},
    ],bindings:[{role:'agent',nodeId:'codex',iconId:'a-test'}]}});
    assert.equal(icons.body.result.bound,1,JSON.stringify(icons.body));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="6"/></svg>';
    const profile = await a.api('/api/config?scope=standalone',{generation:icons.body.generation,display:{general:{window:'all'},backdrop:{enabled:false}},
      appearance:{active:'test-1',versions:[{id:'test-1',profileId:'test-look',revision:1,name:'Test look',settings:{theme:'light'},tokens:{},effect:{name:'test.svg',svg,lightSvg:svg.replace('r="6"','r="3"')}}]}});
    assert.equal(profile.status,200,JSON.stringify(profile.body));
    const scopes=['embedded','standalone'];
    const expected=await Promise.all(scopes.map(async scope=>portable((await a.api(`/api/config?scope=${scope}`)).body)));
    async function compareBackup() {
      const actual=await Promise.all(scopes.map(async scope=>portable((await b.api(`/api/config?scope=${scope}`)).body)));
      assert.deepEqual(actual,expected);
      for (const icon of actual[0].icons) {
        const key=await b.page.locator('meta[name="vane-api"]').getAttribute('content');
        const result=await b.page.request.get(`${origins[1]}/api/icon-image?digest=${icon.digest}&key=${encodeURIComponent(key)}`);
        assert.ok(result.ok());
        assert.deepEqual(await result.body(),Buffer.from(pixel,'base64'));
      }
    }
    await a.connect();
    assert.equal(await a.button('预览同步').count(),0);
    await a.button('立即同步').click();
    await a.button('确认').waitFor();
    await a.settings.getByText(/同时上传时可能互相覆盖/).waitFor();
    assert.equal(await a.button('立即同步').isVisible(),false);
    await a.button('取消').click();
    await a.button('立即同步').click();
    await a.button('确认').click();
    await a.outcome('已上传本机配置。');
    assert.match(await a.settings.locator('[data-sync-result]').textContent(), /2 张图标 · 1 条绑定/);
    await b.connect();
    await b.button('立即同步').click();
    await b.settings.getByText(/本机只有默认设置/).waitFor();
    assert.equal(await b.settings.getByRole('radio',{name:'上传本机',exact:true}).isVisible(),false);
    await b.button('取消').click();
    await b.button('从服务器恢复').click();
    await b.page.route('**/api/config?*',route=>route.request().method()==='GET'?route.fulfill({status:503,body:'{}'}):route.continue());
    await b.button('确认').click();
    await b.outcome('已从服务器恢复到本机。页面暂时无法读回，可重试读取。');
    await b.page.unroute('**/api/config?*');
    await b.button('读取已恢复设置').click();
    await b.outcome('已读取保存的设置。');
    await compareBackup();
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
    const file = b.settings.locator('[data-restore-file]');
    await file.setInputFiles({name:'vane.zip',mimeType:'application/zip',buffer:backup});
    const restore = b.settings.getByRole('dialog').filter({hasText:'恢复 Vane 设置'});
    await restore.waitFor();
    assert.equal((await b.api('/api/config?scope=embedded')).body.icons.length,0);
    await restore.getByRole('button',{name:'应用',exact:true}).click();
    await b.settings.locator('.ui-notification').getByText('已恢复并读回设置。',{exact:true}).waitFor();
    await b.page.reload();
    await compareBackup();
    await b.page.getByRole('button',{name:'设置',exact:true}).click();
    await b.tab('备份同步');
    await b.button('重新连接').click();
    await b.outcome('连接成功。');
    const beforeDraft = (await b.api('/api/config?scope=embedded')).body;
    assert.equal((await b.api('/api/config?scope=embedded',{generation:beforeDraft.generation,display:{general:{window:'1'}}})).status,200);
    await b.tab('常规');
    await b.settings.getByRole('button',{name:/^副屏默认时间范围/}).click();
    await b.settings.getByRole('option',{name:'今天',exact:true}).click();
    await b.tab('备份同步');
    await b.button('从服务器恢复').click();
    await b.settings.getByText('本机有未保存的编辑。',{exact:false}).waitFor();
    await b.button('确认').click();
    await b.outcome('已从服务器恢复到本机。当前草稿已保留。可在这里读取已保存的设置。');
    await b.button('读取已恢复设置').click();
    const discard = b.settings.getByRole('dialog').filter({hasText:'读取后会放弃此设置页的未保存草稿'});
    await discard.getByRole('button',{name:'应用',exact:true}).click();
    await b.outcome('已读取保存的设置。');
    await b.tab('常规');
    assert.equal(await b.settings.locator('[name="standalonePeriod"]').inputValue(),'all');
    await compareBackup();
    assert.deepEqual(errors,[]);
    console.log('Chromium: first restore, readback retry, ZIP to blank profile, both scopes, original icons and effects');
  } finally {
    await browser.close();
  }
}

run().catch(error=>{ console.error(error); process.exitCode=1; });
