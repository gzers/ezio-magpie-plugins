import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { hostCalendar } from '../configuration/host-calendar.mjs';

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
