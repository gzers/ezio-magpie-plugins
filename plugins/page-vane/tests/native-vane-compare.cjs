// Run under the isolated Magpie host. The readers use the rendered product UIs.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium, webkit } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const { openNative, readNative, readNativeDayStats } = require('./native-route-reader.cjs');
const { openVane, readVane, readVaneTotals } = require('./vane-route-reader.cjs');

const fixture = JSON.parse(process.env.VANE_HOST_FIXTURE);
const engine = { chromium, webkit }[process.env.VANE_HOST_ENGINE || 'chromium'];
assert.ok(engine, 'Expected chromium or webkit');

async function readJSON(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
  assert.ok(response.ok, `${new URL(url).pathname}: ${response.status}`);
  return response.json();
}

async function until(label, read, ready, timeout = 18000) {
  const end = Date.now() + timeout;
  do {
    const value = await read();
    if (ready(value)) return value;
    await delay(100);
  } while (Date.now() < end);
  throw Error(`Timed out waiting for ${label}`);
}

const book = () => readJSON(`${fixture.gateway}/v1/magpie/usage/requests?period=last:24h&via=through&computer=this&limit=100`);
const traces = () => readJSON(`${fixture.gateway}/v1/magpie/trace?after=0`);
const pick = (object, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(object, key)).map(key => [key, object[key]]));
const usageKeys = ['in', 'out', 'cache_read', 'cache_write', 'cache_unknown', 'reasoning'];

function routeEvidence(route) {
  // A trace can include request content, account IDs and key fingerprints. Only
  // store the synthetic readings needed to compare the two visible pages.
  const seats = [...(route.order || []), ...(route.left || [])];
  return {
    ...pick(route, ['id', 'time', 'agent', 'model', 'provider', 'done', 'status', 'ms', 'ttft', 'firstText',
      'tokens', 'out', 'reasoning', 'flow', 'served', 'swapped', 'estTok', 'contentAt', 'bytes']),
    group: route.group && pick(route.group, ['name', 'routing']),
    prompt: route.prompt && pick(route.prompt, ['tokens', 'counted', 'window', 'turns']),
    order: (route.order || []).map(item => pick(item, ['provider', 'name', 'model'])),
    left: (route.left || []).map(item => pick(item, ['provider', 'name', 'model'])),
    tries: (route.tries || []).map(attempt => {
      const seat = seats.find(item => item.id === attempt.id && item.model === attempt.model);
      return { provider: seat?.provider, ...pick(attempt, ['model', 'wire', 'served', 'swapped', 'done', 'status', 'ms', 'ttft', 'firstText', 'start', 'fail']),
        ...(attempt.net && { net: pick(attempt.net, ['own', 'before', 'pool', 'dns', 'connect', 'tls', 'send', 'wait', 'head']) }) };
    }),
    usage: (route.usage || []).map(item => pick(item, usageKeys)),
  };
}

function bookEvidence(ledger) {
  return { ...pick(ledger, ['calls', 'errors', 'canceled', 'input', 'output', 'cache_read', 'cache_write']),
    rows: ledger.rows.map(row => pick(row, ['route_id', 't', 'agent', 'provider', 'req', 'model', 'wire', 'served',
      'tries', 'handed_on', 'status', 'ms', 'ttft_ms', 'first_text_ms', ...usageKeys])) };
}

const terminal = (id) => until(`terminal trace ${id}`, async () => (await traces()).routes.find(r => r.id === id), value => value?.done);

async function runCase(name) {
  const response = await fetch(`${fixture.control}/case/${name}`, { method: 'POST', signal: AbortSignal.timeout(30000) });
  assert.ok(response.ok, `Fixture ${name}: ${response.status} ${response.ok ? '' : await response.text()}`);
  const result = await response.json();
  assert.ok(Number.isSafeInteger(result.id) && result.id > 0);
  assert.equal(result.requestId, result.id.toString(36));
  return result;
}

async function compareRequests({ observe, evidence }) {
  evidence.initialCalls = (await book()).calls;
  assert.equal(evidence.initialCalls, 0, 'A new isolated profile is required');
  for (const name of ['first', 'fallback']) {
    const { id, model } = await runCase(name);
    const route = await terminal(id);
    assert.equal(route.model, model);
    await observe(name, 'terminal', route);
  }
  const stream = await runCase('stream');
  try {
    const current = await until('a streaming trace', async () => (await traces()).routes.find(r => r.id === stream.id),
      route => route && !route.done && route.contentAt > 0);
    await observe('stream', 'live', current);
  } finally {
    const finished = await runCase('release');
    assert.equal(finished.id, stream.id, 'The client kept the same request open');
  }
  await observe('stream', 'terminal', await terminal(stream.id));
}

function timeMatches(display, ms, native = false) {
  if (!ms) { assert.ok(!display || /^(—|未记录)$/.test(display), `Unexpected time ${display}`); return; }
  const match = /^(\d+(?:\.\d+)?)\s*(ms|毫秒|s|秒)$/i.exec(display || '');
  assert.ok(match, `Missing time ${ms} ms in ${display}`);
  const seconds = ['s', '秒'].includes(match[2]);
  const displayedMs = Number(match[1]) * (seconds ? 1000 : 1);
  const precision = seconds ? (native ? (ms < 10000 ? 100 : 1000) : 10) : 1;
  assert.ok(Math.abs(displayedMs - ms) <= precision / 2 + 1e-6, `${display} vs ${ms} ms`);
}

function checkVane(view, observation) {
  const { route, phase, ledger, active } = observation;
  assert.equal(view.id, route.id.toString(36));
  assert.equal(view.coverage, '含近期轨迹');
  assert.equal(view.model['客户端请求'], route.model);
  // A node's compact related-request row can hide the model column. Its opened
  // model chain above must always expose the full client-requested model.
  if (view.row.model !== null) assert.equal(view.row.model, route.model);
  assert.match(view.row.route, /Codex/);
  assert.ok(view.row.route.includes(route.tries.at(-1).provider));
  assert.ok(view.context.includes(`${route.prompt.tokens} Token`));
  assert.ok(view.context.includes(route.prompt.counted ? '总量已计数' : '总量为估算'));
  assert.equal(view.candidates.length, route.order.length);
  assert.deepEqual(view.excluded, []);
  for (const [index, seat] of route.order.entries()) {
    assert.ok(view.candidates[index].includes(seat.name || seat.provider));
    assert.ok(view.candidates[index].includes(seat.model));
  }
  assert.equal(view.attempts.length, route.tries.length);
  for (const [index, attempt] of route.tries.entries()) {
    const displayed = view.attempts[index];
    const seat = route.order.find(s => s.provider === attempt.provider && s.model === attempt.model);
    assert.ok(seat);
    assert.equal(displayed.provider.toLowerCase(), (seat.name || seat.provider).toLowerCase());
    assert.equal(displayed.model['选定并发出'] || displayed.model['选定模型'], attempt.model);
    assert.equal(displayed.model['选定并发出'] || displayed.model['发往上游'], attempt.wire || attempt.model);
    if (attempt.served) assert.equal(displayed.model['厂商回报'], attempt.served);
    if (phase === 'terminal') {
      assert.ok(displayed.timing.includes(`HTTP ${attempt.status}`));
      timeMatches(displayed.duration, attempt.ms);
      const segments = Object.fromEntries(displayed.segments.map(s => s.split('\n')));
      for (const [key, label] of [['own', '网关'], ['wait', '等待首字节']]) {
        const ms = attempt.net?.[key];
        if (ms >= 0.1 && ms < 10) assert.equal(segments[label], `${Math.round(ms * 10) / 10} ms`);
      }
    }
  }
  const totals = view.totals.metrics;
  assert.equal(Number(totals['归档请求']), ledger.calls);
  assert.equal(Number(totals['非缓存 Token'].replaceAll(',', '')), ledger.input + ledger.output);
  assert.equal(totals['成功率'], '100.0%');
  assert.equal(Number(totals['实时并发']), active.count);
  const times = ledger.rows.filter(row => !row.handed_on && row.ttft_ms > 0).map(row => row.ttft_ms).sort((a, b) => a - b);
  const median = (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2;
  assert.equal(totals['首内容 P50'].replace(/\s/g, ''), times.length ? `${(median / 1000).toFixed(2)}s` : '—');
  if (phase === 'live') {
    assert.equal(view.row.phase, 'responding');
    assert.equal(active.routes.find(entry => entry.id === view.id)?.phase, 'responding');
    assert.match(view.attempts.at(-1).timing, /正在接收上游输出/);
    return;
  }
  assert.equal(view.row.status, route.tries.length === 2 ? '改道成功' : '已答复');
  timeMatches(view.metrics['总耗时'], route.ms);
  timeMatches(view.metrics['首内容'], route.ttft);
  timeMatches(view.metrics['首次正文'], route.firstText);
  for (const [name, key] of [['非缓存输入', 'in'], ['输出', 'out'], ['缓存读取', 'cache_read'], ['缓存写入', 'cache_write']]) {
    assert.equal(view.usage[name], String(route.usage.reduce((sum, row) => sum + (row[key] || 0), 0)));
  }
}

function checkNative(observation) {
  const { native, embedded, standalone, route, phase, ledger, scenario } = observation;
  const { row, detail, stats } = native;
  assert.equal(native.visibleId, route.id, 'Independent native UI breadcrumb');
  assert.equal(row.model, embedded.model['客户端请求']);
  assert.equal(row.statusClass, phase === 'live' ? 'wait' : scenario === 'fallback' ? 'moved' : 'ok');
  assert.ok(row.destination.includes(route.tries.at(-1).provider));
  assert.equal(Number(stats.requests.value), ledger.calls);
  assert.equal(Number(stats.rerouted.value), scenario === 'first' ? 0 : 1);
  assert.equal(Number(stats.errors.value), 0);
  assert.match(stats.scope, /网关启动以来/);
  assert.equal(Number(detail.contextTokens), route.prompt.tokens);
  assert.equal(detail.contextStateKey, phase === 'live' ? 'live' : 'counted');
  assert.ok(detail.agents.some(agent => agent.includes('Codex') && agent.includes(route.model)));
  assert.equal(row.at, embedded.row.time.split(' ').at(-1));
  assert.deepEqual(detail.candidates.map(c => c.model), route.order.map(s => s.model));
  for (const [index, candidate] of detail.candidates.entries()) {
    const seat = route.order[index];
    assert.ok(candidate.text.includes(seat.name || seat.provider));
  }
  const steps = detail.steps.filter(step => ['bad', 'wait', 'ok'].includes(step.kind));
  const timeSteps = detail.steps.filter(step => Array.isArray(step.segments));
  assert.equal(steps.length, route.tries.length);
  for (const [index, attempt] of route.tries.entries()) {
    const outcome = !attempt.done ? 'wait' : attempt.status >= 400 ? 'bad' : 'ok';
    assert.equal(steps[index].kind, outcome);
    assert.ok(steps[index].text.includes(`${attempt.provider} (${attempt.model})`));
    if (attempt.status === 429) {
      assert.match(steps[index].text, /429.*限流/);
      assert.match(embedded.attempts[index].result, /429.*限流/);
    }
    if (attempt.served && attempt.model !== attempt.served) assert.ok(row.servedBadge.includes(attempt.served));
    if (phase === 'terminal') {
      const segments = timeSteps[index]?.segments || [];
      for (const [field, label] of [['own', 'magpie 内耗时'], ['wait', '供应商（首字节）']]) {
        const ms = attempt.net?.[field];
        if (ms >= 0.1 && ms < 10) {
          assert.equal(segments.find(s => s.label === label)?.value, `${Math.round(ms * 10) / 10} 毫秒`);
        }
      }
    }
  }
  if (phase === 'live') {
    assert.ok(row.live.some(cell => /\d/.test(cell.value)), 'The native stream shows received bytes or progress');
    assert.match(row.destination, /正在回答/);
    if (!route.estTok) assert.equal(embedded.metrics['实时回传'], '速率待测');
    return;
  }
  const metrics = row.metrics;
  timeMatches(metrics.duration.value, route.ms, true);
  timeMatches(metrics.ttft?.value, route.ttft, true);
  assert.equal(Number(metrics.tokens.value), route.tokens);
  const breakdown = metrics.tokens.hover.split('\n');
  for (const [nativeLabel, label] of [['输入（未缓存）', '非缓存输入'], ['输出', '输出'], ['缓存读取', '缓存读取'], ['缓存写入', '缓存写入']]) {
    assert.ok(breakdown.includes(`${nativeLabel}: ${embedded.usage[label]}`));
  }
  assert.equal(metrics.cache.value, embedded.usage['缓存命中']);
  const expectedSpeed = scenario === 'stream' ? Math.round(route.out * 1000 / (route.ms - route.ttft)) : null;
  for (const view of [embedded, standalone]) {
    if (expectedSpeed === null) {
      assert.equal(metrics.speed, undefined);
      assert.equal(view.usage['完成后速度'], undefined);
    } else {
      assert.equal(metrics.speed.value, `${expectedSpeed} token/秒`);
      assert.equal(view.usage['完成后速度'], `${expectedSpeed} tok/s`);
    }
  }
}

function verify(evidence) {
  const [first, fallback, live, ended] = evidence.observations;
  assert.equal(evidence.observations.length, 4);
  assert.equal(new Set([first.route.id, fallback.route.id, live.route.id]).size, 3);
  assert.equal(live.route.id, ended.route.id);
  assert.deepEqual(evidence.observations.map(o => o.route.tries.map(attempt => attempt.status || 0)), [[200], [429, 200], [0], [200]]);
  assert.deepEqual(evidence.observations.map(o => o.active.count), [0, 0, 1, 0]);
  // A fixture started just before midnight can span two entries in the native day picker.
  const latestDay = evidence.nativeDay.selectedDate;
  const dayRoutes = [first.route, fallback.route, ended.route].filter(route => route.time.startsWith(latestDay));
  assert.ok(dayRoutes.length > 0);
  assert.deepEqual(evidence.nativeDay.models.toSorted(), dayRoutes.map(route => route.model).toSorted());
  assert.deepEqual(evidence.nativeDay.counts, { requests: String(dayRoutes.length),
    rerouted: String(dayRoutes.includes(fallback.route) ? 1 : 0), 'errors your agent saw': '0' });
  const results = [];
  for (const observation of evidence.observations) {
    for (const surface of ['embedded', 'standalone', 'native-to-vane']) {
      const result = { scenario: observation.scenario, phase: observation.phase, surface };
      try {
        if (surface === 'native-to-vane') checkNative(observation);
        else checkVane(observation[surface], observation);
        result.passed = true;
      } catch (error) {
        result.passed = false;
        result.error = error.message;
      }
      results.push(result);
    }
  }
  return results;
}

async function main() {
  const out = process.env.VANE_COMPARE_OUT || await fs.mkdtemp(path.join(os.tmpdir(), 'vane-compare-'));
  await fs.mkdir(out, { recursive: true });
  const browser = await engine.launch();
  const evidence = { hostVersion: fixture.hostVersion, packageVersion: fixture.packageVersion, sourceSha256: fixture.sourceSha256,
    browser: `${engine.name()} ${browser.version()}`, observations: [] };
  const save = () => fs.writeFile(path.join(out, `${engine.name()}.json`), JSON.stringify(evidence, null, 2) + '\n');
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, locale: 'zh-CN', reducedMotion: 'reduce' });
    const [nativePage, embeddedPage, standalonePage] = await Promise.all([context.newPage(), context.newPage(), context.newPage()]);
    await openNative(nativePage, fixture);
    const embedded = await openVane(embeddedPage, fixture, 'embedded');
    const standalone = await openVane(standalonePage, fixture, 'standalone');
    async function observe(scenario, phase, route) {
      const options = { phase, time: route.time, model: route.model, waitForRate: phase === 'live' };
      const observedFrom = new Date().toISOString();
      const [native, inApp, independent] = await Promise.all([
        readNative(nativePage, route.id, options), readVane(embedded, route.id, options), readVane(standalone, route.id, options),
      ]);
      const ledger = phase === 'live' ? await book() : await until('the matching ledger entry', book,
        value => value.rows.some(row => row.route_id === route.id && !row.handed_on));
      const snapshot = await readJSON(`${fixture.gateway}/v1/magpie/route-events/snapshot`);
      const totals = board => until('dashboard window refresh', () => readVaneTotals(board),
        total => Number(total.metrics['归档请求']) === ledger.calls && Number(total.metrics['实时并发']) === snapshot.active);
      const [embeddedTotals, standaloneTotals] = await Promise.all([totals(embedded), totals(standalone)]);
      const observation = { scenario, phase, observedFrom, observedTo: new Date().toISOString(), route: routeEvidence(route),
        active: { count: snapshot.active, routes: snapshot.routes.map(entry => pick(entry, ['id', 'attempt', 'model', 'provider', 'phase', 'ttft_ms'])) },
        ledger: bookEvidence(ledger), native, embedded: { ...inApp, totals: embeddedTotals },
        standalone: { ...independent, totals: standaloneTotals } };
      evidence.observations.push(observation);
      await save();
      if (process.env.VANE_COMPARE_SCREENSHOTS && (scenario === 'fallback' || phase === 'live')) {
        const name = `${engine.name()}-${scenario}-${phase}`;
        await Promise.all([nativePage.screenshot({ path: path.join(out, `${name}-native.png`) }),
          embeddedPage.screenshot({ path: path.join(out, `${name}-vane.png`) })]);
      }
      console.log(engine.name(), scenario, phase, 'route', route.id);
    }
    await compareRequests({ observe, evidence });
    evidence.nativeDay = await readNativeDayStats(nativePage);
    evidence.checks = verify(evidence);
    await save();
    assert.deepEqual(evidence.checks.filter(result => !result.passed), [], 'Differences in visible readings');
    console.log('Verified. Evidence:', out);
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
