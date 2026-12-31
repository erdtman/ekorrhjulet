import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '../store';
import { catalog, user } from '../testing/fixtures';
import { fail, mockApi } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import LoginView from './LoginView.vue';
import OnboardingView from './OnboardingView.vue';

const saved = user({ display_name: 'Anna' });
const routes = () => ({
  'GET /catalog': { exercises: catalog } as unknown,
  'PUT /me': { user: saved } as unknown,
  'PUT /me/exercises': { user: saved } as unknown,
  'PUT /me/reminders': { user: saved } as unknown,
});

beforeEach(() => {
  store.user = user({ display_name: null, onboarded: false, timezone: 'Europe/Oslo', locale: 'sv', reminders: [] });
});

describe('OnboardingView', () => {
  it('prefills what sign-up detected and requires a name', async () => {
    mockApi(routes());
    const { wrapper, button } = await mountView(OnboardingView);
    expect(wrapper.find<HTMLSelectElement>('#tz').element.value).toBe('Europe/Oslo');
    expect(wrapper.find<HTMLSelectElement>('#loc').element.value).toBe('sv');
    expect(button('Get started').attributes('disabled')).toBeDefined();
    await wrapper.find('#name').setValue('   ');
    expect(button('Get started').attributes('disabled')).toBeDefined();
    await wrapper.find('#name').setValue('Anna');
    expect(button('Get started').attributes('disabled')).toBeUndefined();
  });

  it('saves profile, exercises and two enabled reminders, then goes home', async () => {
    const api = mockApi(routes());
    const { wrapper, click, path } = await mountView(OnboardingView, '/onboarding');
    await wrapper.find('#name').setValue(' Anna ');
    await wrapper.find('#loc').setValue('en');
    await wrapper.findAll('.picker-row input')[1].setValue(false);
    await wrapper.findAll('.timepicker select')[0].setValue('06');
    await click('Get started');
    expect(api.calls.slice(1)).toEqual([
      { route: 'PUT /me', body: { display_name: 'Anna', timezone: 'Europe/Oslo', locale: 'en' } },
      { route: 'PUT /me/exercises', body: { excluded_exercise_ids: ['tryck-2'] } },
      { route: 'PUT /me/reminders', body: { reminders: [
        { slot: 1, local_time: '06:00', enabled: true },
        { slot: 2, local_time: '19:00', enabled: true },
      ] } },
    ]);
    expect(store.user).toEqual(saved);
    expect(path()).toBe('/');
  });

  it('works without the exercise picker when the catalog fails to load', async () => {
    mockApi({ ...routes(), 'GET /catalog': fail(500) });
    const { wrapper, click, path } = await mountView(OnboardingView, '/onboarding');
    expect(wrapper.find('.picker-row').exists()).toBe(false);
    await wrapper.find('#name').setValue('Anna');
    await click('Get started');
    expect(path()).toBe('/');
  });

  it('stays, explains, and can be retried when saving fails', async () => {
    const api = mockApi({ ...routes(), 'PUT /me/reminders': fail(500) });
    const { wrapper, click, path } = await mountView(OnboardingView, '/onboarding');
    await wrapper.find('#name').setValue('Anna');
    await click('Get started');
    expect(wrapper.find('.error').text()).toContain('Something went wrong');
    expect(path()).toBe('/onboarding');
    api.set('PUT /me/reminders', { user: saved });
    await click('Get started');
    expect(path()).toBe('/');
  });

  it('brings a new user back to their invite', async () => {
    mockApi({
      ...routes(),
      'POST /auth/request-otp': { ok: true },
      'POST /auth/verify-otp': { user: user({ onboarded: false, display_name: null }), created: true },
    });
    const login = await mountView(LoginView, '/login?redirect=/join/tok');
    await login.wrapper.find('#email').setValue('anna@example.com');
    await login.click('Send code');
    await login.wrapper.find('#code').setValue('123456');
    await login.click('Sign in');
    const { wrapper, click, path } = await mountView(OnboardingView, login.path());
    await wrapper.find('#name').setValue('Anna');
    await click('Get started');
    expect(path()).toBe('/join/tok');
  });
});
