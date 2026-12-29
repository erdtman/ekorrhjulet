import { CATALOG_BY_ID, pool } from './catalog.js';
import { CATEGORIES } from './types.js';
import type { Category, Exercise } from './types.js';

/**
 * Rotation engine: each category pool rotates independently, and the position
 * is derived from the activity log, never stored. Input: activity history
 * ordered newest-first. Default with no history: first exercise of each pool.
 */

export interface HistoryEntry {
  exercise_id: string;
}

export interface TodayItem {
  category: Category;
  exercise: Exercise;
  done: boolean;
}

/** Most recently completed exercise in a category, or null if none logged yet. */
export function lastExerciseInCategory(newestFirst: HistoryEntry[], category: Category): Exercise | null {
  for (const entry of newestFirst) {
    const ex = CATALOG_BY_ID.get(entry.exercise_id);
    if (ex && ex.category === category) return ex;
  }
  return null;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Advance from a position in the full pool, skipping user-excluded exercises
 * (wrapping). Position is kept in the full pool so re-enabling an exercise
 * later doesn't scramble the rotation.
 */
function advanceFrom(category: Category, fromIndex: number, excluded: ReadonlySet<string>): Exercise {
  const full = pool(category);
  if (full.length === 0) throw new Error(`empty pool for category ${category}`);
  for (let i = 1; i <= full.length; i++) {
    const candidate = full[(fromIndex + i) % full.length];
    if (!excluded.has(candidate.id)) return candidate;
  }
  return full[(fromIndex + 1) % full.length]; // everything excluded: ignore exclusions
}

export function nextExerciseInCategory(newestFirst: HistoryEntry[], category: Category, excluded: ReadonlySet<string> = NONE): Exercise {
  const last = lastExerciseInCategory(newestFirst, category);
  const fromIndex = last ? pool(category).findIndex((e) => e.id === last.id) : -1;
  return advanceFrom(category, fromIndex, excluded);
}

/** The exercise following the given one in its category pool (wrapping). */
export function exerciseAfter(e: Exercise, excluded: ReadonlySet<string> = NONE): Exercise {
  const fromIndex = pool(e.category).findIndex((x) => x.id === e.id);
  return advanceFrom(e.category, fromIndex, excluded);
}

/**
 * Today's plan: one item per category. A category already checked off today
 * shows the completed exercise; the rest show the next prescribed one.
 */
export function todayPlan(newestFirst: HistoryEntry[], doneTodayExerciseIds: string[], excluded: ReadonlySet<string> = NONE): TodayItem[] {
  const doneByCategory = new Map<Category, Exercise>();
  for (const id of doneTodayExerciseIds) {
    const ex = CATALOG_BY_ID.get(id);
    if (ex && !doneByCategory.has(ex.category)) doneByCategory.set(ex.category, ex);
  }
  return CATEGORIES.map((category) => {
    const done = doneByCategory.get(category);
    if (done) return { category, exercise: done, done: true };
    return { category, exercise: nextExerciseInCategory(newestFirst, category, excluded), done: false };
  });
}
