const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
const figures = {
  classic: { idle: 'fold', live: 'glide', success: 'blossom', other: 'descend' },
  spirit: { idle: 'flame', live: 'glide', success: 'lotus', other: 'plume' },
  paper: { idle: 'sheet', live: 'glide', success: 'plane', other: 'boat' },
  frog: { idle: 'frog-rest', live: 'frog-laugh', success: 'frog', other: 'frog-guard' },
  avengers: { idle: 'assemble', live: 'fantastic', success: 'mutant', other: 'doom' },
};
async function verify(engine) {
  const fx = await serve([]);
  try {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, colorScheme: 'dark' });
      const content = await (await fetch(fx.url)).text();
      const key = /<meta name="vane-api" content="([^"]+)"/.exec(content)[1];
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      const endpoint = fx.url + 'api/config?scope=standalone';
      const headers = { 'X-Vane-Key': key, 'Content-Type': 'application/json' };
      const rows = [];
      let id = 7100;
      for (const [bird, actions] of Object.entries(figures)) {
        const start = await (await fetch(endpoint, { headers })).json();
        const profile = `active-${bird}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            generation: start.generation,
            appearance: {
              active: `${profile}:1`,
              versions: [
                {
                  id: `${profile}:1`,
                  profileId: profile,
                  name: profile,
                  revision: 1,
                  settings: {},
                  tokens: {},
                  bird,
                  poseBindings: { [bird]: { speed: 2, autonomy: false } },
                },
              ],
            },
          }),
        });
        assert.ok(res.ok, await res.clone().text());
        await page.goto(fx.url);
        await page.waitForFunction(() => document.querySelector('#chart').dataset.mood === 'idle');
        const a = {
          id: (++id).toString(36),
          route_id: id,
          time: new Date().toISOString(),
          agent: 'codex',
          provider: 'brook',
          model: 'fixture/model',
          attempt: 1,
        };
        const b = { ...a, id: (++id).toString(36), route_id: id, provider: 'lake' };
        const look = async (phase, action) => {
          await page.waitForFunction(
            ([s, k]) => !!document.querySelector(`#gateway [data-pose-state="${s}"][data-action="${k}"]`),
            [phase, action],
            { timeout: 6500 },
          );
          rows.push({ bird, phase, action });
        };
        const send = (partial, route = a) => fx.fake.publish([{ ...route, ...partial }]);
        await look('idle', actions.idle);
        send({ phase: 'started', provider: undefined, attempt: 0 });
        await look('arrival', actions.live);
        send({ phase: 'attempt' });
        await look('dispatch', actions.live);
        send({ phase: 'attempt_done', status: 429 });
        await page.waitForFunction(() => document.querySelector('#live-state').textContent.includes('待结果'));
        await look('dispatch', actions.live);
        send({ phase: 'attempt', attempt: 2, provider: 'lake' });
        await look('retry', actions.live);
        send({ phase: 'responding', attempt: 2, provider: 'lake', ttft_ms: 400 });
        await look('output', actions.live);
        send({ phase: 'attempt' }, b);
        await look('output', actions.live);
        send({ phase: 'done', status: 200 }, b);
        await page.waitForFunction(() => activityRows.size === 1 && requestScope.summary === '完成 1');
        await page.waitForTimeout(360);
        assert.equal(await page.evaluate(() => Boolean(requestScope.pending || requestScope.result)), false);
        await look('output', actions.live);
        send({ phase: 'done', status: 200, attempt: 2, provider: 'lake' });
        await look('success', actions.success);
        b.id = (++id).toString(36);
        b.route_id = id;
        send({ phase: 'attempt', attempt: 1 }, b);
        await look('dispatch', actions.live);
        send({ phase: 'done', status: 502 }, b);
        await look('failure', actions.other);
        for (const [phase, status, signal] of [
          ['done', 499, 'cancel'],
          ['dropped', 0, 'dropped'],
        ]) {
          const route = { ...b, id: (++id).toString(36), route_id: id };
          send({ phase: 'attempt' }, route);
          await look('dispatch', actions.live);
          send({ phase, status }, route);
          if (signal === 'dropped') {
            await page.waitForFunction(() => requestScope.summary === '待核对 1');
            assert.equal(await page.evaluate(() => Boolean(requestScope.pending || requestScope.result)), false);
            await look('idle', actions.idle);
          } else await look(signal, actions.other);
        }
        await page.waitForFunction(() => Number(document.querySelector('#live-metric-value').textContent) === 0);
      }
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ engine: engine.name(), cases: rows.length, rows }));
    } finally {
      await browser.close();
    }
  } finally {
    fx.stop();
  }
}
(async () => {
  await verify(chromium);
  await verify(webkit);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
