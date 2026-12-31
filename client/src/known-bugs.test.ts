import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from './store';
import { catalog, stats, team, today, user } from './testing/fixtures';
import { deferred, fail, mockApi, offline } from './testing/mock-api';
import { mountView } from './testing/mount';
import HistoryView from './views/HistoryView.vue';
import HomeView from './views/HomeView.vue';
import LoginView from './views/LoginView.vue';
import OnboardingView from './views/OnboardingView.vue';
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
  const LOG = 'POST /activities';

  async function home(log: unknown) {
    const api = mockApi({ 'GET /today': today(), 'GET /stats': stats(), [LOG]: log });
    const { wrapper } = await mountView(HomeView);
    const boxes = () => wrapper.findAll<HTMLInputElement>('.today-card input');
    return { api, boxes };
  }

  // The browser checks the box on click. Vue doesn't uncheck it, because
  // item.done never changed: the user sees a done exercise that wasn't logged.
  it.fails('unchecks an exercise that could not be logged', async () => {
    const { boxes } = await home(fail(500));
    await boxes()[0].setValue(true);
    await flushPromises();
    expect(boxes()[0].element.checked).toBe(false);
  });

  // Same symptom without any error: checkOff() returns early while another
  // category is being saved, but only that one's checkbox is disabled.
  it.fails('logs a second exercise checked while the first is still saving', async () => {
    const first = deferred<object>();
    const { api, boxes } = await home((body: { category: string }) =>
      body.category === 'tryck' ? first.promise : { activity: {}, ...today(['tryck', 'bal']) },
    );
    await boxes()[0].setValue(true);
    if (!boxes()[1].element.disabled) await boxes()[1].setValue(true);
    first.resolve({ activity: {}, ...today(['tryck']) });
    await flushPromises();
    const shown = boxes().filter((b) => b.element.checked).length;
    expect(shown).toBe(api.sent(LOG).length);
  });

  // login?redirect=/join/<token> is dropped for new users, who are exactly the
  // people invites are for. They must find the email and open the link again.
  it.fails('brings a new user back to their invite after onboarding', async () => {
    const fresh = user({ onboarded: false, display_name: null });
    mockApi({
      'POST /auth/request-otp': { ok: true },
      'POST /auth/verify-otp': { user: fresh, created: true },
      'GET /catalog': { exercises: catalog },
      'PUT /me': { user: user() },
      'PUT /me/exercises': { user: user() },
      'PUT /me/reminders': { user: user() },
    });
    const login = await mountView(LoginView, '/login?redirect=/join/tok');
    await login.wrapper.find('#email').setValue('anna@example.com');
    await login.click('Send code');
    await login.wrapper.find('#code').setValue('123456');
    await login.click('Sign in');
    const onboarding = await mountView(OnboardingView, login.path());
    await onboarding.wrapper.find('#name').setValue('Anna');
    await onboarding.click('Get started');
    expect(onboarding.path()).toBe('/join/tok');
  });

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
