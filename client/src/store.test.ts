import { describe, expect, it } from 'vitest';
import { exerciseName, exerciseNotes, loadUser, store } from './store';
import { exercise, user } from './testing/fixtures';
import { fail, mockApi, offline } from './testing/mock-api';

describe('loadUser', () => {
  it('stores the signed-in user', async () => {
    mockApi({ 'GET /me': { user: user() } });
    expect(await loadUser()).toEqual(user());
    expect(store).toMatchObject({ user: user(), loaded: true });
  });

  it.each([['a 401', fail(401, 'unauthenticated')], ['being offline', offline]])(
    'treats %s as signed out rather than blocking navigation',
    async (_name, response) => {
      store.user = user();
      mockApi({ 'GET /me': response });
      expect(await loadUser()).toBeNull();
      expect(store).toMatchObject({ user: null, loaded: true });
    },
  );
});

describe('exercise localization', () => {
  it('picks Swedish for sv locales, English otherwise', () => {
    const e = exercise('bal', 1);
    expect([exerciseName(e, 'sv-SE'), exerciseNotes(e, 'sv')]).toEqual([e.name_sv, e.notes_sv]);
    expect([exerciseName(e, 'en'), exerciseNotes(e, 'de')]).toEqual([e.name_en, e.notes_en]);
  });
});
