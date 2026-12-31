import { describe, expect, it } from 'vitest';
import { computeStats, currentStreak, dayCredit, dayState, longestStreak, percentage } from './stats.js';
import { addDays } from './time.js';

// DAILY_TARGET = 4 (one exercise per category per day)

const counts = (entries: [string, number][]) => new Map(entries);

describe('day state', () => {
  it('classifies full / half / missed / future', () => {
    expect(dayState(4, '2026-07-01', '2026-07-02')).toBe('full');
    expect(dayState(5, '2026-07-01', '2026-07-02')).toBe('full');
    expect(dayState(3, '2026-07-01', '2026-07-02')).toBe('half');
    expect(dayState(1, '2026-07-01', '2026-07-02')).toBe('half');
    expect(dayState(0, '2026-07-01', '2026-07-02')).toBe('missed');
    expect(dayState(0, '2026-07-03', '2026-07-02')).toBe('future');
  });
});

describe('dayCredit', () => {
  it('is linear up to the daily target and capped at 1', () => {
    expect([0, 1, 2, 3, 4, 5].map(dayCredit)).toEqual([0, 0.25, 0.5, 0.75, 1, 1]);
  });
});

/** Full days for every date in [from, to]. */
function fullDays(from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  for (let d = from; d <= to; d = addDays(d, 1)) out.set(d, 4);
  return out;
}

describe('currentStreak', () => {
  it('counts consecutive full days ending today', () => {
    const c = counts([
      ['2026-06-30', 4],
      ['2026-07-01', 4],
      ['2026-07-02', 4],
    ]);
    expect(currentStreak(c, '2026-07-02')).toBe(3);
  });

  it('does not break on an in-progress today', () => {
    const c = counts([
      ['2026-06-30', 4],
      ['2026-07-01', 4],
      ['2026-07-02', 2],
    ]);
    expect(currentStreak(c, '2026-07-02')).toBe(2);
  });

  it('partial days break the streak', () => {
    const c = counts([
      ['2026-06-29', 4],
      ['2026-06-30', 3],
      ['2026-07-01', 4],
      ['2026-07-02', 4],
    ]);
    expect(currentStreak(c, '2026-07-02')).toBe(2);
  });

  it('is zero with no full days', () => {
    expect(currentStreak(counts([]), '2026-07-02')).toBe(0);
  });

  it('is zero when both today and yesterday are incomplete, however long the run before', () => {
    expect(currentStreak(fullDays('2026-06-01', '2026-06-30'), '2026-07-02')).toBe(0);
  });

  it('runs across month and year boundaries', () => {
    expect(currentStreak(fullDays('2025-12-20', '2026-01-10'), '2026-01-10')).toBe(22);
  });

  it('ignores activity dated after today', () => {
    // e.g. a user who logged in a timezone ahead of the one being evaluated
    expect(currentStreak(fullDays('2026-07-01', '2026-07-03'), '2026-07-02')).toBe(2);
  });
});

describe('longestStreak', () => {
  it('finds the longest run in a window', () => {
    const c = counts([
      ['2026-06-01', 4],
      ['2026-06-02', 4],
      ['2026-06-03', 4],
      ['2026-06-05', 4],
      ['2026-06-06', 4],
    ]);
    expect(longestStreak(c, '2026-06-01', '2026-06-30')).toBe(3);
  });

  it('only counts days inside the window, endpoints included', () => {
    const c = fullDays('2026-05-20', '2026-06-10');
    expect(longestStreak(c, '2026-06-01', '2026-06-30')).toBe(10);
    expect(longestStreak(c, '2026-06-10', '2026-06-10')).toBe(1);
  });

  it('is zero for an inverted window or no full days', () => {
    expect(longestStreak(fullDays('2026-06-01', '2026-06-30'), '2026-06-30', '2026-06-01')).toBe(0);
    expect(longestStreak(counts([['2026-06-01', 3]]), '2026-06-01', '2026-06-30')).toBe(0);
  });
});

describe('percentage', () => {
  it('averages day_credit = min(exercises, 4)/4 over elapsed days', () => {
    const c = counts([
      ['2026-07-01', 4], // 1.0
      ['2026-07-02', 2], // 0.5
      ['2026-07-03', 1], // 0.25
    ]);
    // window of 4 days: (1 + 0.5 + 0.25 + 0) / 4 = 43.75 -> rounded to 43.8
    expect(percentage(c, '2026-07-01', '2026-07-04')).toBe(43.8);
  });

  it('caps extra check-offs at the daily target', () => {
    const c = counts([['2026-07-01', 9]]);
    expect(percentage(c, '2026-07-01', '2026-07-01')).toBe(100);
  });

  it('is zero for an empty or inverted range', () => {
    expect(percentage(counts([]), '2026-07-01', '2026-07-31')).toBe(0);
    expect(percentage(counts([['2026-07-01', 4]]), '2026-07-02', '2026-07-01')).toBe(0);
  });

  it('rounds to one decimal', () => {
    expect(percentage(counts([['2026-07-01', 4]]), '2026-07-01', '2026-07-03')).toBe(33.3);
    expect(percentage(fullDays('2026-07-01', '2026-07-02'), '2026-07-01', '2026-07-03')).toBe(66.7);
  });
});

describe('computeStats', () => {
  it('produces streaks and period percentages', () => {
    // Wednesday 2026-07-01; week starts Monday 2026-06-29
    const c = counts([
      ['2026-06-29', 4],
      ['2026-06-30', 4],
      ['2026-07-01', 4],
    ]);
    const s = computeStats(c, '2026-07-01', '2026-06-29');
    expect(s.current_streak).toBe(3);
    expect(s.longest_streak_all_time).toBe(3);
    expect(s.pct_week).toBe(100);
    expect(s.longest_streak_month).toBe(1); // only 2026-07-01 is in July
  });

  it('reports zeros, not NaN, for a user with no activity', () => {
    const s = computeStats(counts([]), '2026-07-01', null);
    for (const [key, value] of Object.entries(s)) expect(value, key).toBe(0);
  });

  it('separates current from previous week, month and year', () => {
    // Thursday 2026-01-15: week from 01-12, previous week 01-05..01-11,
    // previous month and year are both 2025-12 / 2025.
    const c = counts([
      ['2026-01-12', 4], // this week
      ['2026-01-05', 4], // previous week
      ['2025-12-01', 4], // previous month and year
    ]);
    const s = computeStats(c, '2026-01-15', '2025-12-01');
    expect(s.pct_week).toBe(25); // 1 of 4 elapsed days
    expect(s.pct_prev_week).toBe(14.3); // 1 of 7
    expect(s.pct_month).toBe(13.3); // 2 of 15
    expect(s.pct_year).toBe(13.3);
    expect(s.pct_prev_month).toBe(3.2); // 1 of 31
    expect(s.pct_prev_year).toBe(0.3); // 1 of 365
  });

  it('handles March, whose previous month is a short February', () => {
    const feb = computeStats(fullDays('2026-02-01', '2026-02-28'), '2026-03-31', '2026-02-01');
    expect(feb.pct_prev_month).toBe(100);
    expect(feb.pct_month).toBe(0);
    const leap = computeStats(fullDays('2028-02-01', '2028-02-28'), '2028-03-31', '2028-02-01');
    expect(leap.pct_prev_month).toBe(96.6); // 28 of 29
  });

  it('clips month and year streaks at their period start while all-time spans them', () => {
    const s = computeStats(fullDays('2025-12-25', '2026-02-10'), '2026-02-10', '2025-12-25');
    expect(s.current_streak).toBe(48);
    expect(s.longest_streak_all_time).toBe(48);
    expect(s.longest_streak_year).toBe(41);
    expect(s.longest_streak_month).toBe(10);
  });
});
