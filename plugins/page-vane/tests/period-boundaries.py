"""Compare Magpie's actual calendar windows with Vane on two surfaces (macOS).

VANE_BUN and PLAYWRIGHT_MODULE select the test runtimes. Pass --core --report-only
to compare 0.4.3's existing preset buttons. The full suite also uses custom dates.
"""
import argparse
from contextlib import ExitStack
from datetime import datetime, time as wall_time, timedelta, timezone
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


def free_ports():
    with ExitStack() as stack:
        sockets = [stack.enter_context(socket.socket()) for _ in range(3)]
        for sock in sockets:
            sock.bind(('127.0.0.1', 0))
        return [sock.getsockname()[1] for sock in sockets]


def start_service(stack, command, env, tmp, ready_url):
    proc = subprocess.Popen(command, env=env, cwd=tmp, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, start_new_session=True)

    def stop():
        if proc.poll() is None:
            os.killpg(proc.pid, signal.SIGTERM)
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                proc.wait()

    stack.callback(stop)
    for _ in range(120):
        try:
            with urlopen(ready_url, timeout=0.5):
                return
        except OSError:
            if proc.poll() is not None:
                raise RuntimeError(f'isolated service exited {proc.returncode}')
            time.sleep(0.1)
    raise RuntimeError('fixture startup timed out')


def run(source, zone_name, hour, historical=None, configured=True, core=False):
    zone = ZoneInfo(zone_name)
    now = datetime.now(timezone.utc)
    wall = now.astimezone(zone)
    today = wall.date() - timedelta(days=wall.hour < hour)
    yesterday = today - timedelta(days=1)
    week = today - timedelta(days=6)

    def start(day):
        return datetime.combine(day, wall_time(hour), zone).astimezone(timezone.utc)

    if historical:
        # UTC bounds are independent expected values. Each endpoint is bracketed by a real request.
        bounds = {day: (datetime.fromisoformat(a), datetime.fromisoformat(b)) for day, (a, b) in historical.items()}
        choices = {day: {'key': 'custom', 'from': day, 'to': day} for day in historical}
        periods = {day: f'{day}..{day}' for day in historical}
        instants = sorted({at + delta for a, b in bounds.values() for at in [a, b] for delta in [timedelta(seconds=-1), timedelta()]})
    else:
        bounds = {'today': (start(today), now), 'yesterday': (start(yesterday), start(today)),
                  '7d': (start(week), now), '30d': (start(today - timedelta(days=29)), now),
                  'custom': (start(yesterday), start(today))}
        periods = {'today': 'today', 'yesterday': f'{yesterday}..{yesterday}', '7d': '7d', '30d': '30d', 'custom': f'{yesterday}..{yesterday}'}
        for hours in [1, 6, 24]:
            bounds[str(hours)] = (now - timedelta(hours=hours), now)
            periods[str(hours)] = f'last:{hours}h'
        choices = {p: {'key': p} for p in periods}
        choices['custom'].update({'from': str(yesterday), 'to': str(yesterday)})
        if core:
            keys = ['today', 'yesterday', '7d', '24']
            bounds = {p: bounds[p] for p in keys}
            periods = {p: periods[p] for p in keys}
            choices = {p: choices[p] for p in keys}
        # Keep both post-boundary records in the past, even in the first few minutes of a new day.
        step = min(timedelta(minutes=10), (now - start(today)) / 3)
        instants = [start(week) - timedelta(minutes=5), start(week) + timedelta(minutes=5),
                    start(today) - timedelta(minutes=10), start(today) + step, now - step]
    rows = [{'agent': 'codex', 'model': f'p-{key}', 'route_id': key, 'provider': 'fixture',
             't': at.isoformat(), 'in': 1, 'out': 2, 'ms': 150, 'status': 200}
            for key, at in enumerate(instants, 901)]
    ids = {p: sorted(r['route_id'] for r, t in zip(rows, instants) if a <= t < b)
           for p, (a, b) in bounds.items()}
    clocks = {r['route_id']: at.astimezone(zone).strftime('%Y-%m-%d %H:%M:%S') for r, at in zip(rows, instants)}

    with ExitStack() as stack:
        tmp = Path(stack.enter_context(tempfile.TemporaryDirectory(dir='/private/tmp', prefix='vane-calendar-')))
        gateway_port, web_port, service_port = free_ports()
        env = {k: str(tmp / k) for k in ('HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'TMPDIR')}
        for folder in env.values():
            Path(folder).mkdir()
        profile = Path(env['XDG_CONFIG_HOME']) / 'magpie'
        profile.mkdir()
        if configured:
            (profile / 'settings.json').write_text(json.dumps({'timeZone': zone_name, 'dayStart': hour}))
        (profile / 'usage.jsonl').write_text(''.join(json.dumps(row) + '\n' for row in rows))
        bun = shutil.copy2(os.environ['VANE_BUN'], tmp / 'bun')
        env.update(TZ='UTC', PATH=f'{tmp}:/usr/bin:/bin', MAGPIE_NO_ACCOUNTS='1', MAGPIE_BUN=bun,
                   MAGPIE_WEB_KEY=secrets.token_hex(24), MAGPIE_ADDR=f'127.0.0.1:{gateway_port}',
                   VANE_CONFIG_FILE=str(tmp / 'vane-standalone.json'))
        policy = (f'(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "{tmp}")(literal "/dev/null"))'
                  '(deny file-read* (subpath "/Users"))(deny network*)'
                  '(allow network* (local tcp "localhost:*") (remote tcp "localhost:*"))')
        sandbox = ['/usr/bin/sandbox-exec', '-p', policy]
        gateway = f'http://127.0.0.1:{gateway_port}'
        host = os.environ.get('MAGPIE_BIN', '/Applications/magpie.app/Contents/MacOS/magpie')
        start_service(stack, sandbox + [host, 'web', '--gateway', '--no-open', '--addr', f'127.0.0.1:{web_port}'],
                      env, tmp, gateway + '/v1/magpie/route-events/snapshot')

        def ledger_ids(period):
            query = urlencode(dict(period=period, via='through', computer='this', limit=60))
            with urlopen(gateway + '/v1/magpie/usage/requests?' + query, timeout=5) as response:
                return sorted(row['route_id'] for row in json.load(response)['rows'])

        host_ids = {p: ledger_ids(request) for p, request in periods.items()}
        assert host_ids == ids, (zone_name, hour, host_ids, ids)
        package = tmp / 'package'
        shutil.copytree(source, package, ignore=shutil.ignore_patterns('tests'))
        manifest = package / 'package.json'
        data = json.loads(manifest.read_text())
        data['magpie']['page']['service']['port'] = service_port
        manifest.write_text(json.dumps(data))
        service = f'http://127.0.0.1:{service_port}/'
        start_service(stack, sandbox + [bun, str(package / 'index.mjs')], env, tmp, service)
        with urlopen(service, timeout=5) as response:
            key = re.search(r'<meta name="vane-api" content="([^"]+)"', response.read().decode()).group(1)
        channels = {}
        for resource in ('summary', 'archive'):
            req = Request(service + f'api/{resource}?window=today', headers={'X-Vane-Key': key})
            with urlopen(req, timeout=5) as response:
                value = json.load(response)
                if resource == 'archive':
                    value = value['summary']
                channels[resource] = dict(timeZone=value.get('timeZone'), dayStart=value.get('dayStart'))
        # Exercise the CLI's registered summary_get handler against this same real gateway and profile.
        cli = """import { createToolController } from './configuration/tools.mjs';
            const tools = createToolController({gateway: process.env.CALENDAR_GATEWAY, directory: process.env.CALENDAR_PROFILE});
            const {timeZone, dayStart} = await tools.summary_get.execute({window:'today'}, {});
            console.log(JSON.stringify({timeZone, dayStart}));"""
        cli_env = {**env, 'CALENDAR_GATEWAY': gateway, 'CALENDAR_PROFILE': str(profile)}
        channels['summary_get'] = json.loads(subprocess.check_output(sandbox + [bun, '-e', cli], cwd=package, env=cli_env, text=True, timeout=12))
        fixture = json.dumps(dict(service=service, choices=choices))
        probe = subprocess.run(['node', str(Path(__file__).with_suffix('.cjs'))], check=True, stdout=subprocess.PIPE,
                               text=True, timeout=100, env={**os.environ, 'VANE_CALENDAR_FIXTURE': fixture})
        views = json.loads(probe.stdout)
        mismatches = [dict(channel=channel, failures=['calendar metadata']) for channel, value in channels.items()
                      if value.get('timeZone') != zone_name or value.get('dayStart') != hour]
        for view in views:
            for p, sample in view['periods'].items():
                actual_ids = sorted(r['id'] for r in sample['rows'])
                sample['actualGatewayIDs'] = ledger_ids(sample['request'])
                sample['expectedClock'] = {str(i): clocks[i] for i in ids[p]}
                failures = []
                if sample['actualGatewayIDs'] != ids[p]:
                    failures.append('gateway period')
                if sample['metric'] != len(ids[p]):
                    failures.append('KPI')
                if actual_ids != ids[p]:
                    failures.append('visible requests')
                if any(r['clock'] != clocks[r['id']] for r in sample['rows']):
                    failures.append('wall clock')
                # Rolling hours move as the browser opens. Compare their visible wall clock using its own start.
                ui_start = datetime.fromisoformat(sample['start'].replace('Z', '+00:00'))
                rolling = p in ('1', '6', '24')
                expected_start = ui_start if rolling else bounds[p][0]
                if ui_start != expected_start or not sample['range'].startswith(expected_start.astimezone(zone).strftime('%m.%d %H:%M')):
                    failures.append('range start')
                if p == 'yesterday' or choices[p]['key'] == 'custom':
                    end_minute = (bounds[p][1] - timedelta(milliseconds=1)).astimezone(zone).strftime('%m.%d %H:%M')
                    if not sample['range'].endswith(end_minute):
                        failures.append('range end')
                if failures:
                    mismatches.append(dict(engine=view['engine'], scope=view['scope'], period=p, failures=failures))
        print(json.dumps(dict(zone=zone_name, dayStart=hour, configured=configured, now=now.isoformat(), processZone='UTC',
                              instants=[r['t'] for r in rows], hostIDs=host_ids, hostStart={p: a.isoformat() for p, (a, _) in bounds.items()},
                              channels=channels, ui=views, mismatches=mismatches), ensure_ascii=False), flush=True)
        return len(mismatches)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--report-only', action='store_true')
    parser.add_argument('--core', action='store_true', help='compare today, yesterday, 7 days and 24 hours only')
    args = parser.parse_args()
    # Keep a date-line case even when this command runs at a different UTC hour.
    other = 'Pacific/Honolulu' if datetime.now(timezone.utc).hour < 14 else 'Pacific/Kiritimati'
    failed = sum(run(args.source, zone, hour, configured=(hour != 0), core=args.core) for zone, hour in [('UTC', 0), ('UTC', 4), (other, 4)])
    if args.core:
        raise SystemExit(1 if failed and not args.report_only else 0)
    # At 04:00 the previous business day lasts 23 or 25 hours. A cut inside a
    # DST gap/fold also checks Magpie's choice of instant when the hour is ambiguous.
    ny = 'America/New_York'
    failed += run(args.source, ny, 4, {'2026-03-07': ('2026-03-07T09:00:00+00:00', '2026-03-08T08:00:00+00:00'),
                                      '2026-10-31': ('2026-10-31T08:00:00+00:00', '2026-11-01T09:00:00+00:00')})
    failed += run(args.source, ny, 2, {'2026-03-08': ('2026-03-08T06:00:00+00:00', '2026-03-09T05:00:00+00:00')})
    failed += run(args.source, ny, 1, {'2026-11-01': ('2026-11-01T05:00:00+00:00', '2026-11-02T06:00:00+00:00')})
    raise SystemExit(1 if failed and not args.report_only else 0)
