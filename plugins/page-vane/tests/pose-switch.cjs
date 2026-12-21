const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core'),
  assert = require('node:assert/strict');
const serve = require('./serve-fixture.cjs');
async function run(engine) {
  const b = await engine.launch(),
    fx = await serve([]);
  try {
    for (const kind of ['frog', 'classic', 'spirit', 'paper', 'avengers']) {
      const p = await b.newPage({
          viewport: { width: 1100, height: 850 },
          colorScheme: engine === webkit ? 'light' : 'dark',
        }),
        errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('response', (r) => {
        if (r.status() >= 400) errors.push(new URL(r.url()).pathname);
      });
      p.setDefaultTimeout(9000);
      await p.goto(fx.url);
      await p.waitForFunction(() => !document.documentElement.hasAttribute('data-starting'));
      await p.click('#vane-settings-button');
      await p.click('[data-tab=appearance]');
      await p.click('button[data-category=bird]');
      await p.click(`[data-look-id=${kind}]`);
      await p.click('[data-pose-view=rules]');
      await p.waitForSelector('[data-switch-mode=complete]');
      await p.waitForTimeout(350);
      await p.evaluate(() => {
        const f = vaneBirdMotion.paint;
        vaneBirdMotion.paint = (...a) => {
          window.paintStep = (ms, energy) => f(ms, false, energy, a[3], a[4]);
        };
      });
      await p.waitForFunction(() => !!window.paintStep);
      const report = await p.evaluate(async (kind) => {
        const wait = () => new Promise((r) => setTimeout(r, 6)),
          m = vaneBirdMotion,
          ids = [...m.library[kind].actions.keys()],
          g = m.previewGate;
        const check = (val, msg) => {
          if (!val)
            throw Error(JSON.stringify([msg, kind, g.id, g.turns, g.phase, g.pending, mode, src, dst, speed]));
        };
        let mode, src, dst, speed;
        const seen = [],
          step = async (ms = 53) => {
            paintStep(ms, 0.98);
            if (['frog', 'avengers'].includes(kind) && !g.settled) await wait();
          };
        const until = async (fn) => {
          for (let i = 0; i < 360; i++) {
            if (fn()) return;
            await step();
          }
          check(false, 'timeout');
        };
        // Feed a deterministic action stream into the normal preview. Keep its player,
        // transition renderer and switching policy intact, without changing the board.
        let want;
        const send = m.test.bind(m);
        m.test = () =>
          send(
            undefined,
            { [kind]: { speed, switchMode: mode, transition: speed, autonomy: false } },
            null,
            undefined,
            want,
          );
        for (mode of ['complete', 'natural', 'instant'])
          for (speed of [0.25, 1, 3])
            for (src of ids)
              for (dst of ids)
                if (src !== dst) {
                  want = src;
                  m.follow();
                  g.clear();
                  m.test();
                  await until(() => g.id === src && g.settled);
                  await until(() => g.turns >= 0.313);
                  const turn = g.turns;
                  want = dst;
                  m.test();
                  let last, phase;
                  for (let n = 0; n < 520 && g.id === src; n++) {
                    last = g.turns;
                    phase = g.phase;
                    await step(n % 3 === 0 ? 118 : 51);
                  }
                  check(g.id === dst, 'not switched');
                  check(mode !== 'complete' || last >= 0.999999, 'cut short');
                  check(mode !== 'instant' || last === turn, 'late');
                  if (mode !== 'instant')
                    check(
                      vanePlayback.exits[kind][src].some(
                        (x) => Math.min(Math.abs(phase - x), 1 - Math.abs(phase - x)) < 0.00001,
                      ),
                      'missed exit',
                    );
                  await until(() => g.id === dst && g.settled);
                  seen.push([mode, speed, src, dst, +last.toFixed(4), +phase.toFixed(4)]);
                }
        // Redirect, cancel, change speed and cross the cycle boundary from a late entry.
        mode = 'complete';
        speed = 1;
        want = ids[0];
        m.follow();
        g.clear();
        m.test();
        await until(() => g.settled && g.id === ids[0]);
        await until(() => g.turns >= 0.23);
        want = ids[1];
        m.test();
        await step();
        check(g.pending === ids[1], 'pending');
        want = ids[0];
        m.test();
        await step();
        check(!g.pending && g.turns > 0.23, 'cancel');
        want = ids[2];
        m.test();
        await step();
        speed = 3;
        want = ids[3];
        m.test();
        await step();
        check(g.pending === ids[3], 'replace');
        const still = g.turns;
        await step(0);
        check(g.turns === still, 'pause');
        await until(() => g.id === ids[3]);
        want = ids[1];
        m.test();
        await step();
        check(g.id === ids[3] && g.pending === ids[1], 'crossing');
        await until(() => g.id === ids[1]);
        return seen;
      }, kind);
      assert.equal(report.length, 108);
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ engine: engine.name(), kind, rows: report }));
      await p.close();
    }
  } finally {
    fx.stop();
    await b.close();
  }
}
(async () => {
  for (const e of [chromium, webkit]) await run(e);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
