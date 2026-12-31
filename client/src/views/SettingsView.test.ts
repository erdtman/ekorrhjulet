import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../store';
import { catalog, user } from '../testing/fixtures';
import { fakePush } from '../testing/fake-push';
import { deferred, fail, mockApi } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import SettingsView from './SettingsView.vue';

async function settings(routes: Record<string, unknown> = {}) {
  const api = mockApi({
    'GET /catalog': { exercises: catalog },
    'PUT /me': { user: user() },
    'PUT /me/exercises': { user: user() },
    'PUT /me/reminders': { user: user() },
    ...routes,
  });
  const view = await mountView(SettingsView, '/settings');
  const saves = () => api.sent('PUT /me').length;
  return { api, saves, ...view };
}

beforeEach(() => {
  store.user = user({ excluded_exercise_ids: ['bal-2'] });
});

describe('form', () => {
  it('shows the saved settings', async () => {
    const { wrapper } = await settings();
    const value = (s: string) => wrapper.find<HTMLInputElement>(s).element.value;
    expect([value('#name'), value('#tz'), value('#loc')]).toEqual(['Anna', 'Europe/Stockholm', 'en']);
    const times = wrapper.findAll<HTMLSelectElement>('.timepicker select').map((s) => s.element.value);
    expect(times).toEqual(['06', '30', '20', '00']);
    const enabled = wrapper.findAll<HTMLInputElement>('.reminder-row > input').map((i) => i.element.checked);
    expect(enabled).toEqual([true, false]);
    expect(wrapper.findAll<HTMLInputElement>('.picker-row input').filter((i) => !i.element.checked)).toHaveLength(1);
  });

  it('defaults to morning and evening reminders when none were saved', async () => {
    store.user = user({ reminders: [] });
    const { wrapper } = await settings();
    const times = wrapper.findAll<HTMLSelectElement>('.timepicker select').map((s) => s.element.value);
    expect(times).toEqual(['07', '00', '19', '00']);
  });

  it('hides the exercise section if the catalog fails to load', async () => {
    const { wrapper } = await settings({ 'GET /catalog': fail(500) });
    expect(wrapper.find('.picker-row').exists()).toBe(false);
  });
});

describe('autosave', () => {
  const advance = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await flushPromises();
  };

  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));

  it('saves nothing until something changes', async () => {
    const { saves } = await settings();
    await advance(5000);
    expect(saves()).toBe(0);
  });

  it('saves once after a pause in editing, with everything on the page', async () => {
    const { api, wrapper, saves, text } = await settings();
    await wrapper.find('#name').setValue('An');
    await advance(600);
    await wrapper.find('#name').setValue(' Annika ');
    await wrapper.findAll('.reminder-row > input')[1].setValue(true);
    await wrapper.findAll('.picker-row input')[0].setValue(false);
    await advance(699);
    expect(saves()).toBe(0);
    await advance(1);
    expect(api.sent('PUT /me')).toEqual([{ display_name: 'Annika', timezone: 'Europe/Stockholm', locale: 'en' }]);
    expect(api.sent('PUT /me/exercises')).toEqual([{ excluded_exercise_ids: ['bal-2', 'tryck-1'] }]);
    expect(api.sent('PUT /me/reminders')).toEqual([{ reminders: [
      { slot: 1, local_time: '06:30', enabled: true },
      { slot: 2, local_time: '20:00', enabled: true },
    ] }]);
    expect(text()).toContain('✓ Saved');
    await advance(1800);
    expect(text()).not.toContain('✓ Saved');
  });

  it('waits until the name is valid', async () => {
    const { wrapper, saves } = await settings();
    await wrapper.find('#name').setValue('  ');
    await advance(5000);
    expect(saves()).toBe(0);
    await wrapper.find('#name').setValue('Bea');
    await advance(700);
    expect(saves()).toBe(1);
  });

  it('never overlaps saves: an edit during a save is saved afterwards', async () => {
    const first = deferred<object>();
    let n = 0;
    const { api, wrapper, saves } = await settings({ 'PUT /me': () => (n++ ? { user: user() } : first.promise) });
    await wrapper.find('#name').setValue('One');
    await advance(700);
    await wrapper.find('#name').setValue('Two');
    await advance(3000);
    expect(saves()).toBe(1);
    first.resolve({ user: user() });
    await flushPromises();
    await advance(400);
    expect(api.sent('PUT /me').map((b) => b.display_name)).toEqual(['One', 'Two']);
  });

  it('reports a failed save', async () => {
    const { wrapper, text } = await settings({ 'PUT /me/exercises': fail(400, 'min_one_per_category') });
    await wrapper.find('#name').setValue('Bea');
    await advance(700);
    expect(wrapper.find('.error').text()).toContain('Something went wrong');
    expect(text()).not.toContain('✓ Saved');
  });
});

describe('push notifications', () => {
  it('explains when the browser has no support', async () => {
    const { text } = await settings();
    expect(text()).toContain("doesn't support push notifications");
  });

  it('turns on and off again', async () => {
    const push = fakePush();
    const { click, text } = await settings({
      'GET /push/public-key': { key: 'AAAA' },
      'POST /push/subscribe': { ok: true },
      'POST /push/unsubscribe': { ok: true },
    });
    await click('Enable notifications');
    expect(text()).toContain('Notifications are on');
    await click('Turn off on this device');
    expect(push.subscribed).toBe(false);
    expect(text()).not.toContain('Notifications are on');
  });

  it('explains how to recover once permission is denied', async () => {
    fakePush().answer = 'denied';
    const { click, text, wrapper } = await settings();
    await click('Enable notifications');
    expect(text()).toContain('Notifications are blocked');
    expect(wrapper.find('.push-controls button').exists()).toBe(false);
  });

  it('reports a failure and stays off', async () => {
    fakePush();
    const { click, wrapper, button } = await settings({ 'GET /push/public-key': fail(500) });
    await click('Enable notifications');
    expect(wrapper.find('.error').text()).toContain('Something went wrong');
    expect(button('Enable notifications').exists()).toBe(true);
  });
});

it('signs out', async () => {
  const { click, path } = await settings({ 'POST /auth/logout': { ok: true } });
  await click('Sign out');
  expect(store.user).toBeNull();
  expect(path()).toBe('/login');
});
