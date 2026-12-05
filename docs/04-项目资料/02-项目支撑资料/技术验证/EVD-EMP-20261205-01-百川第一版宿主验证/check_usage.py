"""只读检查本机 Magpie 的时间窗与账本口径。标准输出只含计数、比率和样本覆盖。"""

import argparse
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from http.client import HTTPConnection
import json
import re
from statistics import median
from urllib.parse import urlencode


TOTAL_FIELDS = (
    'total',
    'calls',
    'errors',
    'canceled',
    'input',
    'output',
    'cache_read',
    'cache_write',
    'timed',
    'ttft_ms',
)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def totals(page):
    return {key: page.get(key, 0) for key in TOTAL_FIELDS}


def timestamp(value):
    # Go emits 0–9 fractional digits. Python 3.9 fromisoformat accepts 3 or 6.
    value = re.sub(r'\.(\d+)', lambda part: '.' + part[1][:6].ljust(6, '0'), value, count=1)
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def fetch(port, **params):
    query = urlencode(dict(via='through', computer='this', **params))
    conn = HTTPConnection('127.0.0.1', port, timeout=15)
    try:
        conn.request('GET', '/v1/magpie/usage/requests?' + query)
        resp = conn.getresponse()
        if resp.status != 200:
            raise ValueError(f'本机账本返回 HTTP {resp.status}')
        return json.load(resp)
    finally:
        conn.close()


def summary(port, period):
    page = fetch(port, period=period, limit=1)
    check(page.get('period') == period, '宿主未采纳请求的时间窗')
    check(0 <= page['calls'] <= page['total'], '请求数和行数不相容')
    check(len(page['rows']) == min(1, page['total']), '窗口首行与总行数不相容')
    return totals(page)


def inspect_day(port, day, expected):
    period = f'{day}..{day}'
    accumulated = Counter()
    coverage = Counter()
    pairs = defaultdict(Counter)
    samples = []
    hour_count = 0
    offset = pages = 0
    while offset < expected['total']:
        page = fetch(port, period=period, limit=500, offset=offset)
        check(page['period'] == period and page['offset'] == offset, '宿主分页偏移或时间窗与请求不同')
        check(totals(page) == expected, '固定日期分页期间总量改变，请重跑')
        if offset == 0:
            series = page['series']
            check(page['bucket'] == 'hour' and series, '完整自然日缺少逐小时趋势')
            hours = [timestamp(point['time']) for point in series]
            for start, following in zip(hours, hours[1:]):
                check(following - start == timedelta(hours=1), '宿主的逐小时时间点不连续')
            first, until = hours[0], hours[-1] + timedelta(hours=1)
            hour_count = len(hours)
            for key in TOTAL_FIELDS[1:]:
                check(
                    sum(point.get(key, 0) for point in series) == expected[key],
                    f'时间趋势的 {key} 与整窗统计不符',
                )
        rows = page['rows']
        check(len(rows) == min(500, expected['total'] - offset), '账本分页不完整')
        for row in rows:
            when = timestamp(row['t'])
            check(first <= when < until, '归档行不在宿主所选自然日内')
            accumulated['total'] += 1
            pair = pairs[(row.get('agent'), row.get('provider'))]
            uncached = row.get('in', 0) + row.get('out', 0)
            pair['uncached'] += uncached
            for field, key in (
                ('in', 'input'),
                ('out', 'output'),
                ('cache_read', 'cache_read'),
                ('cache_write', 'cache_write'),
            ):
                accumulated[key] += row.get(field, 0)
            if row.get('route_id'):
                coverage['with_route_id'] += 1
            if row.get('agent') and row.get('provider'):
                coverage['with_both_endpoints'] += 1
            if uncached + row.get('cache_read', 0) + row.get('cache_write', 0) > 0:
                coverage['with_token_evidence'] += 1
            if row.get('handed_on'):
                coverage['handed_on_rows'] += 1
                coverage['handed_on_uncached_tokens'] += uncached
                continue
            pair['calls'] += 1
            accumulated['calls'] += 1
            if row.get('canceled'):
                accumulated['canceled'] += 1
            elif row.get('status', 0) >= 400 or row.get('err'):
                accumulated['errors'] += 1
            elif row.get('ttft_ms', 0) > 0:
                samples.append(row['ttft_ms'])
        offset += len(rows)
        pages += 1
    accumulated['timed'] = len(samples)
    accumulated['ttft_ms'] = sum(samples)
    for key in TOTAL_FIELDS:
        check(accumulated[key] == expected[key], f'全量明细与宿主汇总的 {key} 不符')
    check(sum(pair['calls'] for pair in pairs.values()) == expected['calls'], '端点对请求数合计不符')
    check(
        sum(pair['uncached'] for pair in pairs.values()) == expected['input'] + expected['output'],
        '端点对非缓存 Token 合计不符',
    )
    # Cross-check a real pair using the host's own joint filter. Output only the count of pairs.
    named_pairs = [pair for pair in pairs if all(pair)]
    if named_pairs:
        key = max(named_pairs, key=lambda key: pairs[key]['uncached'])
        filtered = fetch(port, period=period, agent=key[0], provider=key[1], limit=1)
        check(filtered['calls'] == pairs[key]['calls'], '双条件筛选与按行配对的请求数不符')
        check(
            filtered['input'] + filtered['output'] == pairs[key]['uncached'],
            '双条件筛选与按行配对的用量不符',
        )
    answered = expected['calls'] - expected['canceled'] - expected['errors']
    denominator = answered + expected['errors']
    return dict(
        pages=pages,
        checked_hourly_buckets=hour_count,
        known_endpoint_pairs=len(named_pairs),
        host_filtered_pairs_checked=int(bool(named_pairs)),
        **expected,
        answered=answered,
        success_denominator=denominator,
        success_percent=round(100 * answered / denominator, 3) if denominator else None,
        uncached_tokens=expected['input'] + expected['output'],
        first_content_p50_ms=median(samples) if samples else None,
        **{
            name: coverage[name]
            for name in (
                'handed_on_rows',
                'handed_on_uncached_tokens',
                'with_both_endpoints',
                'with_route_id',
                'with_token_evidence',
            )
        },
    )


def inspect_feed(port):
    def read(cursor):
        page = fetch(port, cursor=cursor, limit=1)
        check(isinstance(page.get('next_cursor'), str) and page['next_cursor'], '账本增量缺少游标')
        check(len(page['rows']) + len(page['deleted']) <= 1, '账本增量超出页长')
        for item in [*page['rows'], *page['deleted']]:
            check(bool(item.get('id')) and isinstance(item.get('seq'), int), '账本增量缺少行标识或序号')
        return page

    start = read('start')
    next_page = read(start['next_cursor'])
    head = read('now')
    first = start['rows'] + start['deleted']
    following = next_page['rows'] + next_page['deleted']
    if first and following:
        check(following[0]['seq'] > first[0]['seq'], '续读游标未进入更新的账本序号')
    return dict(
        first_rows=len(start['rows']),
        next_rows=len(next_page['rows']),
        deleted_seen=len(start['deleted']) + len(next_page['deleted']),
        now_rows=len(head['rows']),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        '--day',
        type=date.fromisoformat,
        default=date.today() - timedelta(days=1),
        help='要对账的完整历史自然日，默认昨天',
    )
    parser.add_argument('--port', type=int, default=3425, help='本机 Magpie 网关端口')
    args = parser.parse_args()
    if not (1 <= args.port <= 65535) or args.day >= date.today():
        parser.error('请指定有效端口和已经结束的自然日')
    start = datetime.now().astimezone().isoformat(timespec='seconds')
    day = args.day
    prior = day - timedelta(days=1)
    day_period = f'{day}..{day}'
    periods = [
        'last:1h',
        'last:6h',
        'last:24h',
        'today',
        '7d',
        '30d',
        'all',
        day_period,
        f'{prior}..{prior}',
        f'{prior}..{day}',
        '2000-01-01..2000-01-01',
    ]
    windows = {period: summary(args.port, period) for period in periods}
    for key in TOTAL_FIELDS:
        check(
            windows[f'{prior}..{prior}'][key] + windows[day_period][key]
            == windows[f'{prior}..{day}'][key],
            f'连续两日的 {key} 与自定日期范围不符',
        )
    report = inspect_day(args.port, day, windows[day_period])
    empty = windows['2000-01-01..2000-01-01']['total'] == 0
    if empty:
        empty_report = inspect_day(args.port, date(2000, 1, 1), windows['2000-01-01..2000-01-01'])
        check(
            empty_report['success_percent'] is None and empty_report['first_content_p50_ms'] is None,
            '空数据窗口的分母与时延中位数未正确处理',
        )
    print(
        json.dumps(
            dict(
                checked_at=start,
                day=str(day),
                windows={p: dict(rows=w['total'], calls=w['calls']) for p, w in windows.items()},
                reconciliation=report,
                observed_empty_window=empty,
                usage_feed=inspect_feed(args.port),
                checks_passed=True,
            ),
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == '__main__':
    main()
