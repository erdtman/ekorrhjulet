export type Category = 'tryck' | 'bal' | 'ben' | 'drag';

export const CATEGORIES: Category[] = ['tryck', 'bal', 'ben', 'drag'];

/** One exercise per category per day. */
export const DAILY_TARGET = 4;

export interface Exercise {
  id: string;
  category: Category;
  pool_order: number;
  name_sv: string;
  name_en: string;
  video_url: string;
  notes_sv: string;
  notes_en: string;
}

export interface User {
  id: string;
  email: string;
  display_name: string | null;
  timezone: string;
  locale: string;
  created_at: string;
}

/** One checked-off exercise. Append-only (no edit/delete); may be logged the day after. */
export interface Activity {
  id: string;
  user_id: string;
  performed_on: string; // local date YYYY-MM-DD
  performed_at: string; // UTC ISO, when it was checked off: a day after performed_on if logged late
  exercise_id: string;
  note: string | null;
}

export interface Reminder {
  user_id: string;
  slot: 1 | 2;
  local_time: string; // HH:MM
  enabled: boolean;
  last_sent_on: string | null;
}

export interface Team {
  id: string;
  name: string;
  created_at: string;
}

export interface TeamMembership {
  team_id: string;
  user_id: string;
  role: 'owner' | 'member';
  joined_at: string;
  left_at: string | null;
}
