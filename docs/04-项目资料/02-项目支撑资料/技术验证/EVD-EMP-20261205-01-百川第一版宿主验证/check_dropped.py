"""一次完整且限速的本地上传，核对临时路由 dropped 和真实请求的最终账本。"""

import argparse
from contextlib import ExitStack
import json
import subprocess
import time
from urllib.parse import quote

from check_routes import MAGPIE, STEM, State, call, isolated_gateway, poll, read, stop_process, upstream


def run(binary):
    state = State()
    with ExitStack() as stack:
        peer = stack.enter_context(upstream('fixture', state))

        def configure(cli):
            cli(
                'provider',
                'add',
                'fixture',
                f'url=http://127.0.0.1:{peer}/v1',
                'key=fixture',
                'models=m',
            )

        gateway = stack.enter_context(isolated_gateway(binary, (peer,), configure))
        base = gateway.base_url
        api = base + STEM
        initial = gateway.initial_snapshot
        payload = {
            'model': 'fixture/m',
            'stream': True,
            'stream_options': {'include_usage': True},
            'messages': [{'role': 'user', 'content': 'synthetic entry\n' * 16384}],
        }
        body = gateway.directory / 'input.json'
        body.write_text(json.dumps(payload), encoding='utf-8')
        # One finite file, uploaded by curl at a fixed rate. No external host or requests repeated.
        upload = subprocess.Popen(
            [
                '/usr/bin/curl',
                '--disable',
                '--silent',
                '--show-error',
                '--fail',
                '--noproxy',
                '*',
                '--connect-timeout',
                '3',
                '--max-time',
                '45',
                '--limit-rate',
                '10k',
                '-H',
                'Content-Type: application/json',
                '-H',
                'Authorization: Bearer magpie',
                '-A',
                'codex_cli_rs/0.1',
                '--data-binary',
                '@' + str(body),
                base + '/v1/chat/completions',
            ],
            env=gateway.env,
            cwd=gateway.directory,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
        stack.callback(stop_process, upload)
        time.sleep(16)  # In this version the pre-routing activity becomes visible after 15 seconds.

        def provisional():
            snap = read(api + 'route-events/snapshot')
            return next(
                (r for r in snap['routes'] if r['phase'] == 'started' and r['attempt'] == 0), None
            )

        placeholder = poll(provisional, 'pre-routing placeholder', limit=4)
        assert not state.routes['fixture']
        answer, _ = upload.communicate(timeout=32)
        assert upload.returncode == 0 and b'[DONE]' in answer
        assert state.routes['fixture'] == 1
        events = {}
        with call(api + 'route-events?after=' + quote(initial['cursor'], safe=''), timeout=8) as stream:
            for line in stream:
                if not line.startswith(b'data: '):
                    continue
                packet = json.loads(line[6:])
                route = packet.get('route')
                if route:
                    events.setdefault(route['id'], []).append(route)
                if route and route['phase'] == 'done':
                    break
        retired = events.pop(placeholder['id'])
        assert [r['phase'] for r in retired] == ['started', 'dropped']
        assert not retired[-1].get('status') and not retired[-1].get('failed')
        assert len(events) == 1
        route_id, stages = next(iter(events.items()))
        assert stages[-1]['status'] == 200 and stages[-1]['phase'] == 'done'
        assert any(r['phase'] == 'attempt' and r['provider'] == 'fixture' for r in stages)
        assert read(api + 'route-events/snapshot')['active'] == 0
        assert read(api + 'trace')['ids'] == [int(route_id, 36)]

        def archived():
            page = read(api + 'usage/requests?period=all&via=through&computer=this&limit=10')
            return page if page['rows'] else None

        ledger = poll(archived, 'completed request in ledger')
        assert ledger['total'] == ledger['calls'] == 1 and ledger.get('errors', 0) == 0
        assert ledger['rows'][0]['route_id'] == int(route_id, 36) and ledger['rows'][0]['status'] == 200
        print(
            json.dumps(
                {
                    'version': gateway.version,
                    'fixture_requests': 1,
                    'distinct_event_route_ids': 2,
                    'placeholder_phases': [r['phase'] for r in retired],
                    'completed_phases': [r['phase'] for r in stages],
                    'final_status': 200,
                    'final_active': 0,
                    'trace_routes': 1,
                    'ledger_calls': 1,
                    'ledger_errors': 0,
                },
                indent=2,
            )
        )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--magpie', default=MAGPIE)
    run(parser.parse_args().magpie)
