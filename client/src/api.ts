/** Typed API client. All requests hit the same-origin /api (Vite proxies in dev). */

export interface ApiUser {
  id: string;
  email: string;
  display_name: string | null;
  timezone: string;
  locale: string;
  onboarded: boolean;
  reminders: ReminderSetting[];
  excluded_exercise_ids: string[];
}

export interface ReminderSetting {
  slot: 1 | 2;
  local_time: string;
  enabled: boolean;
}

export interface Exercise {
  id: string;
  category: 'tryck' | 'bal' | 'ben' | 'drag';
  pool_order: number;
  name_sv: string;
  name_en: string;
  video_url: string;
  notes_sv: string;
  notes_en: string;
}

export interface TodayItem {
  category: Exercise['category'];
  exercise: Exercise;
  done: boolean;
}

export interface TodayPayload {
  today: string;
  items: TodayItem[];
  yesterday: TodayItem[];
  tomorrow: { category: Exercise['category']; exercise: Exercise }[];
  done_count: number;
  daily_target: number;
}

export interface Activity {
  id: string;
  performed_on: string;
  performed_at: string;
  exercise_id: string;
  note: string | null;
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

export interface StatsPayload {
  today: string;
  heatmap: Record<string, number>;
  stats: UserStats;
}

export interface TeamSummary {
  id: string;
  name: string;
  role: string;
  member_count: number;
}

export interface TeamDayCell {
  date: string;
  active: number;
  full: number;
  share: number;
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

export interface TeamDetail {
  team: { id: string; name: string };
  daily_target: number;
  role: string;
  members: { user_id: string; display_name: string; role: string; joined_at: string }[];
  leaderboard: { user_id: string; display_name: string; current_streak: number; today_count: number }[];
  full_team_streak: number;
  heatmap: TeamDayCell[];
  pct_week: number;
  pct_month: number;
  stream: StreamItem[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    let code = 'unknown';
    try {
      code = (await res.json()).error ?? 'unknown';
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, code);
  }
  return res.json() as Promise<T>;
}

export const api = {
  requestOtp: (email: string, locale: string) => request<{ ok: true }>('POST', '/auth/request-otp', { email, locale }),
  verifyOtp: (email: string, code: string, timezone: string, locale: string, device: string) =>
    request<{ user: ApiUser; created: boolean }>('POST', '/auth/verify-otp', { email, code, timezone, locale, device }),
  logout: () => request<{ ok: true }>('POST', '/auth/logout'),

  me: () => request<{ user: ApiUser }>('GET', '/me'),
  updateMe: (fields: Partial<Pick<ApiUser, 'display_name' | 'timezone' | 'locale'>>) =>
    request<{ user: ApiUser }>('PUT', '/me', fields),
  updateReminders: (reminders: ReminderSetting[]) => request<{ user: ApiUser }>('PUT', '/me/reminders', { reminders }),
  updateExercises: (excluded_exercise_ids: string[]) =>
    request<{ user: ApiUser }>('PUT', '/me/exercises', { excluded_exercise_ids }),

  catalog: () => request<{ exercises: Exercise[] }>('GET', '/catalog'),
  today: () => request<TodayPayload>('GET', '/today'),
  /** Logs for today, or for yesterday if given that date. */
  logActivity: (category: Exercise['category'], performed_on?: string) =>
    request<TodayPayload & { activity: Activity }>('POST', '/activities', { category, performed_on }),
  dayActivities: (date: string) => request<{ activities: Activity[] }>('GET', `/activities/day/${date}`),
  stats: () => request<StatsPayload>('GET', '/stats'),

  pushPublicKey: () => request<{ key: string }>('GET', '/push/public-key'),
  pushSubscribe: (subscription: PushSubscriptionJSON, device: string) =>
    request<{ ok: true }>('POST', '/push/subscribe', { subscription, device }),
  pushUnsubscribe: (endpoint: string) => request<{ ok: true }>('POST', '/push/unsubscribe', { endpoint }),

  teams: () => request<{ teams: TeamSummary[] }>('GET', '/teams'),
  createTeam: (name: string) => request<{ team: { id: string } }>('POST', '/teams', { name }),
  teamDetail: (id: string) => request<TeamDetail>('GET', `/teams/${id}`),
  memberStats: (teamId: string, userId: string) =>
    request<StatsPayload & { user: { id: string; display_name: string } }>(
      'GET',
      `/teams/${teamId}/members/${userId}/stats`,
    ),
  invite: (teamId: string, email: string) => request<{ ok: true }>('POST', `/teams/${teamId}/invites`, { email }),
  leaveTeam: (teamId: string) => request<{ ok: true }>('POST', `/teams/${teamId}/leave`),
  removeMember: (teamId: string, userId: string) => request<{ ok: true }>('DELETE', `/teams/${teamId}/members/${userId}`),

  inviteInfo: (token: string) =>
    request<{ team_name: string; inviter_name: string; email: string; valid: boolean; expired: boolean }>(
      'GET',
      `/invites/${token}`,
    ),
  acceptInvite: (token: string) => request<{ team_id: string }>('POST', `/invites/${token}/accept`),
};
