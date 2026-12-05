"""统计现存轨迹可支持的请求详情，只输出白名单字段的覆盖数。"""
import argparse
from datetime import date, datetime, timedelta
from http.client import HTTPConnection
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path
import secrets
import signal
import socket
import subprocess
import tempfile
import time
from urllib.parse import urlencode


MAGPIE = '/Applications/magpie.app/Contents/MacOS/magpie'


def read(port, endpoint, **params):
    conn = HTTPConnection('127.0.0.1', port, timeout=15)
    try:
        conn.request('GET', '/v1/magpie/' + endpoint + '?' + urlencode(params))
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError(f'{endpoint} 返回 HTTP {response.status}')
        return json.load(response)
    finally:
        conn.close()


def coverage(records, fields):
    return {field: sum(bool(row.get(field)) for row in records) for field in fields}


def attempt_provider_counts(routes):
    counts = dict(matched_attempts=0, unmapped_attempts=0, adjacent_pairs_mapped=0,
                  adjacent_pairs_unknown=0, multi_attempt_routes_fully_mapped=0,
                  multi_attempt_routes_with_gaps=0, cross_provider_attempts_routes=0)
    for route in routes:
        seats = {}
        for seat in route.get('order') or []:
            key = (seat.get('id'), seat.get('model'))
            if all(key):
                seats.setdefault(key, set()).add(seat.get('provider'))

        providers = []
        for attempt in route.get('tries') or []:
            matches = seats.get((attempt.get('id'), attempt.get('model')), set())
            provider = next(iter(matches)) if len(matches) == 1 else None
            providers.append(provider)
            counts['matched_attempts' if provider else 'unmapped_attempts'] += 1
        if len(providers) < 2:
            continue

        cross_provider = False
        for previous, current in zip(providers, providers[1:]):
            if previous and current:
                counts['adjacent_pairs_mapped'] += 1
                cross_provider |= previous != current
            else:
                counts['adjacent_pairs_unknown'] += 1
        counts['multi_attempt_routes_fully_mapped' if all(providers) else 'multi_attempt_routes_with_gaps'] += 1
        counts['cross_provider_attempts_routes'] += int(cross_provider)
    return counts


def ledger_links(port, period, route_ids):
    page = read(port, 'usage/requests', period=period, via='through', computer='this', limit=100)
    ids = {r['route_id'] for r in page['rows'] if r.get('route_id')}
    return dict(sampled_rows=len(page['rows']), with_route_id=sum(bool(r.get('route_id')) for r in page['rows']),
                distinct_route_ids=len(ids), linked_distinct_ids=len(ids & route_ids))


def seed_history(directory, day):
    """Write two synthetic completed routes to this fixture's private history only."""
    directory.mkdir(parents=True)
    start = datetime.combine(day, datetime.min.time()).replace(hour=12).astimezone().isoformat()
    seats = [dict(id='fixture-seat', model=model, provider=provider) for model, provider in
             [('m1', 'fixture-one'), ('m2', 'fixture-two')]]

    def attempt(seat, status):
        return dict(id=seat['id'], model=seat['model'], start=start, done=True, status=status)

    common = dict(time=start, agent='codex', model='m2', provider='fixture-two', done=True, status=200)
    first = dict(id=70011, **common, order=seats, tries=[attempt(seats[0], 429), attempt(seats[1], 200)],
                 prompt=dict(window=128, tokens=8, counted=True, parts=[dict(kind='chat', tokens=8)]))
    second = dict(id=70012, **common, order=seats[1:], tries=[attempt(seats[1], 200)])
    with (directory / f'{day}.jsonl').open('w', encoding='utf-8') as f:
        for row in (first, second):
            f.write(json.dumps(row, separators=(',', ':')) + '\n')


def fixture_get(port, path, *, cookie=None, parse=False):
    # A direct loopback connection never follows redirects or consults a system proxy.
    conn = HTTPConnection('127.0.0.1', port, timeout=10)
    try:
        headers = {'Cookie': cookie} if cookie else {}
        conn.request('GET', path, headers=headers)
        response = conn.getresponse()
        data = json.load(response) if parse and response.status == 200 else None
        return response.status, response.headers, data
    finally:
        conn.close()


def fixture_checks(web, gateway, day, key):
    day_path = f'/api/gateway/history?day={day}'
    unauthenticated = fixture_get(web, day_path)[0]
    assert unauthenticated == 401, 'management history must require its Web login'
    status, headers, _ = fixture_get(web, '/?' + urlencode({'k': key}))
    assert status == 303 and headers.get('Location') == '/', 'fixture Web login failed'
    cookies = SimpleCookie(headers['Set-Cookie'])
    cookie = cookies[f'magpie_web_{web}']
    assert cookie['httponly'] and cookie.value == key, 'fixture Web session cookie missing'
    auth = cookie.OutputString(attrs=[])

    def management(path):
        status, _, obj = fixture_get(web, path, cookie=auth, parse=True)
        assert status == 200, f'authenticated fixture read returned HTTP {status}'
        return obj

    memory = read(gateway, 'trace')['routes']
    day_index = management('/api/gateway/history')['days']
    history = management(day_path)
    today = management(f'/api/gateway/history?day={date.today()}')
    assert not today['routes'] and not memory, 'fresh fixture should have an empty live trace and current day'
    assert any(d['day'] == str(day) and d['requests'] == 2 for d in day_index), 'yesterday missing from day index'
    rows = history['routes']
    assert len(rows) == 2 and {r['id'] for r in rows} == {70011, 70012} and not history['cut'], 'fixture history mismatch'

    def detail(id_):
        return management('/api/gateway/route?' + urlencode(dict(id=id_, day=day)))

    details = [detail(70011), detail(70012)]
    for row, full in zip(sorted(rows, key=lambda r: r['id']), details):
        assert all(row.get(k) == full.get(k) for k in ('id', 'tries', 'order', 'prompt')), 'archive field mismatch'
    assert [len(r['tries']) for r in details] == [2, 1], 'unexpected archived attempts'
    assert [t['status'] for t in details[0]['tries']] == [429, 200], 'archived attempt order changed'
    assert details[0]['prompt'].get('tokens') == 8 and details[0]['prompt']['parts'][0]['kind'] == 'chat'
    assert not details[1].get('prompt'), 'an absent archived prompt should stay absent'
    mapping = attempt_provider_counts(rows)
    assert mapping['cross_provider_attempts_routes'] == 1 and mapping['unmapped_attempts'] == 0

    missing = fixture_get(web, f'/api/gateway/route?id=70013&day={day}', cookie=auth)[0]
    no_text = fixture_get(web, f'/api/context/text?id=70011&day={day}&kind=chat&item=0', cookie=auth)[0]
    gateway_management = fixture_get(gateway, day_path)[0]
    gateway_history = fixture_get(gateway, f'/v1/magpie/history?day={day}')[0]
    assert (missing, no_text, gateway_management, gateway_history) == (404, 404, 404, 404), 'unexpected route availability'
    return dict(version='0.1.5631', source='isolated_web_management', unauthenticated_http=unauthenticated,
                login_http=status, authenticated_history_http=200, current_trace_routes=len(memory),
                current_day_routes=len(today['routes']), historical_day=str(day), historical_routes=len(rows),
                day_cut=history['cut'], past_routes_with=coverage(rows, ('order', 'tries', 'prompt')),
                individual_routes_with=coverage(details, ('order', 'tries', 'prompt')), attempts=sum(len(r['tries']) for r in rows),
                attempt_provider_mapping=mapping, missing_route_http=missing, unarchived_prompt_text_http=no_text,
                gateway_management_history_http=gateway_management, gateway_v1_history_http=gateway_history)


def management_fixture(binary, day):
    # No production listener, config, account or Web credential is used by this mode.
    with tempfile.TemporaryDirectory(prefix='baichuan-history-', dir='/private/tmp') as dirname:
        temp = Path(dirname)
        dirs = {k: str(temp / name) for k, name in [('HOME', 'home'), ('TMPDIR', 'tmp'),
                ('XDG_CONFIG_HOME', 'config'), ('XDG_CACHE_HOME', 'cache'), ('XDG_DATA_HOME', 'data'),
                ('XDG_STATE_HOME', 'state')]}
        for path in dirs.values():
            Path(path).mkdir()
        seed_history(Path(dirs['XDG_CONFIG_HOME']) / 'magpie' / 'routing', day)
        with socket.socket() as a, socket.socket() as b:
            a.bind(('127.0.0.1', 0))
            b.bind(('127.0.0.1', 0))
            web, gateway = a.getsockname()[1], b.getsockname()[1]
        key = secrets.token_hex(24)
        env = dict(**dirs, PATH='/usr/bin:/bin', MAGPIE_ADDR=f'127.0.0.1:{gateway}',
                   MAGPIE_WEB_KEY=key, MAGPIE_NO_ACCOUNTS='1', MAGPIE_NO_INSTALL='1')
        policy = (f'(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "{temp}")(literal "/dev/null"))'
                  '(deny file-read* (subpath "/Users"))(deny network*)'
                  '(allow network* (local tcp "localhost:*") (remote tcp "localhost:*"))')
        command = ['/usr/bin/sandbox-exec', '-p', policy, binary]
        version = subprocess.check_output(command + ['--version'], cwd=temp, env=env, text=True, timeout=10)
        assert version.strip() == 'magpie 0.1.5631', 'fixture requires Magpie 0.1.5631'
        proc = subprocess.Popen(command + ['web', '--gateway', '--no-open', '--addr', f'127.0.0.1:{web}'],
                                cwd=temp, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline:
                if proc.poll() is not None:
                    raise RuntimeError('isolated Web host exited before startup')
                try:
                    fixture_get(web, '/api/gateway/history')
                    read(gateway, 'trace')
                    return fixture_checks(web, gateway, day, key)
                except ConnectionRefusedError:
                    time.sleep(0.1)
            raise RuntimeError('isolated Web host did not become ready')
        finally:
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGTERM)
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, signal.SIGKILL)
                    proc.wait(timeout=5)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=3425)
    parser.add_argument('--day', type=date.fromisoformat, default=date.today() - timedelta(days=1),
                        help='对照前 100 条账本记录的历史自然日')
    parser.add_argument('--management-fixture', action='store_true', help='在自建临时 Web 管理实例中验证历史路由读取')
    parser.add_argument('--magpie', default=MAGPIE, help='隔离管理实验运行的 macOS Magpie 可执行文件')
    args = parser.parse_args()
    if not 1 <= args.port <= 65535 or args.day >= date.today():
        parser.error('请指定有效端口和已经结束的本机自然日')
    if args.management_fixture:
        print(json.dumps(management_fixture(args.magpie, args.day), ensure_ascii=False, indent=2))
        return
    started = datetime.now().astimezone().isoformat(timespec='seconds')
    trace = read(args.port, 'trace')
    if trace.get('object') != 'trace' or not trace.get('pid'):
        raise ValueError('缺少宿主轨迹快照或进程标记')
    routes = trace['routes']
    ids = {r['id'] for r in routes}
    if len(ids) != len(routes) or ids != set(trace.get('ids') or []):
        raise ValueError('全量快照的路由标识和保留列表不一致')
    attempts = [t for r in routes for t in r.get('tries') or []]
    timings = [t['net'] for t in attempts if t.get('net')]
    prompts = [r['prompt'] for r in routes if r.get('prompt')]
    provider_counts = attempt_provider_counts(routes)
    categories = ('system', 'tools', 'skills', 'memory', 'files', 'results', 'chat')
    groups = [{p.get('kind') for p in prompt.get('parts') or [] if p.get('tokens', 0) > 0} for prompt in prompts]
    totals_match = sum(bool(p.get('parts')) and sum(part.get('tokens', 0) for part in p['parts']) == p.get('tokens')
                       for p in prompts)
    history_period = f'{args.day}..{args.day}'
    links = {p: ledger_links(args.port, p, ids) for p in ('last:24h', history_period)}
    delta = read(args.port, 'trace', after=trace['seq'])
    if delta.get('pid') != trace['pid'] or (delta.get('serves') != trace.get('serves')):
        raise ValueError('取样时网关实例已变化，请重试')
    report = dict(checked_at=started, routes=len(routes), attempts=len(attempts),
                  routes_with=coverage(routes, ('done', 'model', 'order', 'left', 'tries', 'usage', 'ttft', 'firstText',
                                                'served', 'swapped', 'upstream', 'group', 'rule', 'affinity', 'prompt')),
                  multiple_candidates=sum(len(r.get('order') or []) > 1 for r in routes),
                  multiple_attempts=sum(len(r.get('tries') or []) > 1 for r in routes),
                  cross_provider_attempts_routes=provider_counts.pop('cross_provider_attempts_routes'),
                  attempt_provider_mapping=provider_counts,
                  attempts_with=coverage(attempts, ('model', 'wire', 'served', 'swapped', 'firstText', 'ttft', 'net')),
                  net_fields_present=coverage(timings, ('own', 'before', 'asks', 'pool', 'dns', 'connect', 'tls',
                                                        'reused', 'send', 'wait', 'head')),
                  prompt_fields_present=coverage(prompts, ('window', 'tokens', 'counted', 'parts')),
                  part_totals_match=totals_match,
                  prompts_with_category={k: sum(k in kinds for kinds in groups) for k in categories},
                  ledger_links=links, same_gateway_across_reads=True)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
