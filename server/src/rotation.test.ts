import { describe, expect, it } from 'vitest';
import { pool } from './catalog.js';
import { nextExerciseInCategory, todayPlan } from './rotation.js';
import type { HistoryEntry } from './rotation.js';

const tryck = pool('tryck');
const bal = pool('bal');
const ben = pool('ben');
const drag = pool('drag');

const h = (...ids: string[]): HistoryEntry[] => ids.map((exercise_id) => ({ exercise_id }));

describe('rotation engine', () => {
  it('defaults to the first exercise of each pool with no history', () => {
    const plan = todayPlan([], []);
    expect(plan.map((i) => i.exercise.id)).toEqual([tryck[0].id, bal[0].id, ben[0].id, drag[0].id]);
    expect(plan.every((i) => !i.done)).toBe(true);
  });

  it('marks categories checked off today as done, keeping the completed exercise', () => {
    const history = h(bal[0].id, tryck[0].id); // newest first, both done today
    const plan = todayPlan(history, [tryck[0].id, bal[0].id]);
    const byCat = Object.fromEntries(plan.map((i) => [i.category, i]));
    expect(byCat.tryck.done).toBe(true);
    expect(byCat.tryck.exercise.id).toBe(tryck[0].id);
    expect(byCat.bal.done).toBe(true);
    expect(byCat.ben.done).toBe(false);
    expect(byCat.ben.exercise.id).toBe(ben[0].id);
  });

  it('advances each category pool independently', () => {
    // tryck done twice historically, ben once, nothing today
    const history = h(tryck[1].id, ben[0].id, tryck[0].id);
    const plan = todayPlan(history, []);
    const byCat = Object.fromEntries(plan.map((i) => [i.category, i]));
    expect(byCat.tryck.exercise.id).toBe(tryck[2].id);
    expect(byCat.ben.exercise.id).toBe(ben[1].id);
    expect(byCat.bal.exercise.id).toBe(bal[0].id);
    expect(byCat.drag.exercise.id).toBe(drag[0].id);
  });

  it('wraps at the end of a pool', () => {
    const lastBal = bal[bal.length - 1];
    expect(nextExerciseInCategory(h(lastBal.id), 'bal').id).toBe(bal[0].id);
  });

  it('derives position from the most recent completion in each category', () => {
    const history = h(drag[3].id, drag[1].id, drag[0].id);
    expect(nextExerciseInCategory(history, 'drag').id).toBe(drag[4].id);
  });
});

describe('exercise exclusions', () => {
  it('skips excluded exercises while keeping pool position', () => {
    const excluded = new Set([tryck[1].id, tryck[2].id]);
    expect(nextExerciseInCategory(h(tryck[0].id), 'tryck', excluded).id).toBe(tryck[3].id);
  });

  it('wraps past excluded exercises at the end of the pool', () => {
    const last = ben[ben.length - 1];
    const excluded = new Set([ben[0].id]);
    expect(nextExerciseInCategory(h(last.id), 'ben', excluded).id).toBe(ben[1].id);
  });

  it('advances from a last-completed exercise that is now excluded', () => {
    const excluded = new Set([bal[1].id]);
    expect(nextExerciseInCategory(h(bal[1].id), 'bal', excluded).id).toBe(bal[2].id);
  });

  it('applies exclusions to the whole today plan', () => {
    const excluded = new Set([tryck[0].id, drag[0].id]);
    const plan = todayPlan([], [], excluded);
    const byCat = Object.fromEntries(plan.map((i) => [i.category, i.exercise.id]));
    expect(byCat.tryck).toBe(tryck[1].id);
    expect(byCat.drag).toBe(drag[1].id);
    expect(byCat.bal).toBe(bal[0].id);
  });
});
