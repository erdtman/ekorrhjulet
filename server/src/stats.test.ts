import { describe, expect, it } from 'vitest';
import { computeStats, currentStreak, dayState, longestStreak, percentage } from './stats.js';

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
});
