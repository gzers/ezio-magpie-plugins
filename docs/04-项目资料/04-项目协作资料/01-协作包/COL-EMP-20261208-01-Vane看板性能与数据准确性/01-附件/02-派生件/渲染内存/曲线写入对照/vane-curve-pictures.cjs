'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {setTimeout:delay} = require('node:timers/promises');
const custom = require(path.resolve('plugins/page-vane/tests/soak-effects.cjs'))('fixture-filter');
module.exports = async function pictures({page,fixture,requests,record}) {
  const key=await page.locator('meta[name="vane-api"]').getAttribute('content');
  const headers={'Content-Type':'application/json','X-Vane-Key':key};
  const url=fixture.url+'api/config?scope=standalone';
  for (const theme of ['dark','light']) {
    await page.emulateMedia({colorScheme:theme});
    for (const profile of ['default','builtin-stars',custom.id]) {
      const current=await (await fetch(url,{headers})).json();
      const versions=profile===custom.id && !current.appearance.versions.some(row=>row.id===custom.id) ? [custom]:[];
      const response=await fetch(url,{method:'POST',headers,body:JSON.stringify({generation:current.generation,appearance:{active:profile,versions}})});
      assert.ok(response.ok,await response.text());
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(profile=>document.querySelector('[data-look-list]').value===profile,profile);
      for (const active of [true,false]) {
        fixture.fake.publish(requests.map(row=>({...row,phase:active?'responding':'done',...(active?{}:{status:200})})));
        await page.waitForFunction(count=>document.querySelectorAll('.current-marker').length===count && Number(document.querySelector('#live-metric-value').textContent)===count,active?12:0);
        await page.waitForFunction(()=>document.querySelectorAll('.meter-wire[d]:not([d=""])').length===6);
        await delay(1000);
        const mask=await page.addStyleTag({content:profile==='default'?'.shell,#vane-effect-backdrop{opacity:0!important}':'.shell,.glass-field{opacity:0!important}'});
        const frame=async()=>createHash('sha256').update(await page.screenshot({clip:{x:80,y:180,width:640,height:700}})).digest('hex');
        const first=await frame(); await delay(450); const second=await frame();
        await mask.evaluate(style=>style.remove());
        assert.notEqual(first,second,`${theme} ${profile} ${active} background did not move`);
        assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
        record({theme,profile,active,first,second});
      }
    }
  }
};
