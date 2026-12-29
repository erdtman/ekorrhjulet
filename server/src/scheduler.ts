import type { Repo } from './repo.js';
import { todayPlan } from './rotation.js';
import { sendPushToUser } from './push.js';
import { localDate, localTime } from './time.js';
import { DAILY_TARGET } from './types.js';
import type { Exercise } from './types.js';

/**
 * Reminder scheduler. Ticks every minute; a reminder fires when the user's
 * local wall-clock time reaches its slot time, at most once per local day,
 * and only while fewer than DAILY_TARGET exercises are checked off today.
 * The notification names the exercises still remaining today.
 */

function exerciseName(e: Exercise, locale: string): string {
  return locale.startsWith('sv') ? e.name_sv : e.name_en;
}

export function reminderText(repo: Repo, userId: string, locale: string, today: string): { title: string; body: string } {
  const history = repo.activitiesNewestFirst(userId);
  const doneToday = repo.activitiesOnDay(userId, today).map((a) => a.exercise_id);
  const excluded = new Set(repo.getExclusions(userId));
  const remaining = todayPlan(history, doneToday, excluded).filter((item) => !item.done);
  const names = remaining.map((item) => exerciseName(item.exercise, locale)).join(' · ');
  const sv = locale.startsWith('sv');
  return {
    title: sv
      ? `${remaining.length} övningar kvar idag`
      : `${remaining.length} exercises left today`,
    body: names,
  };
}

export async function runReminderTick(repo: Repo, now = new Date()): Promise<void> {
  const reminders = repo.allEnabledReminders();
  for (const r of reminders) {
    try {
      const today = localDate(now, r.timezone);
      if (r.last_sent_on === today) continue;
      const hm = localTime(now, r.timezone);
      if (hm < r.local_time) continue;
      if (repo.countOnDay(r.user_id, today) >= DAILY_TARGET) continue;

      const { title, body } = reminderText(repo, r.user_id, r.locale, today);
      repo.markReminderSent(r.user_id, r.slot, today);
      await sendPushToUser(repo, r.user_id, { title, body, url: '/' });
    } catch (err) {
      console.error('reminder tick failed for', r.user_id, err);
    }
  }
}

export function startScheduler(repo: Repo): NodeJS.Timeout {
  const t = setInterval(() => {
    runReminderTick(repo).catch((err) => console.error('reminder tick error', err));
    repo.deleteExpiredSessions();
  }, 60_000);
  t.unref();
  return t;
}
