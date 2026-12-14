'use strict';
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');

// Run the real animation clock and event reader. Record the last visible
// frame at handoff, independently of when the request counter changes.
async function run(engine) {
  const fx = await serve([]);
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 980, height: 740 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const key = (await (await fetch(fx.url)).text()).match(/name="vane-api" content="([^"]+)"/)[1];
    const headers = { 'X-Vane-Key': key, 'Content-Type': 'application/json' };
    const endpoint = fx.url + 'api/config?scope=standalone';
    const { generation } = await (await fetch(endpoint, { headers })).json();
    const version = {
      id: 'cycle:1',
      profileId: 'cycle',
      name: 'Cycle',
      revision: 1,
      settings: {},
      tokens: {},
      bird: 'frog',
      poseBindings: { frog: { autonomy: false } },
    };
    const saved = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ generation, appearance: { active: version.id, versions: [version] } }),
    });
    assert.ok(saved.ok);
    await page.goto(fx.url);
    await page.waitForFunction(
      () => typeof connection !== 'undefined' && connection === 'online' && vaneBirdMotion.boardGate?.settled,
    );
    await page.evaluate(() => {
      const motion = vaneBirdMotion,
        paint = motion.paint;
      window.departures = [];
      motion.paint = (...args) => {
        const gate = motion.boardGate,
          { id, turns, phase } = gate;
        paint(...args);
        if (id && id !== gate.id) window.departures.push({ from: id, to: gate.id, turns, phase });
      };
    });
    const send = (id, phase, status) =>
      fx.fake.publish([
        {
          id: id.toString(36),
          route_id: id,
          time: new Date().toISOString(),
          agent: 'codex',
          provider: 'brook',
          model: 'fixture/model',
          attempt: 1,
          phase,
          status,
        },
      ]);
    const wait = (active, id, pending, min = 0) =>
      page.waitForFunction(
        ([count, id, next, min]) => {
          const gate = vaneBirdMotion.boardGate;
          return (
            Number(document.querySelector('#live-metric-value').textContent) === count &&
            gate.settled &&
            gate.id === id &&
            (gate.pending || null) === next &&
            gate.turns >= min
          );
        },
        [active, id, pending, min],
        { timeout: 12500 },
      );
    send(8901, 'responding');
    await wait(1, 'frog-rest', 'frog-laugh');
    send(8901, 'done', 200);
    await wait(0, 'frog-rest', 'frog'); // Skip the obsolete busy pose.
    await wait(0, 'frog', null, 0.12);
    send(8902, 'responding');
    await wait(1, 'frog', 'frog-laugh');
    await wait(1, 'frog-laugh', null, 0.31);
    send(8902, 'done', 200);
    await wait(0, 'frog-laugh', 'frog'); // Data already settled, first laugh still playing.
    assert.ok(await page.evaluate(() => vaneBirdMotion.boardGate.turns < 1));
    await wait(0, 'frog', null);
    await wait(0, 'frog-rest', null);
    const events = await page.evaluate(() => window.departures);
    assert.deepEqual(
      events.map((row) => row.to),
      ['frog', 'frog-laugh', 'frog', 'frog-rest'],
    );
    assert.ok(events.every((row) => row.turns >= 1 - 1e-6));
    assert.ok(events[2].phase < 1e-5, 'laugh returns to its side-facing junction');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ engine: engine.name(), events }));
  } finally {
    await browser.close();
    fx.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await run(engine);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
