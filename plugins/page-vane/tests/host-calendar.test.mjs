import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { hostCalendar, checkedLedger, ledgerDate, resolvePeriod } from '../configuration/host-calendar.mjs';

test('calendar prefers the two supported Magpie settings and follows file replacement or removal', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'vane-host-calendar-'));
  const file = join(folder, 'settings.json');
  try {
    expect(await hostCalendar()()).toEqual({ dayStart: 0 });
    const read = hostCalendar(folder);
    expect(await read()).toEqual({ dayStart: 0 });
    await writeFile(file, JSON.stringify({ timeZone: 'Pacific/Honolulu', dayStart: 4, unrelated: 'synthetic' }));
    expect(await read()).toEqual({ timeZone: 'Pacific/Honolulu', dayStart: 4 });
    await writeFile(file + '.tmp', JSON.stringify({ timeZone: 'America/New_York', dayStart: 6 }));
    await rename(file + '.tmp', file);
    expect(await read()).toEqual({ timeZone: 'America/New_York', dayStart: 6 });
    await writeFile(file, JSON.stringify({ timeZone: 'unknown/fixture', dayStart: 15 }));
    expect(await read()).toEqual({ dayStart: 0 });
    await rm(file);
    expect(await read()).toEqual({ dayStart: 0 });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('a custom deep link survives the first render before the host time zone arrives', async () => {
  const context = vm.createContext({});
  const evaluate = code => vm.runInContext(code, context);
  evaluate(await readFile(new URL('../page/periods.js', import.meta.url), 'utf8'));
  evaluate(`Date.now = () => Date.parse('2026-12-07T18:00:00Z'); setDisplayZone('UTC')`);
  const custom = `readPeriod('custom', '2026-12-08', '2026-12-08')`;
  // Tomorrow in UTC is already December 8 in the host's chosen zone.
  expect(evaluate(`${custom}.key`)).toBe('custom');
  evaluate(`calendarReady = true; setDisplayZone('Pacific/Kiritimati', 4)`);
  expect(evaluate(`new Date(${custom}.start).toISOString()`)).toBe('2026-12-07T14:00:00.000Z');
  expect(evaluate(`readPeriod('custom', '2026-12-09', '2026-12-09').key`)).toBe('24');
  evaluate(`setDisplayZone('America/New_York', 4); Date.now = () => Date.parse('2026-03-08T09:00:00Z')`);
  expect(evaluate(`new Date(readPeriod('7d').start).toISOString()`)).toBe('2026-03-02T09:00:00.000Z');
  expect(evaluate(`new Date(readPeriod('30d').start).toISOString()`)).toBe('2026-02-07T09:00:00.000Z');
  expect(evaluate(`new Date(readPeriod('24').start).toISOString()`)).toBe('2026-03-07T09:00:00.000Z');
  expect(evaluate(`clockStamp(Date.now())`)).toBe('05:00:00');
});

import { createToolController } from '../configuration/tools.mjs';

test('civil yesterday agrees with the page before and after dayStart, including 23/25 hour days', async () => {
  const ctx = vm.createContext({});
  vm.runInContext(await readFile(new URL('../page/periods.js', import.meta.url), 'utf8'), ctx);
  for (const [timeZone, dayStart, stamp, expected] of [
    ['Asia/Shanghai', 4, '2026-01-01T03:59:59+08:00', '2025-12-31'],
    ['Asia/Shanghai', 4, '2026-01-01T04:00:00+08:00', '2026-01-01'],
    ['America/New_York', 4, '2026-03-08T07:30:00Z', '2026-03-07'],
    ['America/New_York', 4, '2026-03-08T08:00:00Z', '2026-03-08'],
    ['America/New_York', 1, '2026-11-01T06:30:00Z', '2026-11-01'],
    ['Pacific/Kiritimati', 0, '2028-02-29T10:00:00Z', '2028-03-01'],
  ]) {
    const calendar = {timeZone, dayStart}, now = Date.parse(stamp);
    expect(ledgerDate(calendar,now)).toBe(expected);
    vm.runInContext(`Date.now=()=>${now};setDisplayZone('${timeZone}',${dayStart})`, ctx);
    const period = resolvePeriod('yesterday',calendar,now);
    expect(period).toBe(vm.runInContext("readPeriod('yesterday').request",ctx));
    expect(resolvePeriod('last:24h',calendar,now)).toBe('last:24h');
    expect(()=>checkedLedger(period,{period:'30d'})).toThrow();
  }
  expect(()=>resolvePeriod('2026-02-30..2026-03-01',{})).toThrow();
});

test('CLI resolves yesterday before every ledger query and rejects a silent 30d fallback', async () => {
  let wrong = false;
  const seen = [];
  const host = Bun.serve({port:0,hostname:'127.0.0.1',fetch(req){
    const params=new URL(req.url).searchParams, period=params.get('period');
    seen.push(period);
    const offset=Number(params.get('offset')), limit=Number(params.get('limit'));
    const rows=Array.from({length:64},(_,i)=>({route_id:100+i,t:new Date(1700000000000-i).toISOString(),status:200}));
    return Response.json({period:wrong?'30d':period,rows:rows.slice(offset,offset+limit),total:64,calls:64});
  }});
  try {
    const tools=createToolController({gateway:host.url}), query={window:'yesterday'};
    const period=resolvePeriod(query.window,{});
    const first=await tools.requests_list.execute(query,{});
    const next=await tools.requests_list.execute({...query,cursor:first.cursor},{});
    expect(first.requests.length+next.requests.length).toBe(64);
    expect((await tools.summary_get.execute(query,{})).period).toBe(period);
    expect(seen).toEqual([period,period,period]);
    wrong=true;
    await expect(tools.summary_get.execute(query,{})).rejects.toThrow('时段');
    await expect(tools.requests_list.execute({...query,cursor:first.cursor},{})).rejects.toThrow('时段');
  } finally { host.stop(true); }
});
