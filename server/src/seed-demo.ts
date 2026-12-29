import { join } from 'node:path';
import { config } from './config.js';
import { openDb } from './db.js';
import { Repo } from './repo.js';
import { todayPlan } from './rotation.js';
import { addDays, localDate } from './time.js';

/**
 * Dev-only demo seeder: fills the last two weeks with realistic history for a
 * user (created if missing), so yesterday/heatmap/streak views have data.
 * Days that already contain activities are left untouched. Usage:
 *
 *   npm run seed -w server -- you@example.com
 */

const email = (process.argv[2] ?? 'samuel@erdtman.se').toLowerCase();
const db = openDb(join(config.dataDir, 'app.db'));
const repo = new Repo(db);

let user = repo.findUserByEmail(email);
if (!user) {
  user = repo.createUser(email, 'Europe/Stockholm', 'sv');
  repo.updateUser(user.id, { display_name: email.split('@')[0] });
  console.log(`created user ${email}`);
}

const today = localDate(new Date(), user.timezone);
// Exercises completed per day, oldest first, ending yesterday: mostly full
// days with a couple of partials and one miss for a realistic heatmap.
const pattern = [4, 4, 3, 4, 4, 4, 0, 4, 4, 2, 4, 4, 4, 3];
const checkTimes = ['06:45', '07:10', '17:50', '19:05'];

let seeded = 0;
pattern.forEach((target, i) => {
  const day = addDays(today, i - pattern.length);
  if (repo.activitiesOnDay(user!.id, day).length > 0) return;

  for (let n = 0; n < target; n++) {
    const before = repo.activitiesNewestFirst(user!.id).filter((a) => a.performed_on < day);
    const doneToday = repo.activitiesOnDay(user!.id, day).map((a) => a.exercise_id);
    const next = todayPlan(before, doneToday).find((item) => !item.done);
    if (!next) break;
    repo.insertActivity({
      user_id: user!.id,
      performed_on: day,
      performed_at: `${day}T${checkTimes[n]}:00.000Z`,
      exercise_id: next.exercise.id,
      note: null,
    });
    seeded++;
  }
});

console.log(`seeded ${seeded} activities for ${email} over ${pattern.length} days (today ${today} untouched)`);
db.close();
