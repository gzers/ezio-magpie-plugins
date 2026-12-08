"""Install Vane in an isolated macOS Magpie profile and exercise both Web engines."""
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
from urllib.error import URLError
from urllib.parse import unquote
from urllib.request import urlopen

from dual_page_fixture import Controller, DualPageVendor, setup_commands


class Vendor(BaseHTTPRequestHandler):
    package = None
    tarball = None
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.package and self.path == '/magpie-vane':
            version = self.package['version']
            artifact = f'http://127.0.0.1:{self.server.server_port}/magpie-vane/-/magpie-vane-{version}.tgz'
            integrity = 'sha512-' + base64.b64encode(hashlib.sha512(self.tarball).digest()).decode()
            return self.reply(json.dumps({'name': 'magpie-vane', 'dist-tags': {'latest': version},
                'versions': {version: {**self.package, 'dist': {'tarball': artifact, 'integrity': integrity}}}}).encode(), 'application/json')
        if self.tarball and self.path.endswith('.tgz'):
            return self.reply(self.tarball, 'application/octet-stream')
        body = b'{"object":"list","data":[{"id":"m","object":"model"}]}'
        self.reply(body, 'application/json')

    def reply(self, body, mime):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length', '0')))
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        for i in range(6):
            body = {'id': 'fixture', 'object': 'chat.completion.chunk', 'model': 'm',
                    'choices': [{'index': 0, 'delta': {'content': 'sample ' * 12}, 'finish_reason': None}]}
            self.wfile.write(b'data: ' + json.dumps(body).encode() + b'\n\n')
            self.wfile.flush()
            time.sleep(.6)
        body['choices'] = []
        body['usage'] = {'prompt_tokens': 4, 'completion_tokens': 72, 'total_tokens': 76}
        self.wfile.write(b'data: ' + json.dumps(body).encode() + b'\n\ndata: [DONE]\n\n')
        self.wfile.flush()


def seed_ledger(folder, scenario):
    rows = [
        dict(route_id=101, provider='fixture', status=200, ms=1120, ttft_ms=120,
             cache_read=40, cache_write=6, **{'in': 100, 'out': 20}),
        dict(route_id=102, provider='quiet', status=429, ms=80, handed_on=True,
             **{'in': 11, 'out': 2}),
        dict(route_id=102, provider='fixture', status=200, ms=1480, ttft_ms=480, tries=2,
             **{'in': 60, 'out': 40}),
        dict(route_id=103, provider='quiet', status=503, err='fixture unavailable'),
        dict(route_id=104, provider='quiet', status=499, err_type='agent_canceled', err='the agent canceled the request'),
        dict(route_id=105, provider='quiet', status=499, err='magpie stopped waiting'),
    ]
    if scenario in ('advisor', 'advisor-page'):
        rows = [dict(route_id=601, provider='fixture', status=200, model='executor', ms=500, ttft_ms=100, **{'in': 20, 'out': 10}),
                dict(route_id=601, provider='fixture', status=200, model='consultant', kind='advisor', **{'in': 4, 'out': 3})]
        if scenario == 'advisor-page':
            rows.extend(dict(route_id=route, provider='fixture', status=200, model='filler') for route in range(700, 759))
    start = datetime.now(timezone.utc) - timedelta(minutes=2)
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / 'usage.jsonl').open('w') as ledger:
        for offset, row in enumerate(rows):
            stamp = (start + timedelta(seconds=0 if row['route_id'] == 601 else offset)).isoformat()
            ledger.write(json.dumps({'agent': 'codex', 'model': 'm', 't': stamp, **row}) + '\n')


def verify_advisor_page(gateway, invoke):
    with urlopen(gateway + '/v1/magpie/usage/requests?period=last:24h&via=through&computer=this&limit=100', timeout=10) as response:
        book = json.load(response)
    first = invoke('requests_list')
    second = invoke('requests_list', '--cursor', first['cursor']) if first.get('cursor') else {'requests': [], 'cursor': None}
    listed = first['requests'] + second['requests']
    detail = invoke('request_get', '--request_id', 'gp')  # 601 in base 36
    summary = invoke('summary_get')
    observed = {
        'host': [book['total'], book['calls'], book['input'], book['output']],
        'hostBoundary': [[row['route_id'], row['model']] for row in book['rows'][59:61]],
        'cursors': [first.get('cursor'), second.get('cursor')],
        'pages': [len(first['requests']), len(second['requests'])],
        'unique': len({row['requestId'] for row in listed}),
        'clientRoute': [row['model'] for row in listed if row['requestId'] == 'gp'],
        'summary': {k: summary.get(k) for k in ('calls', 'successRate', 'noncachedTokens', 'timed', 'firstContentP50')},
        'detail': {k: detail.get(k) for k in ('requestId', 'source', 'model', 'status', 'ms', 'ttft')},
        'usage': [[u['input'], u['output']] for u in detail.get('usage', [])],
    }
    print('Cross-page advisor via Magpie CLI', json.dumps(observed), flush=True)
    assert observed['host'] == [61, 61, 24, 13]
    assert observed['hostBoundary'] == [[601, 'consultant'], [601, 'executor']]
    assert observed['cursors'] == ['60', None]
    assert sum(observed['pages']) == observed['unique'] == 60
    assert observed['clientRoute'] == ['executor']
    assert observed['summary'] == dict(calls=60, successRate=1, noncachedTokens=37, timed=1, firstContentP50=100)
    assert observed['detail'] == dict(requestId='gp', source='ledger', model='executor', status='ok', ms=500, ttft=100)
    assert observed['usage'] == [[4, 3], [20, 10]]


def run():
    source = Path(os.environ.get('VANE_PACKAGE', Path(__file__).resolve().parent.parent))
    scenario = os.environ.get('VANE_HOST_CASE', 'routes')
    if scenario not in ('routes', 'advisor', 'advisor-page', 'dual-page'):
        raise ValueError('VANE_HOST_CASE must be routes, advisor, advisor-page or dual-page')
    with ExitStack() as stack:
        tmp = Path(stack.enter_context(tempfile.TemporaryDirectory(dir='/private/tmp', prefix='vane-host-')))
        with ExitStack() as sockets:
            bindings = [sockets.enter_context(socket.socket()) for i in range(3)]
            for s in bindings:
                s.bind(('127.0.0.1', 0))
            web_port, gw_port, svc_port = [s.getsockname()[1] for s in bindings]
        gateway = f'http://127.0.0.1:{gw_port}'
        class ComparisonVendor(DualPageVendor, Vendor):
            def do_GET(self):
                if self.path.startswith('/magpie-vane'):
                    return Vendor.do_GET(self)
                return DualPageVendor.do_GET(self)
        vendor = ThreadingHTTPServer(('127.0.0.1', 0), ComparisonVendor if scenario == 'dual-page' else Vendor)
        if scenario == 'dual-page':
            vendor.controller = Controller(gateway)
        threading.Thread(target=vendor.serve_forever, daemon=True).start()
        stack.callback(vendor.server_close)
        stack.callback(vendor.shutdown)
        package = tmp / 'vane'
        npm_install = source.name.endswith('.tgz')
        if npm_install or source.suffix == '.zip':
            staging = tmp / 'archive'
            shutil.unpack_archive(source, staging, 'gztar' if npm_install else 'zip')
            shutil.move(staging / ('package' if npm_install else 'vane'), package)
        else:
            shutil.copytree(source, package, ignore=shutil.ignore_patterns('tests'))
        if scenario == 'dual-page':
            # Fingerprint the unmodified product files, before rebinding the two loopback ports.
            product = hashlib.sha256()
            for path in sorted(p for p in package.rglob('*') if p.is_file()):
                product.update(path.relative_to(package).as_posix().encode() + b'\0')
                product.update(hashlib.sha256(path.read_bytes()).digest())
        manifest = package / 'package.json'
        data = json.loads(manifest.read_text())
        assert data['magpie']['page']['titles']['zh'] == 'Vane概览'
        data['magpie']['page']['service']['port'] = svc_port  # Keep the user's desktop plugin on its own port.
        manifest.write_text(json.dumps(data))
        boot = package / 'page/boot.js'
        boot.write_text(boot.read_text().replace('127.0.0.1:43691', f'127.0.0.1:{svc_port}'))
        env = {name: str(tmp / name) for name in ['HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'TMPDIR']}
        for path in env.values():
            Path(path).mkdir()
        if scenario != 'dual-page':
            seed_ledger(Path(env['XDG_CONFIG_HOME']) / 'magpie', scenario)
        bun = shutil.copy2(os.environ['VANE_BUN'], tmp / 'bun')
        key = secrets.token_hex(20)
        env.update(PATH=f'{tmp}:/usr/bin:/bin', MAGPIE_NO_ACCOUNTS='1', MAGPIE_BUN=bun,
                   MAGPIE_WEB_KEY=key, MAGPIE_ADDR=f'127.0.0.1:{gw_port}')
        policy = (f'(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "{tmp}")(literal "/dev/null"))'
                  '(deny file-read* (subpath "/Users"))(deny network*)'
                  '(allow network* (local tcp "localhost:*") (remote tcp "localhost:*"))')
        magpie = os.environ.get('MAGPIE_BIN', '/Applications/magpie.app/Contents/MacOS/magpie')
        env['VANE_MAGPIE_BIN'] = magpie
        cmd = ['/usr/bin/sandbox-exec', '-p', policy, magpie]
        prefix = []
        if npm_install:
            # Keep the user's own service port isolated. Repack only the harness copy.
            packed = subprocess.check_output(['npm', 'pack', str(package), '--ignore-scripts', '--pack-destination', str(tmp), '--silent'], cwd=tmp, text=True)
            Vendor.package = data
            Vendor.tarball = (tmp / packed.strip()).read_bytes()
            prefix.append(['plugin', 'registry', f'http://127.0.0.1:{vendor.server_port}'])
        spec = 'npm:magpie-vane' if npm_install else str(package)
        providers = setup_commands(vendor.server_port) if scenario == 'dual-page' else [
                     ['provider', 'add', 'fixture', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'key=fixture', 'models=m'],
                     ['provider', 'add', 'quiet', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'key=fixture-quiet', 'models=m'],
                     ['provider', 'add', 'stopped', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'key=fixture-stopped', 'models=m'],
                     ['provider', 'add', 'keyless', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'models=m'],
                     ['provider', 'off', 'stopped']]
        for args in prefix + providers + [['plugin', 'builtin', 'on', 'tools'], ['plugin', 'add', spec]]:
            installed = subprocess.run(cmd + args, cwd=tmp, env=env, timeout=18, text=True, capture_output=True)
            if installed.returncode:
                raise RuntimeError(installed.stderr)
        def launch():
            proc = subprocess.Popen(cmd + ['web', '--gateway', '--no-open', '--addr', f'127.0.0.1:{web_port}'],
                                    env=env, cwd=tmp, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            def close():
                if proc.poll() is None:
                    os.killpg(proc.pid, signal.SIGTERM)
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        os.killpg(proc.pid, signal.SIGKILL)
                        proc.wait()
            stack.callback(close)
            for attempt in range(100):
                try:
                    with urlopen(gateway + '/v1/magpie/route-events/snapshot', timeout=.2) as response:
                        assert json.load(response)['active'] == 0
                        return close
                except (OSError, URLError):
                    if proc.poll() is not None or attempt == 99:
                        raise
                    time.sleep(.1)
        service = f'http://127.0.0.1:{svc_port}'
        close = launch()
        fixture = dict(origin=f'http://127.0.0.1:{web_port}', gateway=gateway, key=key, scenario=scenario, service=service,
                       packageVersion=data['version'], colorIcon=data['magpie']['icon'],
                       sidebarIcon=(package / data['magpie']['page']['icon']).read_text())
        if scenario == 'dual-page':
            stack.callback(vendor.controller.close)
            fixture.update(control=f'http://127.0.0.1:{vendor.server_port}', sourceSha256=product.hexdigest(),
                           hostVersion=subprocess.check_output(cmd + ['--version'], cwd=tmp, env=env, text=True).strip())
            subprocess.run(['node', str(Path(__file__).with_name('native-vane-compare.cjs'))],
                           env={**os.environ, 'VANE_HOST_FIXTURE': json.dumps(fixture)}, check=True, timeout=180)
            return
        tool_env = dict(env, MAGPIE_GATEWAY=gateway)
        def tool(*args):
            proc = subprocess.run(cmd + list(args), cwd=tmp, env=tool_env, timeout=30, capture_output=True, text=True)
            if proc.returncode:
                raise RuntimeError(proc.stderr or proc.stdout)
            return proc.stdout
        tool_prefix = 'magpie-vane_' if npm_install else 'vane_'
        tools = tool('tools')
        print('Host CLI found tools', len(re.findall(re.escape(tool_prefix), tools)))
        for name in ['nodes_list', 'icons_list', 'bindings_list', 'icons_apply', 'icon_rename', 'icon_remove', 'binding_set',
                     'activity_get','summary_get','requests_list','request_get','appearance_schema','appearance_list','appearance_get','appearance_save',
                     'appearance_activate','appearance_export','settings_get','settings_update','settings_reset','backup_export','backup_restore']:
            assert tool_prefix + name in tools, name
        def invoke(name, *args):
            result = json.loads(tool('tool', tool_prefix + name, *args))
            if isinstance(result, dict) and 'content' in result:
                return json.loads(result['content'][0]['text'])
            return result
        if scenario == 'advisor-page':
            verify_advisor_page(gateway, invoke)
            return
        terminal = None
        if scenario == 'routes':
            initial = invoke('summary_get')
            terminal = {k: initial.get(k) for k in ('calls', 'errors', 'canceled', 'successRate', 'noncachedTokens', 'firstContentP50', 'timed')}
            print('Terminal ledger via Magpie CLI', json.dumps(terminal), flush=True)
        manifest_path = tmp / 'test-icons.json'
        drawing = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGOIOrD2PwgzwBgAYDILGbSTeagAAAAASUVORK5CYII='
        manifest_path.write_text(json.dumps({'format': 'vane-icon-library', 'version': 1, 'assets': [
            {'id': 'test-icon', 'role': 'provider', 'name': 'Test icon', 'dataUrl': 'data:image/png;base64,' + drawing},
        ]}))
        assert 'test-icon' in tool('tool', tool_prefix + 'icons_apply', '--file', str(manifest_path), '--dry_run', 'true')
        assert 'test-icon' not in tool('tool', tool_prefix + 'icons_list', '--source', 'custom')
        tool('tool', tool_prefix + 'icons_apply', '--file', str(manifest_path))
        assert 'test-icon' in tool('tool', tool_prefix + 'icons_list', '--source', 'custom')
        tool('tool', tool_prefix + 'appearance_save', '--id', 'test-look', '--patch', '{"name":"Host theme","settings":{"motionScale":1.2}}')
        assert 'Host theme' in tool('tool', tool_prefix + 'appearance_get', '--id', 'test-look')
        tool('tool',tool_prefix + 'binding_set','--role','provider','--node_id','fixture','--patch','{"iconId":"generic:cube","color":"#123456"}')
        assert '#123456' in tool('tool',tool_prefix + 'bindings_list','--role','provider')
        subprocess.run(['node', str(Path(__file__).with_suffix('.cjs'))], env={**os.environ, 'VANE_HOST_FIXTURE': json.dumps(fixture)}, check=True, timeout=100)
        if terminal is not None:
            assert terminal == dict(calls=5, errors=2, canceled=1, successRate=0.5, noncachedTokens=233, firstContentP50=300, timed=2)
        close()
        launch()
        assert '#123456' in tool('tool',tool_prefix + 'bindings_list','--role','provider')
        print('CLI binding persisted after isolated Magpie restart:', 'npm package' if npm_install else 'ZIP or directory')

if __name__ == '__main__':
    run()
