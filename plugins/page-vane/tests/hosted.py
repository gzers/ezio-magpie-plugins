"""Install Vane in an isolated macOS Magpie profile and exercise both Web engines."""
from contextlib import ExitStack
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


class Vendor(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        body = b'{"object":"list","data":[{"id":"m","object":"model"}]}'
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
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


def run():
    source = Path(os.environ.get('VANE_PACKAGE', Path(__file__).resolve().parent.parent))
    with ExitStack() as stack:
        tmp = Path(stack.enter_context(tempfile.TemporaryDirectory(dir='/private/tmp', prefix='vane-host-')))
        with ExitStack() as sockets:
            bindings = [sockets.enter_context(socket.socket()) for i in range(3)]
            for s in bindings:
                s.bind(('127.0.0.1', 0))
            web_port, gw_port, svc_port = [s.getsockname()[1] for s in bindings]
        vendor = ThreadingHTTPServer(('127.0.0.1', 0), Vendor)
        threading.Thread(target=vendor.serve_forever, daemon=True).start()
        stack.callback(vendor.server_close)
        stack.callback(vendor.shutdown)
        package = tmp / 'vane'
        shutil.copytree(source, package, ignore=shutil.ignore_patterns('tests'))
        manifest = package / 'package.json'
        data = json.loads(manifest.read_text())
        assert data['magpie']['page']['titles']['zh'] == 'Vane概览'
        data['magpie']['page']['service']['port'] = svc_port  # Keep the user's desktop plugin on its own port.
        manifest.write_text(json.dumps(data))
        env = {name: str(tmp / name) for name in ['HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'TMPDIR']}
        for path in env.values():
            Path(path).mkdir()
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
        for args in [['provider', 'add', 'fixture', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'key=fixture', 'models=m'],
                     ['provider', 'add', 'quiet', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'key=fixture-quiet', 'models=m'],
                     ['provider', 'add', 'stopped', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'key=fixture-stopped', 'models=m'],
                     ['provider', 'add', 'keyless', f'url=http://127.0.0.1:{vendor.server_port}/v1', 'models=m'],
                     ['provider', 'off', 'stopped'],
                     ['plugin', 'add', str(package)]]:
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
        gateway = f'http://127.0.0.1:{gw_port}'
        service = f'http://127.0.0.1:{svc_port}'
        close = launch()
        fixture = json.dumps(dict(origin=f'http://127.0.0.1:{web_port}', gateway=gateway, key=key,
                                  service=service))
        subprocess.run(['node', str(Path(__file__).with_suffix('.cjs'))],
                       env={**os.environ, 'VANE_HOST_FIXTURE': fixture}, check=True, timeout=160)
        def service_state():
            with urlopen(service, timeout=.5) as response:
                html = response.read().decode()
            key = re.search(r'name="vane-api" content="([^"]+)"', html)[1]
            options = json.loads(unquote(re.search(r'name="vane-options" content="([^"]+)"', html)[1]))
            return key, options
        before_key, _ = service_state()
        close()
        launch()
        registry = Path(env['XDG_CONFIG_HOME']) / 'magpie' / 'plugins.json'
        registrations = [entry for entry in json.loads(registry.read_text())['plugins'] if entry['spec'] == str(package)]
        assert len(registrations) == 1
        options = registrations[0]['options']
        assert options['theme'] == 'dark' and options['window'] == '7d' and options['nodePadding'] == 8
        for attempt in range(100):
            try:
                key, persisted = service_state()
                assert key == before_key
                assert persisted == options
                print('Magpie process restart: service key retained and all registered options match')
                break
            except (OSError, URLError):
                if attempt == 99:
                    raise
                time.sleep(.1)


if __name__ == '__main__':
    run()
