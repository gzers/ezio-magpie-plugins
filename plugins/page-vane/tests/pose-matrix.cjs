const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core'),
  fs = require('fs'),
  assert = require('assert/strict');
const gallery = process.argv[2] === 'record';
async function run(engine, kind) {
  const fx = await require('./serve-fixture.cjs')();
  const b = await engine.launch();
  const name = engine.name();
  try {
    const p = await b.newPage({ viewport: { width: 1100, height: 850 }, deviceScaleFactor: gallery ? 2 : 1 }),
      errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push(new URL(r.url()).pathname);
    });
    p.setDefaultTimeout(7000);
    await p.goto(fx.url);
    await p.waitForFunction(() => !document.documentElement.hasAttribute('data-starting'));
    await p.click('#vane-settings-button');
    await p.click('[data-tab=appearance]');
    await p.click('button[data-category=bird]');
    await p.click(`[data-look-id=${kind}]`);
    await p.waitForSelector('.combo-stage [data-action]');
    await p.waitForTimeout(470);
    await p.evaluate(() => {
      const f = vaneBirdMotion.paint;
      vaneBirdMotion.paint = (...args) => {
        window.tick = (ms) => f(ms, false, 0.68, args[3], args[4]);
      };
    });
    await p.waitForFunction(() => !!window.tick);
    const info = await p.evaluate(async (kind) => {
      const wait = () => new Promise((r) => setTimeout(r, 6)),
        nodes = [...document.querySelectorAll('.figure-stills button')],
        e = document.querySelector('.combo-stage [data-action]'),
        frog = kind === 'frog';
      const ids = nodes.map((btn) => btn.dataset.shortcut || btn.dataset.still),
        choose = (i) => nodes[i].click();
      const frame = () => e.dataset.frame,
        mark = () => (frog ? frame() : e.dataset.form),
        during = () => (frog ? /^(side|route)-/.test(frame()) : mark() === 'changing'),
        ready = (i) =>
          e.dataset.action === ids[i] &&
          (frog ? frame().startsWith(i + '-') && +frame().split('-')[1] < [56, 56, 72, 40][i] : mark() === ids[i]);
      const check = (v, m) => {
        if (!v) throw Error(m + ' ' + JSON.stringify([ids, mark(), e.dataset.action]));
      };
      // Yield at the midpoint so the incoming image can finish decoding between simulated frames.
      let frames = 0;
      const step = async (ms) => {
        while (ms > 0.001) {
          const d = Math.min(1000 / 60, ms);
          tick(d);
          ms -= d;
          if (frog) {
            check(during() || +frame().split('-')[1] >= 8, 'legacy');
            if (!during() && !ready(ids.indexOf(e.dataset.action))) await wait();
          } else {
            if (kind === 'avengers' && during() && (++frames % 4 === 0 || +frame() === 130)) await wait();
            if (kind === 'spirit' && e.dataset.form === 'changing' && window.noLight)
              check(e.querySelector('[data-form=flame]').style.display === 'none', 'flame');
            check(!/NaN|Infinity/.test(e.innerHTML), 'invalid');
          }
        }
      };
      async function finish(i) {
        for (let n = 0; n < 330; n++) {
          await step(16.667);
          if (ready(i)) return n;
        }
        check(false, 'unsettled ' + i);
      }
      async function start(i, j, seed) {
        window.noLight = false;
        choose(i);
        await finish(i);
        await step(seed);
        check(ready(i), 'source');
        window.noLight = i !== 0 && j !== 0;
        choose(j);
      }
      const rates = Array.from(document.querySelectorAll('.form-timing [type=range]'));
      const speed = (r) => {
        rates[1].value = r;
        rates[1].dispatchEvent(new Event('input'));
      };
      const r = e.getBoundingClientRect();
      window.test = { start, ready, step, finish, mark, during, choose, speed, check, ids };
      return {
        ids,
        clip: {
          x: Math.round(r.x + r.width / 2 - 92),
          y: Math.round(r.y + r.height / 2 - 92),
          width: 184,
          height: 184,
        },
      };
    }, kind);
    assert.equal(info.ids.length, 4);
    let rows = [];
    for (const [i, j] of [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [0, 2],
      [2, 1],
      [1, 3],
      [3, 2],
      [2, 0],
      [0, 3],
      [3, 1],
      [1, 0],
    ]) {
      const key = kind + i + j;
      if (gallery) {
        if (fs.existsSync(`frames/${key}-31.png`)) continue;
        await p.evaluate(async ([i, j]) => await test.start(i, j, 410 + 214 * j + 37 * i), [i, j]);
        for (let n = 0; n < 32; n++) {
          if (n) await p.evaluate(async () => test.step(1000 / 24));
          await p.screenshot({ path: `frames/${key}-${n}.png`, clip: info.clip });
        }
        assert(await p.evaluate((j) => test.ready(j), j), key + ' end');
        console.log('captured', key);
        continue;
      }
      rows.push(
        await p.evaluate(
          async ([i, j]) => {
            const { start, ready, step, finish, mark, during, choose, speed, check, ids } = test;
            let probes = [];
            for (const rate of [0.25, 1, 3]) {
              speed(rate);
              await start(i, j, 200 + 350 * j + 123 * i);
              let frames = 0,
                t = 0;
              for (; t < 350; t++) {
                await step(16.666);
                if (during()) frames++;
                if (ready(j)) break;
              }
              check(ready(j) && frames > 4, 'no route ' + i + j + ' ' + rate);
              probes.push([rate, t, frames]);
              for (const dest of [
                i,
                0 + 1 + 2 + 3 - i - j > 3
                  ? [0, 1, 2, 3].find((k) => k !== i && k !== j)
                  : [3, 2, 1, 0].find((k) => k !== i && k !== j),
              ]) {
                await start(i, j, 700 + 231 * i);
                for (let n = 0; n < 175 && !during(); n++) await step(16);
                check(during(), 'missing transition');
                await step((dest === i ? 105 : 280) / rate);
                check(during(), 'interruption window');
                window.noLight = false;
                const paused = mark();
                tick(0);
                check(mark() === paused, 'zero dt');
                choose(dest);
                await finish(dest);
                check(ready(dest), 'redirect');
              }
            }
            return [ids[i], ids[j], probes];
          },
          [i, j],
        ),
      );
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ name, kind, rows }));
  } finally {
    await b.close();
    fx.stop();
  }
}
(async () => {
  for (const engine of gallery ? [chromium] : [chromium, webkit])
    for (const k of ['paper', 'spirit', 'classic', 'frog', 'avengers']) {
      if (process.argv[3] && process.argv[3] !== k) continue;
      try {
        await run(engine, k);
      } catch (e) {
        console.error(engine.name(), k, e);
        process.exitCode = 1;
      }
    }
})();
