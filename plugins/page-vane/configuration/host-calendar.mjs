import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

// Expose only the two Magpie preferences that determine its ledger windows.
export function hostCalendar(directory) {
  const fallback = { dayStart: 0 };
  if (!directory) return () => fallback;
  const file = join(directory, 'settings.json');
  let version, calendar = fallback, pending;

  async function read() {
    try {
      const { ino, mtimeMs, size } = await stat(file);
      const next = `${ino}:${mtimeMs}:${size}`;
      if (version === next) return calendar;
      const settings = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
      const hour = settings?.dayStart, name = settings?.timeZone;
      const value = { dayStart: Number.isInteger(hour) && hour >= 0 && hour <= 6 ? hour : 0 };
      if (typeof name === 'string' && /^[A-Za-z]/.test(name)) {
        try { value.timeZone = new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone; }
        catch { /* Magpie uses the system zone when the configured name is invalid. */ }
      }
      version = next;
      calendar = value;
      return value;
    } catch {
      version = undefined;
      return fallback;
    }
  }
  return () => pending ??= read().finally(() => { pending = undefined; });
}

// Subtract civil dates, not elapsed hours. A ledger day can be 23 or 25 hours.
export function ledgerDate({ timeZone, dayStart = 0 }, now = Date.now(), offset = 0) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: '2-digit',
    year: 'numeric', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const { year, month, day, hour } = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  return new Date(Date.UTC(year, month - 1, day + offset - Number(hour < dayStart))).toISOString().slice(0, 10);
}

export function resolvePeriod(period, calendar, now = Date.now()) {
  if (period === 'yesterday') {
    const date = ledgerDate(calendar, now, -1);
    return `${date}..${date}`;
  }
  if (period.includes('..')) {
    const [from, to] = period.split('..');
    const valid = s => Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
    if (!valid(from) || !valid(to) || from > to) throw Error('日期范围无效。');
  }
  return period;
}

export function checkedLedger(period, page) {
  // Older hosts did not echo the period. Modern Magpie silently normalizes
  // unknown aliases to 30d. Never combine pages for different ranges.
  if (page.period != null && page.period !== period) throw Error('Magpie 返回的时段与所选时段不符。');
  return page;
}
