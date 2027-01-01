import type { Repo } from './repo.js';
import { currentStreak, dayCredit, DayCounts } from './stats.js';
import { addDays } from './time.js';
import { DAILY_TARGET } from './types.js';

/**
 * Team metrics (§11), all derived from member data. Counting starts at each
 * member's join date; leavers drop out of active denominators while their
 * past activities remain in members' own histories.
 */

const MILESTONES = new Set([3, 7, 14, 30, 50, 100, 200, 365]);

interface MemberData {
  user_id: string;
  display_name: string;
  joined_on: string; // local-ish date derived from joined_at
  counts: DayCounts;
}

function loadMembers(repo: Repo, teamId: string, from: string): MemberData[] {
  return repo.activeMembers(teamId).map((m) => ({
    user_id: m.user_id,
    display_name: m.display_name ?? m.email.split('@')[0],
    joined_on: m.joined_at.slice(0, 10),
    counts: repo.dayCounts(m.user_id, from < m.joined_at.slice(0, 10) ? m.joined_at.slice(0, 10) : from),
  }));
}

export interface TeamDayCell {
  date: string;
  active: number;
  full: number;
  share: number; // 0..1, share of active members with a completed day
}

export function teamHeatmap(repo: Repo, teamId: string, from: string, to: string): TeamDayCell[] {
  const members = loadMembers(repo, teamId, from);
  const cells: TeamDayCell[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const active = members.filter((m) => m.joined_on <= d);
    const full = active.filter((m) => (m.counts.get(d) ?? 0) >= DAILY_TARGET).length;
    cells.push({ date: d, active: active.length, full, share: active.length ? full / active.length : 0 });
  }
  return cells;
}

export interface LeaderboardEntry {
  user_id: string;
  display_name: string;
  current_streak: number;
  today_count: number;
}

export function teamLeaderboard(repo: Repo, teamId: string, today: string): LeaderboardEntry[] {
  const members = loadMembers(repo, teamId, addDays(today, -400));
  return members
    .map((m) => ({
      user_id: m.user_id,
      display_name: m.display_name,
      current_streak: currentStreak(m.counts, today),
      today_count: m.counts.get(today) ?? 0,
    }))
    .sort((a, b) => b.current_streak - a.current_streak || b.today_count - a.today_count);
}

/** Consecutive days where every active member hit the daily target. */
export function fullTeamStreak(repo: Repo, teamId: string, today: string): number {
  const members = loadMembers(repo, teamId, addDays(today, -400));
  if (members.length === 0) return 0;
  const allFull = (d: string): boolean => {
    const active = members.filter((m) => m.joined_on <= d);
    return active.length > 0 && active.every((m) => (m.counts.get(d) ?? 0) >= DAILY_TARGET);
  };
  let day = allFull(today) ? today : addDays(today, -1);
  let streak = 0;
  while (allFull(day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}

/** Average day_credit across members and their membership days in [from, to]. */
export function teamPercentage(repo: Repo, teamId: string, from: string, to: string): number {
  const members = loadMembers(repo, teamId, from);
  let credit = 0;
  let days = 0;
  for (const m of members) {
    const start = m.joined_on > from ? m.joined_on : from;
    for (let d = start; d <= to; d = addDays(d, 1)) {
      credit += dayCredit(m.counts.get(d) ?? 0);
      days++;
    }
  }
  return days ? Math.round((credit / days) * 1000) / 10 : 0;
}

export interface StreamItem {
  type: 'activity' | 'join';
  at: string;
  user_id: string;
  display_name: string;
  exercise_id?: string;
  completed_day?: boolean;
  milestone_streak?: number;
}

/** The latest entries across the team, newest first. */
export function teamStream(repo: Repo, teamId: string, limit = 10): StreamItem[] {
  const members = repo.activeMembers(teamId);
  const items: StreamItem[] = [];
  for (const m of members) {
    const name = m.display_name ?? m.email.split('@')[0];
    items.push({ type: 'join', at: m.joined_at, user_id: m.user_id, display_name: name });
    const acts = repo.activitiesNewestFirst(m.user_id, 80);
    const counts = repo.dayCounts(m.user_id);
    for (const a of acts) {
      const nthOfDay = acts.filter((x) => x.performed_on === a.performed_on && x.performed_at <= a.performed_at).length;
      const completedDay = nthOfDay >= DAILY_TARGET;
      let milestone: number | undefined;
      if (completedDay) {
        const streak = currentStreak(counts, a.performed_on);
        if (MILESTONES.has(streak)) milestone = streak;
      }
      items.push({
        type: 'activity',
        at: a.performed_at,
        user_id: a.user_id,
        display_name: name,
        exercise_id: a.exercise_id,
        completed_day: completedDay,
        milestone_streak: milestone,
      });
    }
  }
  return items.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
}
