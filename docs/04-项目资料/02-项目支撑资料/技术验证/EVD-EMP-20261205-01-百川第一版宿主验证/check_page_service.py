"""Check a hosted plugin in an isolated Magpie Web, gateway, and Bun service on macOS."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
from urllib.error import URLError
from urllib.request import ProxyHandler, Request, build_opener

HOST_JS = r'''
let service;
export default {
  id: 'baichuan-service-fixture',
  async server() {
    if (service) return {};
    const base = 'http://' + process.env.MAGPIE_ADDR;
    if (base !== GATEWAY) throw Error('unexpected gateway');
    service = Bun.serve({
      hostname: '127.0.0.1',
      port: PORT,
      async fetch(req) {
        const path = new URL(req.url).pathname;
        if (req.method !== 'GET') return new Response('', { status: 405 });
        if (path === '/')
          return new Response(
            `<!doctype html><html><body><output></output><script>
              const output = document.querySelector('output');
              const delay = POLL_DELAY_MS;
              async function refresh() {
                try {
                  const response = await fetch('./counts', { cache: 'no-store' });
                  if (!response.ok) return;
                  const counts = await response.json();
                  output.textContent = JSON.stringify(counts);
                  output.dataset.sample = String(Number(output.dataset.sample || 0) + 1);
                } finally {
                  if (delay > 0) setTimeout(refresh, delay);
                }
              }
              refresh();
            </script></body></html>`,
            { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          );
        if (path !== '/counts') return new Response('', { status: 404 });
        const snap = await fetch(base + '/v1/magpie/route-events/snapshot');
        const book = await fetch(
          base + '/v1/magpie/usage/requests?period=all&via=through&computer=this&limit=1',
        );
        const s = await snap.json(),
          b = await book.json();
        if (
          !snap.ok ||
          !book.ok ||
          !Array.isArray(s.routes) ||
          !Number.isInteger(b.total) ||
          !Number.isInteger(b.calls)
        )
          return new Response('gateway contract', { status: 502 });
        const report = {
          bun: Bun.version,
          hook: 'server',
          active: s.active,
          liveRows: s.routes.length,
          archiveRows: b.total,
          completedCalls: b.calls,
          gatewayHTTP: [snap.status, book.status],
        };
        return Response.json(report, {
          headers: { 'Access-Control-Allow-Origin': 'null', 'Cache-Control': 'no-store' },
        });
      },
    });
    return {};
  },
};
'''
BOOT_JS = r'''
(async () => {
  const context = await window.magpie.ready;
  const target = window.magpie.service;
  if (!context || !target) throw Error('missing bridge context or service');
  const url = new URL(target);
  url.searchParams.set('fixtureBridge', 'ready');
  location.replace(url.href);
})();
'''
BROWSER_JS = r'''
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium, webkit } = require(process.env.PROBE_PLAYWRIGHT);
(async () => {
  const engine = { chromium, webkit }[process.env.PROBE_ENGINE];
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const base = process.env.PROBE_WEB;
    await page.route('**/*', (route) => {
      const url = route.request().url();
      return !/^https?:/.test(url) || new URL(url).origin === base
        ? route.continue()
        : route.abort();
    });
    const successful = [];
    page.on('response', (r) => {
      if (r.status() === 200) {
        successful.push({ path: new URL(r.url()).pathname, type: r.request().resourceType() });
      }
    });
    await page.goto(base + '/?k=' + process.env.PROBE_WEB_KEY, { waitUntil: 'domcontentloaded' });
    const entries = await page.evaluate(async () => {
      const r = await fetch('/api/plugin-pages');
      if (!r.ok) throw Error('registry ' + r.status);
      return r.json();
    });
    const entry = entries.find((e) => e.title === 'Baichuan fixture');
    assert(
      entry &&
        entry.url.startsWith('/_magpie/plugin/') &&
        entry.service.includes('_magpie/service/'),
    );
    await page
      .locator('button[data-plugin-page]')
      .filter({ hasText: 'Baichuan fixture' })
      .click({ timeout: 15000 });
    const finish = Date.now() + 15000;
    let frame;
    while (!frame && Date.now() < finish) {
      frame = page.frames().find((f) => {
        return f.url().includes('/_magpie/service/') && new URL(f.url()).searchParams.get('fixtureBridge') === 'ready';
      });
      if (!frame) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert(frame, 'missing service view');
    const syncDir = process.env.PROBE_SYNC_DIR;
    const stages = JSON.parse(process.env.PROBE_STAGES);
    const initialDocument = await frame.evaluateHandle(() => document);
    const iframe = await frame.frameElement();
    let navigations = 0;
    page.on('framenavigated', (f) => {
      if (f === frame) navigations++;
    });
    const observations = [];
    let lastReport;
    for (const [phase, active, archive] of stages) {
      const handle = await frame.waitForFunction(([a, b]) => {
        const output = document.querySelector('output');
        if (!output?.textContent) return false;
        const counts = JSON.parse(output.textContent);
        if (counts.active !== a || counts.archiveRows !== b) return false;
        return { counts, sample: Number(output.dataset.sample) };
      }, [active, archive], { timeout: 18000 });
      const { counts, sample } = await handle.jsonValue();
      await handle.dispose();
      assert.equal(counts.hook, 'server');
      assert.ok(counts.bun);
      assert.deepEqual(counts.gatewayHTTP, [200, 200]);
      assert.equal(counts.liveRows, active);
      assert.equal(counts.completedCalls, archive);
      assert(sample > (observations.at(-1)?.sample || 0));
      assert.equal(await frame.evaluate((initial) => initial === document, initialDocument), true);
      assert.equal(await iframe.evaluate((element) => element.isConnected), true);
      assert.strictEqual(await iframe.contentFrame(), frame);
      assert.equal(navigations, 0);
      observations.push({ active, archive, completedCalls: counts.completedCalls, sample });
      lastReport = counts;
      if (syncDir) writeFileSync(join(syncDir, `${process.env.PROBE_ENGINE}.${phase}`), 'observed');
    }
    await initialDocument.dispose();
    await iframe.dispose();
    const serviceDocs = successful.filter((r) => r.type === 'document' && r.path.endsWith('/_magpie/service/')).length;
    const successfulCounts = successful.filter((r) => r.path.endsWith('/_magpie/service/counts')).length;
    assert(successful.some((r) => r.path.endsWith('/index.html')));
    assert.equal(serviceDocs, 1);
    assert(successfulCounts >= stages.length);
    const result = {
      engine: process.env.PROBE_ENGINE,
      registryListed: true,
      sidebarClick: true,
      bridgeReady: true,
      serviceNavigation: true,
      proxiedCountsGet: 200,
      bun: lastReport.bun,
      hook: lastReport.hook,
      active: lastReport.active,
      liveRows: lastReport.liveRows,
      archiveRows: lastReport.archiveRows,
      completedCalls: lastReport.completedCalls,
      gatewayHTTP: lastReport.gatewayHTTP,
    };
    if (syncDir) Object.assign(result, {
      sidebarClicks: 1,
      serviceDocumentsLoaded: serviceDocs,
      sameDocument: true,
      sameIFrameElement: true,
      frameNavigationsAfterSetup: navigations,
      countsGET200: successfulCounts,
      observations,
    });
    console.log(JSON.stringify(result));
  } finally {
    await browser.close();
  }
})().catch(() => {
  process.exitCode = 1;
});
'''


def run(args):
    http = build_opener(ProxyHandler({}))
    with ExitStack() as stack:
        temp = Path(
            stack.enter_context(
                tempfile.TemporaryDirectory(
                    prefix='baichuan-web-probe-',
                    dir='/private/tmp')))
        # Reserve three different local ports; the host binds them at startup.
        with ExitStack() as allocated:
            socks = [allocated.enter_context(socket.socket()) for _ in range(3)]
            for s in socks:
                s.bind(('127.0.0.1', 0))
            web, gw, svc = [s.getsockname()[1] for s in socks]
        web_base = f'http://127.0.0.1:{web}'
        gateway = f'127.0.0.1:{gw}'
        arrived = threading.Event()
        release = threading.Event()

        class SyntheticVendor(BaseHTTPRequestHandler):
            def log_message(self, *args): pass

            def send_json(self, code, obj):
                raw = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self): self.send_json(
                200, {'object': 'list', 'data': [{'id': 'm', 'object': 'model'}]})

            def do_POST(self):
                self.rfile.read(int(self.headers.get('Content-Length', 0)))
                if not self.path.endswith('/chat/completions'):
                    return self.send_json(404, {})
                arrived.set()
                if not release.wait(45):
                    return self.send_json(504, {'error': 'fixture not released'})
                self.send_json(200,
                               {'id': 'fixture',
                                'object': 'chat.completion',
                                'model': 'm',
                                'choices': [{'index': 0,
                                             'message': {'role': 'assistant',
                                                         'content': 'fixture'},
                                             'finish_reason': 'stop'}],
                                   'usage': {'prompt_tokens': 4,
                                             'completion_tokens': 2,
                                             'total_tokens': 6}})
        vendor = ThreadingHTTPServer(('127.0.0.1', 0), SyntheticVendor)
        threading.Thread(target=vendor.serve_forever, daemon=True).start()
        stack.callback(vendor.server_close)
        stack.callback(vendor.shutdown)
        dirs = {
            k: str(
                temp/v) for k,
            v in {
                'HOME': 'home',
                'XDG_CONFIG_HOME': 'cfg',
                'XDG_DATA_HOME': 'data',
                'XDG_CACHE_HOME': 'cache',
                'XDG_STATE_HOME': 'state',
                'TMPDIR': 'tmp'}.items()}
        for d in dirs.values():
            Path(d).mkdir()
        bun = Path(shutil.copy2(args.bun, temp/'bun'))
        key = secrets.token_hex(20)
        env = {
            **dirs,
            'PATH': f'{temp}:/usr/bin:/bin',
            'MAGPIE_NO_ACCOUNTS': '1',
            'MAGPIE_NO_INSTALL': '1',
            'MAGPIE_BUN': str(bun),
            'MAGPIE_WEB_KEY': key,
            'MAGPIE_ADDR': gateway}
        plugin = temp/'plugin'
        page = plugin/'page'
        page.mkdir(parents=True)
        (
            plugin /
            'package.json').write_text(
            json.dumps(
                {
                    'name': 'baichuan-service-fixture',
                    'version': '0.0.1',
                    'type': 'module',
                    'main': './index.mjs',
                    'magpie': {
                        'page': {
                            'title': 'Baichuan fixture',
                            'file': 'page/index.html',
                            'service': {
                                'port': svc}}}}))
        delay_ms = 250 if args.continuous else 0
        host_code = (HOST_JS.replace('GATEWAY', json.dumps('http://' + gateway))
                     .replace('PORT', str(svc))
                     .replace('POLL_DELAY_MS', str(delay_ms)))
        (plugin / 'index.mjs').write_text(host_code)
        (page/'index.html').write_text('<!doctype html><meta charset="UTF-8"><title>Baichuan fixture</title><script src="_magpie/bridge.js"></script><script src="boot.js"></script>')
        (page/'boot.js').write_text(BOOT_JS)
        settings = Path(dirs['XDG_CONFIG_HOME'])/'magpie'
        settings.mkdir()
        policy = (f'(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "{temp}")(literal "/dev/null"))(deny file-read* (subpath "/Users"))'
                  '(deny network*)(allow network* (local tcp "localhost:*") (remote tcp "localhost:*"))')
        cmd = ['/usr/bin/sandbox-exec', '-p', policy, args.magpie]
        version = subprocess.check_output(cmd+['--version'], env=env, cwd=temp, text=True).strip()
        assert version == 'magpie 0.1.5631', version
        subprocess.run(cmd+['provider',
                            'add',
                            'web-fixture',
                            f'url=http://127.0.0.1:{vendor.server_port}/v1',
                            'key=fixture',
                            'models=m'],
                       cwd=temp,
                       env=env,
                       capture_output=True,
                       text=True,
                       check=True,
                       timeout=15)
        (settings/'plugins.json').write_text(json.dumps({'plugins': [{'spec': str(plugin)}]}))
        process = subprocess.Popen(cmd+['web',
                                        '--gateway',
                                        '--no-open',
                                        '--addr',
                                        f'127.0.0.1:{web}'],
                                   cwd=temp,
                                   env=env,
                                   stdout=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL,
                                   start_new_session=True)

        def stop():
            try:
                os.killpg(process.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
        stack.callback(stop)
        end = time.monotonic()+12
        while True:
            try:
                with http.open('http://'+gateway+'/v1/magpie/route-events/snapshot', timeout=.8) as r:
                    assert json.load(r)['active'] == 0
                break
            except (OSError, URLError):
                if time.monotonic() >= end or process.poll() is not None:
                    raise RuntimeError('temporary gateway not ready')
                time.sleep(.15)
        phases = [('ready', 0, 0), ('active', 1, 0), ('done', 0, 1)]
        engines = args.engines.split(',')
        if len(set(engines)) != len(engines) or not set(engines) <= {'chromium', 'webkit'}:
            raise ValueError('--engines 仅支持 chromium、webkit，两者均只需列一次')
        runs = []
        clients = {}

        def browser_env(engine, stages):
            environment = {
                **os.environ,
                'PROBE_WEB': web_base,
                'PROBE_ENGINE': engine,
                'PROBE_WEB_KEY': key,
                'PROBE_PLAYWRIGHT': args.playwright,
                'PROBE_STAGES': json.dumps(stages),
            }
            environment['PROBE_SYNC_DIR'] = str(temp) if args.continuous else ''
            return environment

        def stop_browsers():
            for client in clients.values():
                if client.poll() is None:
                    client.terminate()
                try:
                    client.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    client.kill()
                    client.wait()

        if args.continuous:
            stack.callback(stop_browsers)
            for engine in engines:
                clients[engine] = subprocess.Popen(
                    [args.node, '-e', BROWSER_JS], env=browser_env(engine, phases),
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
                )

        def check_phase(stage):
            phase, active, archived = stage
            for engine in engines:
                error = f'{engine} 未完成在途 {active}、归档 {archived} 的页面读取'
                if args.continuous:
                    observed = temp / f'{engine}.{phase}'
                    deadline = time.monotonic() + 25
                    while not observed.exists():
                        if clients[engine].poll() is not None or time.monotonic() >= deadline:
                            raise RuntimeError(error)
                        time.sleep(.03)
                else:
                    script = subprocess.run(
                        [args.node, '-e', BROWSER_JS], env=browser_env(engine, [stage]),
                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=40,
                    )
                    if script.returncode:
                        raise RuntimeError(error)
                    runs.append(json.loads(script.stdout))

        def send_fixture():
            payload = {'model': 'web-fixture/m', 'messages': [{'role': 'user', 'content': 'fixture'}]}
            req = Request(
                'http://'+gateway+'/v1/chat/completions',
                data=json.dumps(payload).encode(),
                headers={
                    'Authorization': 'Bearer magpie',
                    'User-Agent': 'codex_cli_rs/0.1',
                    'Content-Type': 'application/json'})
            with http.open(req, timeout=50) as out:
                assert json.load(out)['choices'][0]['message']['content'] == 'fixture'
        check_phase(phases[0])
        with ThreadPoolExecutor(max_workers=1) as pool:
            pending = pool.submit(send_fixture)
            try:
                assert arrived.wait(5), 'synthetic upstream was not called'
                check_phase(phases[1])
            finally:
                release.set()
            pending.result(timeout=10)
        until = time.monotonic() + 6
        ledger_url = 'http://' + gateway + '/v1/magpie/usage/requests?period=all&via=through&computer=this&limit=1'
        while True:
            with http.open(ledger_url, timeout=3) as out:
                book = json.load(out)
            if book['total'] == 1 and book['calls'] == 1:
                break
            if time.monotonic() > until:
                raise RuntimeError('fixture request not archived')
            time.sleep(.05)
        check_phase(phases[2])
        result = {'version': version, 'surface': 'Magpie Web', 'results': runs}
        if args.continuous:
            for engine, client in clients.items():
                output, _ = client.communicate(timeout=10)
                if client.returncode:
                    raise RuntimeError(f'{engine} 未完成常驻页面校验')
                runs.append(json.loads(output))
            result.update(method='service polling', pollDelayMs=delay_ms, syntheticRequests=1)
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--continuous', action='store_true',
                        help='Keep both browser frames open and watch one request through archival')
    parser.add_argument('--magpie', default='/Applications/magpie.app/Contents/MacOS/magpie')
    parser.add_argument(
        '--bun',
        required=True,
        help='Path to the genuine Bun executable for the fixture host')
    parser.add_argument('--playwright', default='playwright-core',
                        help='Installed playwright-core module or absolute path')
    parser.add_argument('--node', default=shutil.which('node'))
    parser.add_argument('--engines', default='chromium,webkit')
    run(parser.parse_args())
