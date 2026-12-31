import { describe, expect, it } from 'vitest';
import { addDays, formatDate, formatTime, isoWeekday, monthLabel, startOfIsoWeek } from './dates';

describe('calendar helpers', () => {
  it('adds days across month, year, leap-day and DST boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('uses Monday-start weeks', () => {
    expect(isoWeekday('2026-06-29')).toBe(1);
    expect(isoWeekday('2026-07-05')).toBe(7);
    expect(startOfIsoWeek('2026-07-05')).toBe('2026-06-29');
    expect(startOfIsoWeek('2026-06-29')).toBe('2026-06-29');
  });
});

describe('formatting', () => {
  it('formats dates in the given language without shifting the day', () => {
    expect(formatDate('2026-07-01', 'en')).toBe('Jul 1, 2026');
    expect(formatDate('2026-07-01', 'sv')).toBe('1 juli 2026');
  });

  it('formats times 12h in English and 24h in Swedish', () => {
    expect(formatTime('2026-07-01T17:05:00.000Z', 'en')).toMatch(/^5:05\sPM$/);
    expect(formatTime('2026-07-01T17:05:00.000Z', 'sv')).toBe('17:05');
  });

  it('labels months', () => {
    expect(monthLabel('2026-05-01', 'en')).toBe('May');
    expect(monthLabel('2026-05-01', 'sv')).toBe('maj');
  });
});
