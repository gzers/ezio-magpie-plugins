"""Exercise Magpie 0.1.5631 on macOS using a separate gateway and synthetic providers."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager, ExitStack
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import build_opener, ProxyHandler, Request

MAGPIE = '/Applications/magpie.app/Contents/MacOS/magpie'
STEM = '/v1/magpie/'
HTTP = build_opener(ProxyHandler({}))


def call(url, data=None, *, timeout=10):
    headers = {
        'Authorization': 'Bearer magpie',
        'Content-Type': 'application/json',
        'User-Agent': 'codex_cli_rs/0.1',
        'X-Magpie-Session': 'fixture-session',
    }
    return HTTP.open(
        Request(url, data=json.dumps(data).encode() if data is not None else None, headers=headers),
        timeout=timeout,
    )


def read(url):
    with call(url) as response:
        return json.load(response)


def send(base, model, msg):
    with call(
        base + '/v1/chat/completions',
        {
            'model': model,
            'stream': True,
            'stream_options': {'include_usage': True},
            'messages': [{'role': 'user', 'content': msg}],
        },
        timeout=22,
    ) as response:
        body = response.read()
        assert b'[DONE]' in body and response.status == 200, '合成流式请求未正常完成'


class State:
    def __init__(self):
        self.release = threading.Event()
        self.more = threading.Event()
        self.waiting = threading.Barrier(2, timeout=6)
        self.slow = False
        self.routes = defaultdict(int)
        self.lock = threading.Lock()


@contextmanager
def upstream(name, state):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, code, body):
            raw = json.dumps(body).encode()
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self):
            if self.path.split('?')[0].endswith('/models'):
                self.reply(200, {'object': 'list', 'data': [{'id': 'm', 'object': 'model'}]})
            else:
                self.reply(404, {})

        def do_POST(self):
            req = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))))
            # The second concurrent return emits three times as much content in its second interval.
            factor = 3 if req['messages'][-1]['content'] == 'request-1' else 1
            if not self.path.endswith('/chat/completions'):
                return self.reply(404, {})
            with state.lock:
                state.routes[name] += 1
            if name == 'fixture-a':
                state.waiting.wait()
                return self.reply(
                    429, {'error': {'message': 'fixture-quota', 'type': 'rate_limit_error'}}
                )
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()

            def chunk(delta=None, finish=False, usage=False):
                msg = {
                    'id': 'chatcmpl-fixture',
                    'object': 'chat.completion.chunk',
                    'model': 'm',
                    'choices': [],
                }
                if usage:
                    output = 15 * (1 + factor)
                    msg['usage'] = {
                        'prompt_tokens': 10,
                        'completion_tokens': output,
                        'total_tokens': 10 + output,
                    }
                else:
                    msg['choices'] = [
                        {'index': 0, 'delta': delta or {}, 'finish_reason': 'stop' if finish else None}
                    ]
                self.wfile.write(b'data: ' + json.dumps(msg).encode() + b'\n\n')
                self.wfile.flush()

            # Keep the first content and the second sample visibly apart.
            time.sleep(0.07)
            chunk({'role': 'assistant', 'content': 'aaaa ' * 12})
            if state.slow:
                state.more.wait(12)
            chunk({'content': 'bbbb ' * (12 * factor)})
            if state.slow:
                state.release.wait(12)
            chunk(finish=True)
            chunk(usage=True)
            self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush()

    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield server.server_port
    finally:
        server.shutdown()
        server.server_close()


def poll(fn, explain, limit=8):
    deadline = time.monotonic() + limit
    while time.monotonic() < deadline:
        try:
            result = fn()
            if result:
                return result
        except (ConnectionError, URLError):
            pass
        time.sleep(0.05)
    raise AssertionError(f'{explain}: 未在 {limit} 秒内取得预期结果')


def stop_process(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=4)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


@dataclass(frozen=True)
class FixtureGateway:
    base_url: str
    directory: Path
    env: dict
    version: str
    initial_snapshot: dict


@contextmanager
def isolated_gateway(binary, upstream_ports, configure):
    """Start a clean 0.1.5631 gateway. configure(cli) registers only this test's fixtures."""
    with tempfile.TemporaryDirectory(prefix='baichuan-gateway-', dir='/private/tmp') as directory:
        root = Path(directory)
        with socket.socket() as free_port:
            free_port.bind(('127.0.0.1', 0))
            port = free_port.getsockname()[1]
        base_url = f'http://127.0.0.1:{port}'
        profile = {
            name: str(root / name)
            for name in (
                'HOME',
                'XDG_CONFIG_HOME',
                'XDG_DATA_HOME',
                'XDG_CACHE_HOME',
                'XDG_STATE_HOME',
                'TMPDIR',
            )
        }
        for path in profile.values():
            Path(path).mkdir()
        env = {
            **profile,
            'PATH': '/usr/bin:/bin',
            'MAGPIE_NO_INSTALL': '1',
            'MAGPIE_NO_ACCOUNTS': '1',
            'MAGPIE_ADDR': f'127.0.0.1:{port}',
        }
        allowed_peers = ' '.join(f'(remote tcp "localhost:{p}")' for p in (*upstream_ports, port))
        policy = (
            f'(version 1)(allow default)(deny file-write*)'
            f'(allow file-write* (subpath "{root}") (literal "/dev/null"))(deny file-read* (subpath "/Users"))'
            f'(deny network*)(allow network* (local tcp "localhost:{port}") {allowed_peers})'
        )
        command = ['/usr/bin/sandbox-exec', '-p', policy, str(binary)]

        def cli(*args, stdin=None):
            # Setup output may echo fixture inputs. Only retain the version and report the verb on failure.
            output = subprocess.PIPE if args[0] == '--version' else subprocess.DEVNULL
            try:
                result = subprocess.run(
                    [*command, *args],
                    cwd=root,
                    env=env,
                    input=stdin,
                    text=True,
                    timeout=15,
                    stdout=output,
                    stderr=subprocess.DEVNULL,
                )
            except subprocess.TimeoutExpired:
                raise RuntimeError(f'Magpie {args[0]} 超时') from None
            if result.returncode:
                raise RuntimeError(f'Magpie {args[0]} 退出码 {result.returncode}')
            return (result.stdout or '').strip()

        version = cli('--version')
        if version != 'magpie 0.1.5631':
            raise RuntimeError('这些验证需要 Magpie 0.1.5631')
        configure(cli)
        process = subprocess.Popen(
            [*command, 'serve'], cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        try:

            def first_snapshot():
                if process.poll() is not None:
                    raise RuntimeError(f'隔离网关启动失败，退出码 {process.returncode}')
                return read(base_url + STEM + 'route-events/snapshot')

            initial_snapshot = poll(first_snapshot, '隔离网关启动')
            assert initial_snapshot['active'] == 0 and initial_snapshot['routes'] == []
            yield FixtureGateway(base_url, root, env, version, initial_snapshot)
        finally:
            stop_process(process)


def run(binary):
    with ExitStack() as stack:
        state = State()
        first_port = stack.enter_context(upstream('fixture-a', state))
        second_port = stack.enter_context(upstream('fixture-b', state))

        def configure(cli):
            for label, port in [('fixture-a', first_port), ('fixture-b', second_port)]:
                cli(
                    'provider',
                    'add',
                    label,
                    f'url=http://127.0.0.1:{port}/v1',
                    'key=fixture',
                    'models=m',
                )
            cli('group', 'add', 'baichuan-fixture', 'models=fixture-a/m,fixture-b/m', 'routing=order')

        gateway = stack.enter_context(isolated_gateway(binary, (first_port, second_port), configure))
        stack.callback(state.release.set)
        stack.callback(state.more.set)
        base = gateway.base_url

        def snap():
            return read(base + STEM + 'route-events/snapshot')

        def trace():
            return read(base + STEM + 'trace')

        try:
            read(base + STEM + 'route-events?after=expired-fixture-cursor')
            raise AssertionError('an expired cursor requires a new snapshot')
        except HTTPError as e:
            assert e.code == 409 and json.load(e)['error'] == 'snapshot_required'
        # Without learned usage, two content samples still cannot yield a token rate.
        state.slow = True
        with ThreadPoolExecutor(max_workers=1) as cold_pool:
            cold = cold_pool.submit(send, base, 'fixture-b/m', 'cold-warmup')

            def cold_row():
                return next(
                    (
                        r
                        for r in trace()['routes']
                        if not r['done'] and r.get('bytes', 0) > 0 and r.get('contentAt', 0) > 0
                    ),
                    None,
                )

            try:
                cold_one = poll(cold_row, 'cold first sample')
                time.sleep(0.08)
                state.more.set()

                def cold_advanced():
                    row = cold_row()
                    return (
                        row
                        if row
                        and row['contentAt'] > cold_one['contentAt']
                        and row['bytes'] > cold_one['bytes']
                        else None
                    )

                cold_two = poll(cold_advanced, 'cold content advanced')
                assert cold_one.get('estTok', 0) == cold_two.get('estTok', 0) == 0
            finally:
                state.more.set()
                state.release.set()
            cold.result(timeout=10)
        state.release.clear()
        state.more.clear()
        state.slow = False
        # The cold run plus two more billed streams seed this provider/model's estimate.
        for _ in range(2):
            send(base, 'fixture-b/m', 'warmup')
        baseline = snap()
        assert baseline['active'] == 0
        state.slow = True
        stream_url = base + STEM + 'route-events?after=' + quote(baseline['cursor'], safe='')

        def stream(opened, events):
            try:
                with call(stream_url, timeout=18) as response:
                    assert (
                        response.status == 200
                        and response.headers.get_content_type() == 'text/event-stream'
                    )
                    opened.set()
                    done = set()
                    for line in response:
                        if not line.startswith(b'data: '):
                            continue
                        event = json.loads(line[len(b'data: ') :])
                        route = event.get('route')
                        if not route:
                            continue
                        events.append(event)
                        if route['phase'] == 'done':
                            done.add(route['id'])
                        if len(done) == 2:
                            return
            finally:
                opened.set()

        pool = ThreadPoolExecutor(max_workers=3)
        stack.callback(pool.shutdown)
        stack.callback(state.release.set)
        stack.callback(state.more.set)
        ev = []
        opened = threading.Event()
        listen = pool.submit(stream, opened, ev)
        assert opened.wait(8)
        jobs = [pool.submit(send, base, 'group/baichuan-fixture', f'request-{i}') for i in range(2)]

        def responding():
            s = snap()
            return (
                s if s['active'] == 2 and all(r['phase'] == 'responding' for r in s['routes']) else None
            )

        live = poll(responding, 'two responding routes')
        ids = {int(r['id'], 36) for r in live['routes']}
        assert len(ids) == 2

        def samples():
            t = trace()
            rows = {r['id']: r for r in t['routes'] if r['id'] in ids and not r['done']}
            if set(rows) != ids or any(
                r.get('contentAt', 0) <= 0 or r.get('estTok', 0) <= 0 for r in rows.values()
            ):
                return None
            return {
                rid: (r['estTok'], r['contentAt'], len(r['tries']), r['tries'][-1]['start'])
                for rid, r in rows.items()
            }

        one = poll(samples, 'first two estimated samples')
        time.sleep(0.35)
        state.more.set()

        def growing():
            rows = samples()
            return (
                rows
                if rows and all(rows[k][0] > one[k][0] and rows[k][1] > one[k][1] for k in ids)
                else None
            )

        two = poll(growing, 'second two estimated samples')
        assert all(one[k][2:] == two[k][2:] for k in ids)
        state.release.set()
        for job in jobs:
            job.result(timeout=10)
        listen.result(timeout=10)
        rates = sorted(round(1000 * (two[k][0] - one[k][0]) / (two[k][1] - one[k][1]), 2) for k in ids)
        events_by = {rid: [e for e in ev if int(e['route']['id'], 36) == rid] for rid in ids}
        shapes = []
        for events in events_by.values():
            phases = [
                (e['route']['phase'], e['route']['attempt'], e['route'].get('provider', ''))
                for e in events
            ]
            expected = [
                ('started', 0, ''),
                ('attempt', 1, 'fixture-a'),
                ('attempt_done', 1, 'fixture-a'),
                ('attempt', 2, 'fixture-b'),
                ('responding', 2, 'fixture-b'),
                ('attempt_done', 2, 'fixture-b'),
                ('done', 2, 'fixture-b'),
            ]
            assert phases == expected, (phases, expected)
            assert events[2]['route']['status'] == 429 and events[2]['route']['failed']
            assert events[3]['route']['fallback'] and events[4]['route']['ttft_ms'] > 0
            assert events[-1]['route']['status'] == 200 and not events[-1]['route'].get('failed', False)
            assert all(
                not {'estTok', 'contentAt', 'usage', 'session', 'tries'}.intersection(e['route'])
                for e in events
            )
            shapes.append([p[0] for p in phases])
        completed = trace()
        final = {r['id']: r for r in completed['routes'] if r['id'] in ids}
        assert set(final) == ids and all(
            [x['status'] for x in r['tries']] == [429, 200] for r in final.values()
        )
        assert sorted(two[k][0] - one[k][0] for k in ids) == [15, 45]
        assert rates[1] > rates[0] * 2
        assert snap()['active'] == 0
        # Resume from an event inside the already completed pair; no request is submitted on reconnect.
        cursor = ev[0]['cursor']
        with call(base + STEM + 'route-events?after=' + quote(cursor, safe='')) as response:
            resumed = next(
                json.loads(line[len(b'data: ') :]) for line in response if line.startswith(b'data: ')
            )
        assert resumed['cursor'] == ev[1]['cursor']
        print(
            json.dumps(
                {
                    'version': gateway.version,
                    'cold_snapshot_active': gateway.initial_snapshot['active'],
                    'stale_cursor_status': 409,
                    'cold_samples_without_estimate': 2,
                    'warmups_including_cold': 3,
                    'active_peak': len(ids),
                    'successful_after_429': len(final),
                    'sse_events': len(ev),
                    'phases_per_route': shapes[0],
                    'same_attempt_increasing_pairs': len(rates),
                    'sample_deltas_tokens': sorted(two[k][0] - one[k][0] for k in ids),
                    'estimated_tok_per_s': rates,
                    'resume_next_cursor_matched': True,
                    'final_active': 0,
                },
                ensure_ascii=False,
                indent=2,
            )
        )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--magpie', default=MAGPIE)
    run(parser.parse_args().magpie)
