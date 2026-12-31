import type { ApiUser, Exercise, StatsPayload, TeamDetail, TodayPayload } from '../api';

const CATEGORIES: Exercise['category'][] = ['tryck', 'bal', 'ben', 'drag'];

export function exercise(category: Exercise['category'], n: number): Exercise {
  return {
    id: `${category}-${n}`,
    category,
    pool_order: n,
    name_sv: `${category} övning ${n}`,
    name_en: `${category} exercise ${n}`,
    video_url: `https://video.example/${category}-${n}`,
    notes_sv: `${category} anteckning ${n}`,
    notes_en: `${category} note ${n}`,
  };
}

/** Three exercises in each category. */
export const catalog: Exercise[] = CATEGORIES.flatMap((c) => [1, 2, 3].map((n) => exercise(c, n)));

export function user(overrides: Partial<ApiUser> = {}): ApiUser {
  return {
    id: 'u-anna',
    email: 'anna@example.com',
    display_name: 'Anna',
    timezone: 'Europe/Stockholm',
    locale: 'en',
    onboarded: true,
    reminders: [
      { slot: 1, local_time: '06:30', enabled: true },
      { slot: 2, local_time: '20:00', enabled: false },
    ],
    excluded_exercise_ids: [],
    ...overrides,
  };
}

export function today(done: Exercise['category'][] = [], overrides: Partial<TodayPayload> = {}): TodayPayload {
  return {
    today: '2026-07-01',
    items: CATEGORIES.map((category) => ({ category, exercise: exercise(category, 1), done: done.includes(category) })),
    yesterday: [],
    tomorrow: CATEGORIES.map((category) => ({ category, exercise: exercise(category, 2) })),
    done_count: done.length,
    daily_target: 4,
    ...overrides,
  };
}

export function stats(overrides: Partial<StatsPayload['stats']> = {}, heatmap: Record<string, number> = {}): StatsPayload {
  return {
    today: '2026-07-01',
    heatmap,
    stats: {
      current_streak: 0, longest_streak_all_time: 0, longest_streak_year: 0, longest_streak_month: 0,
      pct_week: 0, pct_month: 0, pct_year: 0, pct_prev_week: 0, pct_prev_month: 0, pct_prev_year: 0,
      ...overrides,
    },
  };
}

export function team(overrides: Partial<TeamDetail> = {}): TeamDetail {
  return {
    team: { id: 't1', name: 'Squirrels' },
    daily_target: 4,
    role: 'owner',
    members: [
      { user_id: 'u-anna', display_name: 'Anna', role: 'owner', joined_at: '2026-06-01T08:00:00.000Z' },
      { user_id: 'u-bo', display_name: 'Bo', role: 'member', joined_at: '2026-06-02T08:00:00.000Z' },
    ],
    leaderboard: [
      { user_id: 'u-bo', display_name: 'Bo', current_streak: 5, today_count: 4 },
      { user_id: 'u-anna', display_name: 'Anna', current_streak: 3, today_count: 1 },
    ],
    full_team_streak: 2,
    heatmap: [
      { date: '2026-06-30', active: 2, full: 2, share: 1 },
      { date: '2026-07-01', active: 2, full: 1, share: 0.5 },
    ],
    pct_week: 62.5,
    pct_month: 50,
    stream: [],
    ...overrides,
  };
}
