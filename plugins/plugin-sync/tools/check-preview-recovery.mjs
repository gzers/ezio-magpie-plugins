// Run only against a clean, account-free Magpie Web test profile.
import assert from 'node:assert/strict';
export async function checkPreviewRecovery(page, frame) {
  let previews = 0, submissions = 0;
  await page.route('**/api/status', async route => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, connected: true } });
  });
  await page.route('**/api/preview', route => route.fulfill({ json: {
    id: 'fixture-' + (++previews), restore: false, rows: [],
    items: [{ package: 'fixture', name: 'Fixture', resources: [
      { id:'aaa', name:'A', sourceIds:[] }, { id:'bbb', name:'B', sourceIds:[] },
    ], sources: [] }], rules: { selected:['aaa','bbb'], directions:{}, files:{} }, available:['aaa','bbb'],
  }}));
  await page.route('**/api/apply', route => {
    submissions++;
    return route.fulfill({ status:403, json:{ code:'page-expired', error:'Expired' } });
  });
  await frame.locator('#preview').click();
  await frame.locator('[data-pick=bbb]').uncheck();
  await frame.locator('[data-direction=aaa]').selectOption('pull',{ force:true });
  await frame.locator('#apply').click();
  await frame.getByRole('button',{name:'重新预览',exact:true}).click();
  await frame.getByText(/已重新读取差异/).waitFor();
  assert.equal(await frame.locator('[data-pick=bbb]').isChecked(),false);
  assert.equal(await frame.locator('[data-direction=aaa]').inputValue(),'pull');
  assert.equal(await frame.locator('body').evaluate(el=>el.ownerDocument.defaultView.name),'');
  assert.equal(previews,2);
  assert.equal(submissions,1);
}
