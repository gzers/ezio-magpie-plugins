"""Upgrade two release archives of the same format in a fresh Magpie profile.

For an npm host handoff, set VANE_NEXT_MAGPIE_BIN to a second Magpie binary
and VANE_HOST_STEP to before, after or only (pass the same .tgz twice).
"""
from contextlib import ExitStack
from pathlib import Path
from urllib.request import urlopen
import base64
import hashlib
import json
import os
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time

from hosted import ThreadingHTTPServer, Vendor
from dual_page_fixture import Controller, DualPageVendor, setup_commands


def prepare(archive, directory, service):
    shutil.unpack_archive(archive, directory)
    npm = archive.suffix == '.tgz'
    package = directory / ('package' if npm else 'vane')
    manifest = package / 'package.json'
    data = json.loads(manifest.read_text())
    assert data['name'] == 'magpie-vane'
    data['magpie']['page']['service']['port'] = service
    manifest.write_text(json.dumps(data))
    boot = package / 'page/boot.js'
    boot.write_text(boot.read_text().replace('127.0.0.1:43691', f'127.0.0.1:{service}'))
    if not npm:
        return data, package
    name = subprocess.check_output(['npm', 'pack', str(package), '--ignore-scripts', '--silent',
                                    '--pack-destination', str(directory)], text=True).strip()
    return data, (directory / name).read_bytes()


def check(before, after, engine):
    assert before.suffix == after.suffix and before.suffix in ('.tgz', '.zip')
    npm = before.suffix == '.tgz'
    next_host = os.environ.get('VANE_NEXT_MAGPIE_BIN')
    host_step = os.environ.get('VANE_HOST_STEP')
    if next_host or host_step:
        assert npm and next_host and host_step in ('before', 'after', 'only')
        assert (before == after) == (host_step == 'only')
    with ExitStack() as stack:
        directory = Path(stack.enter_context(tempfile.TemporaryDirectory(dir='/private/tmp', prefix='vane-release-upgrade-')))
        with ExitStack() as ports:
            bound = [ports.enter_context(socket.socket()) for _ in range(3)]
            for sock in bound:
                sock.bind(('127.0.0.1', 0))
            web, gateway, service = [sock.getsockname()[1] for sock in bound]
        prior, previous = prepare(before, directory / 'before', service)
        next_, newest = (prior, previous) if before == after else prepare(after, directory / 'after', service)
        start, target = prior['version'], next_['version']
        assert (start == target) == (host_step == 'only')
        active = start
        payloads = {start: (prior, previous), target: (next_, newest)}

        class Registry(DualPageVendor, Vendor):
            def do_GET(self):
                if npm and self.path.split('?')[0] in ('/magpie-vane', '/magpie-vane/latest'):
                    versions = {}
                    for version in (start,) if active == start else (start, target):
                        metadata, archive = payloads[version]
                        url = f'{origin}/magpie-vane/-/magpie-vane-{version}.tgz'
                        integrity = 'sha512-' + base64.b64encode(hashlib.sha512(archive).digest()).decode()
                        versions[version] = {**metadata, 'dist': {'tarball': url, 'integrity': integrity}}
                    data = versions[active] if self.path.split('?')[0].endswith('/latest') else {
                        'name': 'magpie-vane', 'dist-tags': {'latest': active}, 'versions': versions,
                    }
                    return self.reply(json.dumps(data).encode(), 'application/json')
                for version, (_, archive) in payloads.items():
                    if npm and self.path == f'/magpie-vane/-/magpie-vane-{version}.tgz':
                        return self.reply(archive, 'application/octet-stream')
                return super().do_GET()

            def do_POST(self):
                nonlocal active
                if self.path == '/fixture/switch-host' and next_host and cmd[-1] != next_host:
                    old_version = version()
                    stop()
                    cmd[-1] = next_host
                    launch()
                    self.reply(json.dumps({'before': old_version, 'after': version()}).encode(), 'application/json')
                    return
                if self.path != '/fixture/upgrade':
                    return super().do_POST()
                if active != start:
                    return self.send_error(404)
                try:
                    if not npm:
                        stop()
                        previous.rename(directory / 'retired')
                        newest.rename(previous)
                        launch()
                    active = target
                    self.reply(b'{}', 'application/json')
                except Exception as error:
                    self.send_error(500, str(error))

        registry = ThreadingHTTPServer(('127.0.0.1', 0), Registry)
        registry.controller = Controller(f'http://127.0.0.1:{gateway}')
        threading.Thread(target=registry.serve_forever, daemon=True).start()
        stack.callback(registry.server_close)
        stack.callback(registry.shutdown)
        stack.callback(registry.controller.close)
        origin = f'http://127.0.0.1:{registry.server_port}'
        isolated = ('HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'TMPDIR')
        env = {name: str(directory / name) for name in isolated}
        for folder in env.values():
            Path(folder).mkdir()
        key = secrets.token_hex(24)
        bun = shutil.copy2(os.environ['VANE_BUN'], directory / 'bun')
        env.update(PATH=f'{directory}:/usr/bin:/bin', MAGPIE_NO_ACCOUNTS='1', MAGPIE_BUN=bun,
                   MAGPIE_WEB_KEY=key, MAGPIE_ADDR=f'127.0.0.1:{gateway}')
        policy = (f'(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "{directory}")(literal "/dev/null"))'
                  '(deny file-read* (subpath "/Users"))(deny network*)'
                  '(allow network* (local tcp "localhost:*") (remote tcp "localhost:*"))')
        host = os.environ.get('MAGPIE_BIN', '/Applications/magpie.app/Contents/MacOS/magpie')
        cmd = ['/usr/bin/sandbox-exec', '-p', policy, host]

        def version():
            return subprocess.check_output(cmd + ['--version'], env=env, cwd=directory, text=True, timeout=10).strip()

        def cli(*args):
            subprocess.run(cmd + list(args), env=env, cwd=directory, check=True, stdout=subprocess.DEVNULL, timeout=35)

        for arguments in setup_commands(registry.server_port):
            cli(*arguments)
        if npm:
            cli('plugin', 'registry', origin)
            cli('plugin', 'add', 'npm:magpie-vane')
            manifest = Path(env['XDG_CONFIG_HOME']) / 'magpie/plugins/node_modules/magpie-vane/package.json'
        else:
            cli('plugin', 'add', str(previous))
            manifest = previous / 'package.json'
        log = stack.enter_context((directory / 'magpie.log').open('w'))
        process = None

        def stop():
            if process and process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=6)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()

        def launch():
            nonlocal process
            process = subprocess.Popen(cmd + ['web', '--gateway', '--no-open', '--addr', f'127.0.0.1:{web}'],
                                       env=env, cwd=directory, stdout=log, stderr=log, start_new_session=True)
            for attempt in range(100):
                try:
                    with urlopen(f'http://127.0.0.1:{gateway}/v1/magpie/route-events/snapshot', timeout=.2):
                        return
                except OSError:
                    if process.poll() is not None or attempt == 99:
                        raise
                    time.sleep(.1)

        stack.callback(stop)
        launch()
        fixture = dict(origin=f'http://127.0.0.1:{web}/?k={key}', registry=origin, start=start, target=target,
                       service=f'http://127.0.0.1:{service}/', gateway=f'http://127.0.0.1:{gateway}',
                       manifest=str(manifest), engine=engine, npm=npm, hostStep=host_step)
        try:
            dwell_seconds = float(os.environ.get('VANE_UPGRADE_DWELL_SECONDS', '0'))
            subprocess.run(['node', str(Path(__file__).with_suffix('.cjs'))],
                           env={**os.environ, 'VANE_UPGRADE_FIXTURE': json.dumps(fixture)}, check=True,
                           timeout=100 if not dwell_seconds else 190 + 2 * dwell_seconds)
        except Exception:
            print('\n'.join(line.replace(key, '<fixture>') for line in (directory / 'magpie.log').read_text().splitlines()[-8:]))
            raise


if __name__ == '__main__':
    check(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3])
