const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core'),
  assert = require('node:assert/strict');
async function test(engine) {
  const fx = await require('./serve-fixture.cjs')();
  const b = await engine.launch();
  try {
    const p = await b.newPage();
    let errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push(new URL(r.url()).pathname);
    });
    await p.goto(fx.url);
    await p.waitForFunction(() => !document.documentElement.hasAttribute('data-starting'));
    await p.waitForFunction(() => typeof vaneFrog !== 'undefined');
    const rows = await p.evaluate(async () => {
      const ids = [...vaneFrog.actions.keys()],
        counts = [48, 48, 64, 32],
        exits = [
          [0, 8, 14, 21, 27, 34, 40],
          [0, 24],
          [0, 8, 16, 24, 32, 40, 48, 56],
          [0, 16, 24],
        ];
      const data = [];
      const elements = [];
      const wait = () => new Promise((r) => setTimeout(r, 8));
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++)
          if (i !== j)
            for (const a of exits[i]) {
              const parent = document.createElement('div'),
                img = document.createElement('img');
              parent.append(img);
              const frog = vaneFrog.create(img),
                c = parent.querySelector('canvas'),
                paint = (k, t) => frog.paint(ids[k], 'idle', t, false, t);
              for (let k = 0; k < 150 && c.hidden; k++) {
                paint(i, 0);
                await wait();
              }
              if (c.hidden) throw Error('load');
              if (i === 3) paint(i, 601);
              paint(i, (((counts[i] + a - 0.5) % counts[i]) * vaneFrog.duration(ids[i])) / counts[i]);
              const tag = (i + j === 2 ? 'side-' + i + '-' + a : 'route-' + i + '-' + a + '-' + j) + '-';
              let frames = 0;
              for (let k = 0; k < 200; k++) {
                paint(j, 16);
                const f = c.dataset.frame;
                if (f.startsWith(tag)) frames++;
                else if (f.startsWith(j + '-') && !frog.crossing) break;
                else if (f.startsWith(i + '-')) await wait();
                else throw Error(f + ' ' + tag);
              }
              if (!frames || frog.crossing || !c.dataset.frame.startsWith(j + '-'))
                throw Error('incomplete ' + tag);
              data.push([i, j, a, frames]);
              elements.push(new WeakRef(c));
              frog.remove();
              if (c.width || c.height || c.parentNode) throw Error('release');
              await wait();
            }
      window.testElements = elements;
      return data;
    });
    assert.equal(rows.length, 60);
    let retained = null;
    if (engine === chromium) {
      const session = await p.context().newCDPSession(p);
      await session.send('HeapProfiler.collectGarbage');
      retained = await p.evaluate(() => testElements.filter((r) => r.deref()).length);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ engine: engine.name(), retained, rows }));
  } finally {
    await b.close();
    fx.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await test(engine);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
