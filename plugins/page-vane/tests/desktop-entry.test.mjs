import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const boot = readFileSync(new URL('../page/boot.js', import.meta.url), 'utf8');
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const marker = `.runtime/vane-${version}.gif`;

async function open({ widths, panel = false, protocol = 'http', service = '', leave = false }) {
  let destination, error, waiting = true, now = 0;
  const status = {};
  const location = new URL(`${protocol}://${protocol === 'wails' ? 'localhost' : 'wails.localhost'}/plugin-pages/vane/index.html`);
  location.replace = href => { destination = new URL(href); };
  const dataset = { vaneSignal: marker };
  await runInNewContext(boot, {
    document: { querySelector: selector => selector === '#status' ? status : {}, body: { dataset, hasAttribute: () => panel } },
    window: {
      pluginStartup: { get waiting() { return waiting; }, started: 100, ready() { waiting = false; }, fail(message) { error = message; } },
      magpie: { ready: Promise.resolve(), service },
    },
    location, URL, Date: { now: () => now }, clearTimeout() {},
    setTimeout(fn, ms) { if (ms === 200) { now += ms; queueMicrotask(fn); } },
    Image: class {
      set src(url) {
        assert(url.startsWith(marker + '?t='));
        this.naturalHeight = 1;
        this.naturalWidth = widths.length > 1 ? widths.shift() : widths[0];
        queueMicrotask(() => { if (leave) waiting = false; this.onload(); });
      }
    },
  });
  return { destination, error, status };
}

for (const [platform, protocol, panel] of [['Windows', 'http', false], ['macOS', 'wails', true]]) {
  test(`${platform} desktop waits for the live service before navigating`, async () => {
    const entry = readFileSync(new URL(`../page/${panel ? 'settings' : 'index'}.html`, import.meta.url), 'utf8');
    assert(entry.includes(`data-vane-signal="${marker}"`));
    const { destination, error } = await open({ widths: [0, 33, 34, 33, 4, 5], protocol, panel });
    assert.equal(error, undefined);
    assert.equal(destination.origin, 'http://127.0.0.1:43691');
    assert.equal(destination.searchParams.get('presentation'), 'embedded');
    assert.equal(destination.searchParams.get('settings'), panel ? '1' : null);
  });
}

test('the same-origin Magpie web proxy is preserved', async () => {
  const { destination } = await open({ widths: [1, 2], service: 'http://wails.localhost/service/' });
  assert.equal(destination.pathname, '/service/');
});

for (const [widths, message] of [[[33, 34, 35], /旧版 Vane.*43691/], [[65, 66, 67], /43691 仍被占用/], [[8], /服务未就绪/]]) {
  test(`entry preserves its retry for signal ${widths[0]}`, async () => {
    const { destination, error } = await open({ widths });
    assert.equal(destination, undefined);
    assert.match(error, message);
  });
}

test('late readiness after leaving the page does not navigate', async () => {
  const { destination, error } = await open({ widths: [1, 2], leave: true });
  assert.equal(destination, undefined);
  assert.equal(error, undefined);
});
