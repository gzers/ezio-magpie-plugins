import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const boot = readFileSync(new URL('../page/boot.js', import.meta.url), 'utf8');
for (const panel of [false, true]) {
  test(`Windows desktop opens the ${panel ? 'settings panel' : 'sidebar board'}`, async () => {
    let destination;
    const location = new URL('http://wails.localhost/plugin-pages/vane/index.html');
    location.replace = href => { destination = new URL(href); };
    await runInNewContext(boot, {
      document: { querySelector: () => ({}), body: { dataset: {}, hasAttribute: () => panel } },
      window: { pluginStartup: { waiting: true, started: 100 }, magpie: { ready: Promise.resolve(), service: '' } },
      location, URL, setTimeout: () => {},
    });
    assert.equal(destination.origin, 'http://127.0.0.1:43691');
    assert.equal(destination.searchParams.get('presentation'), 'embedded');
    assert.equal(destination.searchParams.get('settings'), panel ? '1' : null);
  });
}
