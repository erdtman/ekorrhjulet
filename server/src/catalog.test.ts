import { describe, expect, it } from 'vitest';
import { CATALOG, CATALOG_BY_ID, pool } from './catalog.js';
import { CATEGORIES } from './types.js';

describe('exercise catalog', () => {
  it('has unique ids, each prefixed with its category', () => {
    expect(CATALOG_BY_ID.size).toBe(CATALOG.length);
    for (const e of CATALOG) expect(e.id.startsWith(`${e.category}-`), e.id).toBe(true);
  });

  it.each(CATEGORIES)('%s: pool is contiguous from 1 and returned in order', (category) => {
    const exercises = pool(category);
    // A single exercise per category couldn't rotate.
    expect(exercises.length).toBeGreaterThan(1);
    expect(exercises.map((e) => e.pool_order)).toEqual(exercises.map((_, i) => i + 1));
    expect(exercises.every((e) => e.category === category)).toBe(true);
  });

  it('assigns every exercise to a known category', () => {
    expect(CATEGORIES.flatMap(pool)).toHaveLength(CATALOG.length);
  });

  it.each(CATALOG.map((e) => [e.id, e] as const))('%s is fully localized and links to a video', (_id, e) => {
    for (const field of ['name_sv', 'name_en', 'notes_sv', 'notes_en'] as const) {
      expect(e[field].trim(), field).not.toBe('');
    }
    const url = new URL(e.video_url);
    expect(url.protocol).toBe('https:');
    expect(url.searchParams.get('search_query')).toBeTruthy();
  });

  // Activities and exclusions reference these ids forever (append-only log), so
  // removing or renaming one silently resets that category's rotation for users
  // who last did it. Adding exercises is fine; extend the list when you do.
  it('keeps every id that has ever shipped', () => {
    const shipped = [
      'tryck-diamond-pushup', 'tryck-dips-straight', 'tryck-pike-pushup', 'tryck-archer-pushup',
      'tryck-scap-wallslides', 'tryck-dips-tempo', 'tryck-deficit-pushup', 'tryck-explosive-pushup',
      'bal-plank', 'bal-hanging-leg-raise', 'bal-side-plank', 'bal-hollow-hold', 'bal-dead-hang', 'bal-russian-twist',
      'ben-squat', 'ben-glute-bridge', 'ben-bulgarian-split', 'ben-tempo-squat', 'ben-single-leg-bridge',
      'ben-step-ups', 'ben-pistol-progression',
      'drag-chin-ups', 'drag-table-rows', 'drag-pull-ups', 'drag-negative-pull-ups', 'drag-scapular-pulls',
      'drag-low-rows', 'drag-archer-pull-ups',
    ];
    expect(shipped.filter((id) => !CATALOG_BY_ID.has(id))).toEqual([]);
  });
});
