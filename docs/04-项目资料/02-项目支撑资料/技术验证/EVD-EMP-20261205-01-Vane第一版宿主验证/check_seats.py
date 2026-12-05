"""在 macOS 的临时网关中核对同一供应商的两把测试 Key 如何交接。"""

import argparse
from contextlib import contextmanager, ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets
from threading import Thread
from urllib.parse import quote

from check_routes import MAGPIE, STEM, call, isolated_gateway, poll, read, send

PROVIDER = 'fixture-seats'


@contextmanager
def upstream(keys):
    """仅接受本次生成的两把 Key。第一把遇到配额上限，另一把返回标准 SSE。"""
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def respond(self, code, body, mime='application/json'):
            self.send_response(code)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            self.respond(200, b'{"object":"list","data":[{"id":"m","object":"model"}]}')

        def do_POST(self):
            self.rfile.read(int(self.headers.get('Content-Length', 0)))
            if self.path != '/v1/chat/completions':
                return self.respond(404, b'{}')
            auth = self.headers.get('Authorization', '')
            key = auth.removeprefix('Bearer ')
            if not auth.startswith('Bearer ') or key not in keys:
                return self.respond(401, b'{}')
            seen.append(keys.index(key))  # record local ordinal only
            if seen[-1] == seen[0]:
                return self.respond(
                    429, b'{"error":{"type":"rate_limit_error","message":"fixture quota"}}'
                )
            chunk = {'id': 'chatcmpl-fixture', 'model': 'm', 'object': 'chat.completion.chunk'}
            first = {**chunk, 'choices': [{'index': 0, 'delta': {'content': 'fixture answer'}}]}
            last = {
                **chunk,
                'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'stop'}],
                'usage': {'prompt_tokens': 4, 'completion_tokens': 2, 'total_tokens': 6},
            }
            stream = b''.join(b'data: ' + json.dumps(c).encode() + b'\n\n' for c in (first, last))
            self.respond(200, stream + b'data: [DONE]\n\n', 'text/event-stream')

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server.server_port, seen
        finally:
            server.shutdown()
            thread.join()


def run(binary):
    keys = [secrets.token_hex(16), secrets.token_hex(16)]
    with ExitStack() as stack:
        peer_port, seen = stack.enter_context(upstream(keys))

        def configure(cli):
            cli(
                'provider',
                'add',
                PROVIDER,
                f'url=http://127.0.0.1:{peer_port}/v1',
                'models=m',
                'routing=order',
            )
            cli('provider', 'keys', PROVIDER, 'add', '-', stdin='\n'.join(keys) + '\n')

        gateway = stack.enter_context(isolated_gateway(binary, (peer_port,), configure))
        base = gateway.base_url
        api = base + STEM
        snapshot = gateway.initial_snapshot
        send(base, PROVIDER + '/m', 'single fixture request')
        assert len(seen) == 2 and len(set(seen)) == 2, '同一次客户端请求应在上游看到两把不同的测试 Key'

        events = []
        with call(
            api + 'route-events?after=' + quote(snapshot['cursor'], safe=''), timeout=10
        ) as response:
            for line in response:
                if line.startswith(b'data: '):
                    event = json.loads(line[6:]).get('route')
                    if event:
                        events.append(event)
                        if event['phase'] == 'done':
                            break
        route_id = int(events[0]['id'], 36)
        assert len({r['id'] for r in events}) == 1
        assert [(r['attempt'], r['provider']) for r in events if r['phase'] == 'attempt'] == [
            (1, PROVIDER),
            (2, PROVIDER),
        ]
        assert [(r['status'], r['fallback']) for r in events if r['phase'] == 'attempt_done'] == [
            (429, False),
            (200, True),
        ]
        route_fields = {
            'id',
            'time',
            'agent',
            'provider',
            'model',
            'attempt',
            'fallback',
            'phase',
            'status',
            'failed',
            'ms',
            'ttft_ms',
        }
        assert all(e.keys() <= route_fields for e in events), 'SSE 输出应只含路由摘要'
        trace = next(r for r in read(api + 'trace')['routes'] if r['id'] == route_id)
        order = {(s['id'], s['model']): s for s in trace['order']}
        tries = trace['tries']
        assert len({t['id'] for t in tries}) == 2 and [t['status'] for t in tries] == [429, 200]
        seats = [order[t['id'], t['model']] for t in tries]
        assert all(s['provider'] == PROVIDER and s['kind'] == 'key' for s in seats)

        def ledger():
            page = read(api + 'usage/requests?period=all&via=through&computer=this&limit=10')
            return page if page.get('total') == 2 else None

        page = poll(ledger, '同一路由的交接行和终态行')
        rows = sorted(page['rows'], key=lambda r: not r.get('handed_on'))
        assert page['calls'] == 1 and page.get('errors', 0) == 0
        assert all(r['route_id'] == route_id and r['provider'] == PROVIDER for r in rows)
        assert [(r['status'], bool(r.get('handed_on'))) for r in rows] == [(429, True), (200, False)]
        assert len({r['providerKeyId'] for r in rows if r.get('providerKeyId')}) == 2
        assert all(t['id'] == PROVIDER + '#' + r['providerKeyId'] for t, r in zip(tries, rows)), (
            '该版本下两次尝试均可通过 provider + Key 指纹对应账本行'
        )
        print(
            json.dumps(
                {
                    'version': gateway.version,
                    'providers': 1,
                    'client_requests': page['calls'],
                    'distinct_upstream_credentials': len(set(seen)),
                    'sse_attempts': 2,
                    'sse_seat_field': False,
                    'trace_distinct_key_seats': len(seats),
                    'statuses': [t['status'] for t in tries],
                    'ledger_rows': len(rows),
                    'ledger_distinct_key_ids': 2,
                    'trace_ledger_seat_matches': len(rows),
                    'ledger_handed_on': 1,
                    'final_errors': page.get('errors', 0),
                },
                indent=2,
            )
        )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--magpie', default=MAGPIE)
    run(parser.parse_args().magpie)
