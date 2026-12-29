/** Date/time helpers. A "day" is bounded by the user's IANA timezone. */

const dateFmtCache = new Map<string, Intl.DateTimeFormat>();

function fmtFor(tz: string, opts: Intl.DateTimeFormatOptions, key: string): Intl.DateTimeFormat {
  const cacheKey = `${key}:${tz}`;
  let fmt = dateFmtCache.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, ...opts });
    dateFmtCache.set(cacheKey, fmt);
  }
  return fmt;
}

/** Local calendar date (YYYY-MM-DD) of a UTC instant in the given timezone. */
export function localDate(instant: Date, tz: string): string {
  return fmtFor(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'd').format(instant);
}

/** Local wall-clock time (HH:MM) of a UTC instant in the given timezone. */
export function localTime(instant: Date, tz: string): string {
  return fmtFor(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, 't').format(instant);
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Add days to a YYYY-MM-DD date string (calendar arithmetic, tz-free). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Difference in days between two YYYY-MM-DD dates (b - a). */
export function diffDays(a: string, b: string): number {
  const da = new Date(`${a}T00:00:00Z`).getTime();
  const db = new Date(`${b}T00:00:00Z`).getTime();
  return Math.round((db - da) / 86_400_000);
}

/** ISO weekday 1 (Monday) .. 7 (Sunday) for a YYYY-MM-DD date. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Monday of the ISO week containing the given date. */
export function startOfIsoWeek(date: string): string {
  return addDays(date, 1 - isoWeekday(date));
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function startOfYear(date: string): string {
  return `${date.slice(0, 4)}-01-01`;
}
