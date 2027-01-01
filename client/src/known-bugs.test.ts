import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from './store';
import { catalog, stats, team, user } from './testing/fixtures';
import { deferred, fail, mockApi, offline } from './testing/mock-api';
import { mountView } from './testing/mount';
import HistoryView from './views/HistoryView.vue';
import LoginView from './views/LoginView.vue';
import SettingsView from './views/SettingsView.vue';
import TeamDetailView from './views/TeamDetailView.vue';

/**
 * Confirmed bugs, written as the behavior we want. `it.fails` passes while the
 * bug exists and turns red once it's fixed: then change it to `it` and move it
 * next to the related tests.
 */

beforeEach(() => {
  store.user = user();
});

describe('known bugs', () => {
  // The translation login.cooldown exists but nothing uses it.
  it.fails('explains why no new code is sent during the cooldown', async () => {
    const api = mockApi({ 'POST /auth/request-otp': { ok: true } });
    const { wrapper, click, text } = await mountView(LoginView);
    await wrapper.find('#email').setValue('anna@example.com');
    await click('Send code');
    api.set('POST /auth/request-otp', fail(429, 'cooldown'));
    await wrapper.find('a').trigger('click');
    await flushPromises();
    expect(text()).toContain('Please wait a minute');
  });

  // openDay() doesn't check that its response still belongs to the open day.
  it.fails('shows the right day when an earlier request finishes last', async () => {
    const slow = deferred<object>();
    mockApi({
      'GET /stats': stats(),
      'GET /catalog': { exercises: catalog },
      'GET /activities/day/2026-06-30': () => slow.promise,
      'GET /activities/day/2026-07-01': { activities: [] },
    });
    const { wrapper } = await mountView(HistoryView);
    const past = wrapper.findAll('.heatmap .cell:not(.future)');
    await past[past.length - 2].trigger('click');
    await past[past.length - 1].trigger('click');
    slow.resolve({ activities: [
      { id: 'a', performed_on: '2026-06-30', performed_at: '2026-06-30T06:00:00.000Z', exercise_id: 'bal-1', note: null },
    ] });
    await flushPromises();
    expect(wrapper.find('.modal').text()).toMatch(/Jul 1, 2026.*No activities/);
  });

  // Unlike every other action, these have no catch: the button just seems dead.
  it.fails('tells the user when signing out fails', async () => {
    mockApi({ 'GET /catalog': { exercises: catalog }, 'POST /auth/logout': offline });
    const { click, text } = await mountView(SettingsView, '/settings', () => {});
    await click('Sign out');
    expect(text()).toContain('Something went wrong');
  });

  it.fails('tells the user when leaving a team fails', async () => {
    vi.stubGlobal('confirm', () => true);
    mockApi({ 'GET /catalog': { exercises: catalog }, 'GET /teams/t1': team(), 'POST /teams/t1/leave': offline });
    const { click, text } = await mountView(TeamDetailView, '/teams/t1', () => {});
    await click('Leave team');
    expect(text()).toContain('Something went wrong');
  });
});
