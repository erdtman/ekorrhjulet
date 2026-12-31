import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiUser } from './api';
import { user } from './testing/fixtures';
import { fail, mockApi } from './testing/mock-api';

/** Loads the real router fresh (its first navigation decides about auth). */
async function visit(path: string, me: ApiUser | null) {
  const api = mockApi({ 'GET /me': me ? { user: me } : fail(401, 'unauthenticated') });
  const { router } = await import('./router');
  await router.push(path);
  return { api, router, at: () => router.currentRoute.value };
}

beforeEach(() => {
  vi.resetModules();
  window.location.hash = '';
});

const PRIVATE = ['/', '/history', '/teams', '/teams/t1', '/settings', '/onboarding'];

describe('signed out', () => {
  it.each(PRIVATE)('%s redirects to login, remembering the target', async (path) => {
    const { at } = await visit(path, null);
    expect(at()).toMatchObject({ name: 'login', query: { redirect: path } });
  });

  it.each(['/login', '/join/tok'])('%s is public', async (path) => {
    expect((await visit(path, null)).at().fullPath).toBe(path);
  });
});

describe('signed in but not onboarded', () => {
  const fresh = user({ display_name: null, onboarded: false });

  it.each(PRIVATE)('%s leads to onboarding', async (path) => {
    expect((await visit(path, fresh)).at().name).toBe('onboarding');
  });

  it('remembers the target while onboarding', async () => {
    expect((await visit('/teams/t1', fresh)).at().query.redirect).toBe('/teams/t1');
  });

  it('can still open an invite', async () => {
    expect((await visit('/join/tok', fresh)).at().name).toBe('join');
  });
});

describe('signed in', () => {
  it.each([['/', 'home'], ['/history', 'history'], ['/teams', 'teams'], ['/teams/t1', 'team'], ['/settings', 'settings']])(
    '%s opens %s',
    async (path, name) => expect((await visit(path, user())).at().name).toBe(name),
  );

  it('skips onboarding once done, and sends unknown paths home', async () => {
    const { router, at } = await visit('/onboarding', user());
    expect(at().name).toBe('home');
    await router.push('/no/such/page');
    expect(at().name).toBe('home');
  });

  it('loads the user once, not on every navigation', async () => {
    const { api, router } = await visit('/', user());
    await router.push('/history');
    await router.push('/teams');
    expect(api.calls.filter((c) => c.route === 'GET /me')).toHaveLength(1);
  });
});
