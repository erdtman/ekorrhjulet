import { addDays, diffDays, startOfIsoWeek, startOfMonth, startOfYear } from './time.js';
import { DAILY_TARGET } from './types.js';

/**
 * Streaks & percentages (§9). All pure functions over a map of
 * local date (YYYY-MM-DD) -> activity count, evaluated at a local "today".
 */

export type DayCounts = Map<string, number>;

export function dayCredit(count: number): number {
  return Math.min(count, DAILY_TARGET) / DAILY_TARGET;
}

export type DayState = 'full' | 'half' | 'missed' | 'future';

export function dayState(count: number, date: string, today: string): DayState {
  if (date > today) return 'future';
  if (count >= DAILY_TARGET) return 'full';
  if (count >= 1) return 'half';
  return 'missed';
}

function isFull(counts: DayCounts, date: string): boolean {
  return (counts.get(date) ?? 0) >= DAILY_TARGET;
}

/**
 * Current streak: consecutive full days ending today — or ending yesterday if
 * today isn't full yet (an in-progress day doesn't break the streak).
 */
export function currentStreak(counts: DayCounts, today: string): number {
  let day = isFull(counts, today) ? today : addDays(today, -1);
  let streak = 0;
  while (isFull(counts, day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}

/** Longest run of consecutive full days within [from, to]. */
export function longestStreak(counts: DayCounts, from: string, to: string): number {
  let longest = 0;
  let run = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (isFull(counts, day)) {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  return longest;
}

/** Average day_credit over [from, to] inclusive, as 0–100. Empty range -> 0. */
export function percentage(counts: DayCounts, from: string, to: string): number {
  if (to < from) return 0;
  const days = diffDays(from, to) + 1;
  let credit = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    credit += dayCredit(counts.get(day) ?? 0);
  }
  return Math.round((credit / days) * 1000) / 10;
}

export interface UserStats {
  current_streak: number;
  longest_streak_all_time: number;
  longest_streak_year: number;
  longest_streak_month: number;
  pct_week: number;
  pct_month: number;
  pct_year: number;
  pct_prev_week: number;
  pct_prev_month: number;
  pct_prev_year: number;
}

export function computeStats(counts: DayCounts, today: string, firstActivityDate: string | null): UserStats {
  const first = firstActivityDate ?? today;
  const weekStart = startOfIsoWeek(today);
  const monthStart = startOfMonth(today);
  const yearStart = startOfYear(today);
  const prevWeekStart = addDays(weekStart, -7);
  const prevMonthEnd = addDays(monthStart, -1);
  const prevMonthStart = startOfMonth(prevMonthEnd);
  const prevYearStart = `${Number(today.slice(0, 4)) - 1}-01-01`;
  const prevYearEnd = `${Number(today.slice(0, 4)) - 1}-12-31`;

  return {
    current_streak: currentStreak(counts, today),
    longest_streak_all_time: longestStreak(counts, first, today),
    longest_streak_year: longestStreak(counts, yearStart, today),
    longest_streak_month: longestStreak(counts, monthStart, today),
    pct_week: percentage(counts, weekStart, today),
    pct_month: percentage(counts, monthStart, today),
    pct_year: percentage(counts, yearStart, today),
    pct_prev_week: percentage(counts, prevWeekStart, addDays(weekStart, -1)),
    pct_prev_month: percentage(counts, prevMonthStart, prevMonthEnd),
    pct_prev_year: percentage(counts, prevYearStart, prevYearEnd),
  };
}
