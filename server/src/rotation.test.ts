import { describe, expect, it } from 'vitest';
import { pool } from './catalog.js';
import { exerciseAfter, lastExerciseInCategory, nextExerciseInCategory, todayPlan } from './rotation.js';
import type { HistoryEntry } from './rotation.js';
import { CATEGORIES } from './types.js';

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

  it('ignores exclusions rather than failing when a whole category is excluded', () => {
    const excluded = new Set(tryck.map((e) => e.id));
    expect(nextExerciseInCategory([], 'tryck', excluded).id).toBe(tryck[0].id);
    expect(nextExerciseInCategory(h(tryck[2].id), 'tryck', excluded).id).toBe(tryck[3].id);
  });

  it('repeats the only exercise left in a category', () => {
    const excluded = new Set(bal.slice(1).map((e) => e.id));
    expect(nextExerciseInCategory(h(bal[0].id), 'bal', excluded).id).toBe(bal[0].id);
    expect(exerciseAfter(bal[0], excluded).id).toBe(bal[0].id);
  });

  it('still shows an exercise done today after it is excluded', () => {
    const plan = todayPlan(h(ben[0].id), [ben[0].id], new Set([ben[0].id]));
    expect(plan.find((i) => i.category === 'ben')).toMatchObject({ done: true, exercise: { id: ben[0].id } });
  });
});

describe('unknown exercises in the log', () => {
  it('skips ids no longer in the catalog when deriving the position', () => {
    const history = h('drag-retired-exercise', drag[1].id);
    expect(lastExerciseInCategory(history, 'drag')?.id).toBe(drag[1].id);
    expect(nextExerciseInCategory(history, 'drag').id).toBe(drag[2].id);
  });

  it('returns null when a category was never done', () => {
    expect(lastExerciseInCategory(h(drag[1].id), 'ben')).toBeNull();
  });

  it('does not mark any category done for an unknown id', () => {
    expect(todayPlan([], ['drag-retired-exercise']).every((i) => !i.done)).toBe(true);
  });
});

describe('exerciseAfter', () => {
  it('returns the next exercise in the same pool, wrapping', () => {
    expect(exerciseAfter(drag[0]).id).toBe(drag[1].id);
    expect(exerciseAfter(drag[drag.length - 1]).id).toBe(drag[0].id);
  });

  it('skips excluded exercises', () => {
    expect(exerciseAfter(drag[0], new Set([drag[1].id])).id).toBe(drag[2].id);
  });
});

describe('rotation over time', () => {
  it.each(CATEGORIES)('%s: visits the whole pool in order before repeating', (category) => {
    const ids = pool(category).map((e) => e.id);
    const history: HistoryEntry[] = [];
    const visited: string[] = [];
    for (let i = 0; i < ids.length * 2; i++) {
      const next = nextExerciseInCategory(history, category).id;
      visited.push(next);
      history.unshift({ exercise_id: next });
    }
    expect(visited).toEqual([...ids, ...ids]);
  });

  it('keeps prescribing the same exercise until it is done', () => {
    const history = h(tryck[0].id);
    expect(todayPlan(history, [])[0].exercise.id).toBe(tryck[1].id);
    expect(todayPlan(history, [])[0].exercise.id).toBe(tryck[1].id);
  });
});
