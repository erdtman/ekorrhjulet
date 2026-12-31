import { pool } from '../catalog.js';
import type { Repo } from '../repo.js';
import { CATEGORIES } from '../types.js';

/**
 * Logs `count` exercises (one per category, in category order) on a local day,
 * an hour apart from 06:00Z. `step` picks the position in each pool.
 */
export function logDay(repo: Repo, userId: string, date: string, count = 4, step = 0): void {
  CATEGORIES.slice(0, count).forEach((category, i) => {
    const exercises = pool(category);
    repo.insertActivity({
      user_id: userId,
      performed_on: date,
      performed_at: `${date}T${String(6 + i).padStart(2, '0')}:00:00.000Z`,
      exercise_id: exercises[step % exercises.length].id,
      note: null,
    });
  });
}
