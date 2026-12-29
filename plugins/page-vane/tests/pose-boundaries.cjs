// Exercise exact sprite boundaries, the animation clock and the real fallback
// with a controlled time series on the packaged route (no production data).
'use strict';
const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const serve = require('./serve-fixture.cjs');
async function verify(engine) {
  const fixture = await serve([]),
    browser = await engine.launch(),
    errors = [],
    blocked = [];
  try {
    const name = engine.name();
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(fixture.url);
    await page.waitForFunction(
      () => typeof vaneFrog !== 'undefined' && typeof vanePlayback !== 'undefined' && typeof state !== 'undefined'
    );
    // A single still paint must survive a cold load, even if the requested
    // emblem changed before the first image decoded. No frame clock is running.
    const emblems = await page.evaluate(async () => {
      const ids = [...vaneAvengers.actions.keys()];
      const parent = document.createElement('div'), poster = new Image();
      parent.append(poster);
      const player = vaneAvengers.create(poster), canvas = parent.querySelector('canvas');
      player.paint('assemble', 'idle', 0, true);
      player.paint('doom', 'failure', 0, true);
      await Promise.all(ids.map((id) => vaneEmblems.load(id).ready));
      const first = player.action;
      const expected = vaneEmblems.surface(canvas.width);
      for (const id of ids) {
        const image = new Image();
        image.src = vaneEmblems.poster(id);
        await image.decode();
        if (!image.naturalWidth || image.naturalWidth !== image.naturalHeight) throw Error(id + ' dimensions');
        expected.clearRect(-100, -100, 200, 200);
        expected.drawImage(image, -100, -100, 200, 200);
        player.paint(id, 'idle', 0, true);
        if (canvas.hidden || canvas.toDataURL() !== expected.canvas.toDataURL()) throw Error(id + ' poster mismatch');
        player.paint(id, 'idle', 350, false);
        if (canvas.toDataURL() === expected.canvas.toDataURL()) throw Error(id + ' missing effect');
      }
      player.remove();
      return { first, released: !canvas.width && !canvas.parentNode, count: ids.length };
    });
    assert.deepEqual(emblems, { first: 'doom', released: true, count: 4 });
    const observations = await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const ids = [...vaneFrog.actions.keys()],
        counts = [48, 48, 64, 32];
      const rows = [];
      const cases = [
        [1, 24, 2],
        [3, 16, 2],
        [3, 24, 2],
        [0, 34, 2],
        [2, 32, 0],
        [1, 24, 0],
        [1, 24, 3],
        [3, 16, 0],
        [3, 16, 1],
        [3, 24, 0],
        [3, 24, 1],
      ];
      const images = new Map();
      for (const [i, n, j] of cases) {
        const files = [
          'act-' + i + '.webp?v=12',
          'act-' + j + '.webp?v=12',
          i + j === 2 ? 'side-' + i + '-' + n + '.webp?v=1' : 'route-' + i + '-' + n + '-' + j + '.webp?v=2',
        ];
        for (const file of files) {
          if (images.has(file)) continue;
          const image = new Image();
          image.src = 'figures/acting/' + file;
          await image.decode();
          if (!image.naturalWidth) throw Error('asset not decodable');
          images.set(file, image);
        }
        for (const position of ['halfBefore', 'previousNumber', 'exact', 'nextNumber']) {
          const parent = document.createElement('div'),
            poster = document.createElement('img');
          parent.append(poster);
          const player = vaneFrog.create(poster),
            canvas = parent.querySelector('canvas');
          const paint = (k, t) => player.paint(ids[k], k === i ? 'idle' : 'output', t, false, t);
          for (let step = 0; step < 100 && canvas.hidden; step++) {
            paint(i, 0);
            await wait(4);
          }
          if (canvas.hidden) throw Error('initial image');
          if (i === 3) paint(i, 601);
          const ms = vaneFrog.duration(ids[i]),
            count = counts[i];
          const a = new Float64Array([(ms * n) / count]);
          const bits = new BigUint64Array(a.buffer);
          if (position === 'previousNumber') bits[0] -= 1n;
          if (position === 'nextNumber') bits[0] += 1n;
          if (position === 'halfBefore') a[0] = (ms * (n - 0.5)) / count;
          paint(i, a[0]);
          const begin = player.phase * count,
            tag = canvas.dataset.frame;
          let changed = false,
            landedAt = null;
          for (let step = 1; step <= 300; step++) {
            paint(j, 16);
            changed ||= tag !== canvas.dataset.frame;
            if (step <= 3 || step % 30 === 0) await wait(4);
            if (!player.crossing && canvas.dataset.frame.startsWith(j + '-')) {
              landedAt = step;
              break;
            }
          }
          const finish = canvas.dataset.frame;
          rows.push({
            i,
            n,
            j,
            position,
            begin,
            step16: begin + (16 * (n - begin)) / 220,
            changed,
            tag,
            finish,
            landedAt,
            crossing: !!player.crossing,
            sourceFrameIfCrossing: player.crossing ? player.phase * count : null,
          });
          player.remove();
        }
      }
      return { decoded: images.size, rows };
    });

    assert.equal(observations.rows.length, 44);
    for (const row of observations.rows) {
      assert(row.landedAt && !row.crossing && row.changed && row.finish.startsWith(row.j + '-'), JSON.stringify(row));
    }
    const rows = await page.evaluate(async () => {
      const delay = (ms) => new Promise((r) => setTimeout(r, ms));
      const live = [];
      for (const file of [
        'act-1.webp?v=12',
        'act-2.webp?v=12',
        'act-3.webp?v=12',
        'route-1-24-2.webp?v=2',
        'route-3-16-2.webp?v=2',
      ]) {
        const img = new Image();
        img.src = 'figures/acting/' + file;
        await img.decode();
        live.push(img);
      }
      const data = [];
      for (const [idle, count, ms, times] of [
        ['frog-rest', 48, 3680, [16, 17, 15]],
        ['frog-guard', 32, 2400, [14, 16, 15]],
      ]) {
        for (const mode of ['natural', 'complete'])
          for (const steps of [times, [16.7]]) {
            const parent = document.createElement('div'),
              img = document.createElement('img');
            parent.append(img);
            const player = vaneFrog.create(img),
              canvas = parent.querySelector('canvas');
            const gate = vanePlayback.gate(),
              slot = { kind: 'frog', rules: { switchMode: mode }, joint: { player }, track: { current: null }, gate };
            function advance(request, dt) {
              gate.select(slot, request ? 'frog-laugh' : idle, request ? 'output' : 'idle', false, false);
              player.paint(gate.id, gate.key, Math.min(dt, gate.limit), false, dt);
              gate.observe(slot, false);
            }
            for (let t = 0; t < 100 && canvas.hidden; t++) {
              advance(false, 0);
              await delay(4);
            }
            if (canvas.hidden) throw Error('initial image');
            if (idle === 'frog-guard') for (let t = 0; t < 30; t++) advance(false, 20);
            if (!gate.settled) throw Error('intro');
            // For complete mode, finish the first cycle in 128 equal, exact steps.
            if (mode === 'complete') for (let t = 0; t < 128; t++) advance(false, ms / 128);
            const prior = gate.turns;
            let at,
              targetStep,
              fromFrame,
              endFrame,
              landed = null,
              firstTag;
            for (let t = 0; t < 600; t++) {
              const request = gate.turns >= prior + 0.12 || at != null;
              if (request && at == null) at = gate.turns;
              advance(request, steps[t % steps.length]);
              if (gate.id === 'frog-laugh') {
                if (targetStep == null) {
                  targetStep = t;
                  fromFrame = player.phase * count;
                  firstTag = canvas.dataset.frame;
                }
                if (gate.settled) {
                  landed = t - targetStep;
                  break;
                }
                if (t - targetStep >= 300) {
                  endFrame = player.phase * count;
                  break;
                }
                if (t - targetStep <= 3 || t % 30 === 0) await delay(4);
              }
            }
            data.push({
              idle,
              mode,
              steps,
              prior,
              at,
              targetStep,
              fromFrame,
              firstTag,
              landed,
              endFrame,
              lastTag: canvas.dataset.frame,
              settled: gate.settled,
            });
            player.remove();
          }
      }
      return data;
    });

    assert.equal(rows.length, 8);
    for (const row of rows)
      assert(row.settled && row.landed != null && row.lastTag.startsWith('2-'), JSON.stringify(row));
    // Use a fresh page so the successful checks above cannot satisfy a missing strip from cache.
    await page.reload();
    await page.route('**/figures/acting/route-1-*-2.webp*', (route) => {
      blocked.push(new URL(route.request().url()).pathname.split('/').pop());
      return route.abort();
    });
    await page.waitForFunction(
      () => typeof vanePoseReview !== 'undefined' && !document.documentElement.hasAttribute('data-starting')
    );
    const data = await page.evaluate(async () => {
      const play = (kind, busy, scope, primary, all = false) => {
        const rules = { frequency: 'high' };
        if (busy !== null) rules.busyActions = busy;
        const actions = [...vaneBirdMotion.library[kind].actions.keys()];
        if (all) rules.idleActions = actions;
        const track = vanePlayback.create(),
          gate = { id: vaneBirdMotion.action(kind, rules, primary), turns: 0 };
        const slot = { kind, rules, gate, track };
        const ids = [gate.id];
        const prior = state.inspect;
        state.inspect = scope;
        try {
          track.route(slot, primary, true);
          for (let i = 0; i < 3; i++) {
            track.tick(slot, 16, 16000, false);
            if (track.current?.autonomous) {
              ids.push(track.current.id);
              gate.turns = 1;
              track.tick(slot, 16, 0, false);
              gate.turns = 0;
            }
          }
        } finally {
          state.inspect = prior;
        }
        return new Set(ids).size;
      };
      const cases = Object.keys(vaneBirdMotion.library).map((kind) => ({
        kind,
        idle: play(kind, false, 'overview', 'idle', true),
        quiet: play(kind, false, 'overview', 'output'),
        legacy: play(kind, null, 'overview', 'output'),
        enabled: play(kind, true, 'overview', 'output'),
        selected: play(kind, true, 'record', 'output'),
      }));
      const parent = document.createElement('div'),
        poster = document.createElement('img');
      parent.append(poster);
      const player = vaneFrog.create(poster),
        canvas = parent.querySelector('canvas');
      const wait = () => new Promise((r) => setTimeout(r, 8));
      for (let i = 0; i < 160 && canvas.hidden; i++) {
        player.paint('frog-rest', 'idle', 0, false, 0);
        await wait();
      }
      if (canvas.hidden) throw Error('starting strip missing');
      player.paint('frog-rest', 'idle', 1840 - 1e-10, false, 1840 - 1e-10);
      const before = player.phase;
      for (let i = 0; i < 10; i++) player.paint('frog-rest', 'idle', 0, false, 0);
      const paused = player.phase;
      for (let i = 0; i < 200; i++) {
        player.paint('frog-laugh', 'output', 16, false, 16);
        if (!player.crossing && canvas.dataset.frame?.startsWith('2-')) break;
        await wait();
      }
      const target = canvas.dataset.frame,
        settled = !player.crossing && target.startsWith('2-');
      player.remove();
      return {
        cases,
        before,
        paused,
        target,
        settled,
        released: !canvas.width && !canvas.height && !canvas.parentNode,
      };
    });
    assert.equal(data.cases.length, 5);
    assert.equal(data.before, data.paused);
    for (const c of data.cases) {
      assert.equal(c.idle, 4);
      assert.equal(c.quiet, 1);
      assert.equal(c.selected, 1);
      assert(c.legacy > 1 && c.enabled > 1);
    }
    assert(blocked.length >= 1 && data.settled && data.released);
    assert.deepEqual(errors, []);
    console.log(
      JSON.stringify({ engine: name, boundary: observations.rows, joint: rows, policy: data, blocked: blocked.length })
    );
  } finally {
    await browser.close();
    fixture.stop();
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await verify(engine);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
