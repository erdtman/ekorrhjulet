import { describe, expect, it } from 'vitest';
import {
  addDays,
  diffDays,
  isoWeekday,
  isValidTimezone,
  localDate,
  localTime,
  startOfIsoWeek,
  startOfMonth,
  startOfYear,
} from './time.js';

describe('localDate', () => {
  it.each([
    ['2026-07-01T21:59:59Z', 'Europe/Stockholm', '2026-07-01'], // CEST, UTC+2
    ['2026-07-01T22:00:00Z', 'Europe/Stockholm', '2026-07-02'],
    ['2026-01-01T22:59:59Z', 'Europe/Stockholm', '2026-01-01'], // CET, UTC+1
    ['2026-01-01T23:00:00Z', 'Europe/Stockholm', '2026-01-02'],
    ['2026-07-01T06:59:00Z', 'America/Los_Angeles', '2026-06-30'],
    ['2026-07-01T10:00:00Z', 'Pacific/Kiritimati', '2026-07-02'], // UTC+14
    ['2026-07-01T18:30:00Z', 'Asia/Kolkata', '2026-07-02'], // half-hour offset
    ['2026-12-31T23:30:00Z', 'Europe/Stockholm', '2027-01-01'], // year rollover
  ])('%s in %s is %s', (instant, tz, expected) => {
    expect(localDate(new Date(instant), tz)).toBe(expected);
  });
});

describe('localTime', () => {
  it('formats 24h zero-padded, with midnight as 00:00 rather than 24:00', () => {
    expect(localTime(new Date('2026-07-01T22:00:00Z'), 'Europe/Stockholm')).toBe('00:00');
    expect(localTime(new Date('2026-07-01T05:05:00Z'), 'Europe/Stockholm')).toBe('07:05');
    expect(localTime(new Date('2026-07-01T17:30:00Z'), 'Europe/Stockholm')).toBe('19:30');
  });

  it('follows daylight saving changes', () => {
    // Sweden springs forward 02:00 -> 03:00 on 2026-03-29 and back on 2026-10-25.
    expect(localTime(new Date('2026-03-29T00:59:00Z'), 'Europe/Stockholm')).toBe('01:59');
    expect(localTime(new Date('2026-03-29T01:00:00Z'), 'Europe/Stockholm')).toBe('03:00');
    expect(localTime(new Date('2026-10-25T00:30:00Z'), 'Europe/Stockholm')).toBe('02:30');
    expect(localTime(new Date('2026-10-25T01:30:00Z'), 'Europe/Stockholm')).toBe('02:30');
  });
});

describe('isValidTimezone', () => {
  it.each(['Europe/Stockholm', 'UTC', 'America/New_York'])('accepts %s', (tz) => {
    expect(isValidTimezone(tz)).toBe(true);
  });

  it.each(['', 'Europe/Nowhere', 'not a zone', '../etc/passwd'])('rejects %j', (tz) => {
    expect(isValidTimezone(tz)).toBe(false);
  });
});

describe('calendar arithmetic', () => {
  it('adds days across month, year and leap-day boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-07-01', 0)).toBe('2026-07-01');
  });

  it('is unaffected by daylight saving days', () => {
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(diffDays('2026-03-28', '2026-03-30')).toBe(2);
    expect(diffDays('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('diffDays is signed and inverts addDays', () => {
    expect(diffDays('2026-07-01', '2026-07-01')).toBe(0);
    expect(diffDays('2026-07-02', '2026-07-01')).toBe(-1);
    for (const n of [-400, -31, -1, 1, 59, 366]) {
      expect(diffDays('2026-07-01', addDays('2026-07-01', n))).toBe(n);
    }
  });

  it('numbers weekdays Monday=1 to Sunday=7', () => {
    // 2026-06-29 is a Monday
    const week = Array.from({ length: 7 }, (_, i) => isoWeekday(addDays('2026-06-29', i)));
    expect(week).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('starts every week on Monday, including across a year boundary', () => {
    expect(startOfIsoWeek('2026-06-29')).toBe('2026-06-29'); // Monday itself
    expect(startOfIsoWeek('2026-07-05')).toBe('2026-06-29'); // Sunday belongs to the same week
    expect(startOfIsoWeek('2027-01-01')).toBe('2026-12-28');
  });

  it('finds the start of month and year', () => {
    expect(startOfMonth('2026-07-31')).toBe('2026-07-01');
    expect(startOfYear('2026-07-31')).toBe('2026-01-01');
  });
});
