import { flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { setLocale } from '../i18n';
import { store } from '../store';
import { user } from '../testing/fixtures';
import { deferred, fail, mockApi, offline } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import LoginView from './LoginView.vue';

const REQUEST = 'POST /auth/request-otp';
const VERIFY = 'POST /auth/verify-otp';

async function atCodeStep(routes: Record<string, unknown> = {}, path = '/login') {
  const api = mockApi({ [REQUEST]: { ok: true }, ...routes });
  const view = await mountView(LoginView, path);
  await view.wrapper.find('#email').setValue('anna@example.com');
  await view.click('Send code');
  return { api, ...view };
}

describe('requesting a code', () => {
  it('needs something that looks like an email', async () => {
    mockApi({});
    const { button, wrapper } = await mountView(LoginView);
    expect(button('Send code').attributes('disabled')).toBeDefined();
    await wrapper.find('#email').setValue('anna@example.com');
    expect(button('Send code').attributes('disabled')).toBeUndefined();
  });

  it('sends the trimmed address in the current language and asks for the code', async () => {
    setLocale('sv');
    const api = mockApi({ [REQUEST]: { ok: true } });
    const { wrapper, text } = await mountView(LoginView);
    await wrapper.find('#email').setValue(' anna@example.com ');
    await wrapper.find('#email').trigger('keyup.enter');
    await flushPromises();
    expect(api.sent(REQUEST)).toEqual([{ email: 'anna@example.com', locale: 'sv' }]);
    expect(wrapper.find('#code').exists()).toBe(true);
    expect(text()).toContain('anna@example.com');
  });

  it('moves on during cooldown, since the earlier code still works', async () => {
    const { wrapper } = await atCodeStep({ [REQUEST]: fail(429, 'cooldown') });
    expect(wrapper.find('#code').exists()).toBe(true);
    expect(wrapper.find('.error').exists()).toBe(false);
  });

  it.each([
    [fail(429, 'rate_limited'), 'Too many codes requested'],
    [fail(400, 'invalid_email'), 'look like an email'],
    [fail(500), 'Something went wrong'],
    [offline, 'Something went wrong'],
  ])('stays on the email step and explains failure %#', async (response, message) => {
    const { wrapper, button } = await atCodeStep({ [REQUEST]: response });
    expect(wrapper.find('.error').text()).toContain(message);
    expect(wrapper.find('#email').exists()).toBe(true);
    expect(button('Send code').attributes('disabled')).toBeUndefined(); // can retry
  });

  it('cannot be submitted twice by clicking while in flight', async () => {
    const reply = deferred<object>();
    mockApi({ [REQUEST]: () => reply.promise });
    const { wrapper, button } = await mountView(LoginView);
    await wrapper.find('#email').setValue('anna@example.com');
    await button('Send code').trigger('click');
    expect(button('Send code').attributes('disabled')).toBeDefined();
    reply.resolve({ ok: true });
    await flushPromises();
  });
});

describe('verifying the code', () => {
  it('needs six digits', async () => {
    const { wrapper, button } = await atCodeStep();
    await wrapper.find('#code').setValue('12345');
    expect(button('Sign in').attributes('disabled')).toBeDefined();
    await wrapper.find('#code').setValue('123456');
    expect(button('Sign in').attributes('disabled')).toBeUndefined();
  });

  it('signs in with device details and goes home', async () => {
    const { api, wrapper, click, path } = await atCodeStep({ [VERIFY]: { user: user(), created: false } });
    await wrapper.find('#code').setValue('123456');
    await click('Sign in');
    expect(api.sent(VERIFY)).toEqual([{
      email: 'anna@example.com',
      code: '123456',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      locale: 'en',
      device: navigator.userAgent.slice(0, 200),
    }]);
    expect(store.user).toEqual(user());
    expect(path()).toBe('/');
  });

  it('returns an onboarded user to where they were headed', async () => {
    const { wrapper, click, path } = await atCodeStep({ [VERIFY]: { user: user(), created: false } }, '/login?redirect=/join/tok');
    await wrapper.find('#code').setValue('123456');
    await click('Sign in');
    expect(path()).toBe('/join/tok');
  });

  it('sends a new user to onboarding', async () => {
    const { wrapper, click, path } = await atCodeStep({ [VERIFY]: { user: user({ onboarded: false }), created: true } });
    await wrapper.find('#code').setValue('123456');
    await click('Sign in');
    expect(path()).toBe('/onboarding');
  });

  it.each([
    [fail(401, 'invalid_code'), 'Wrong code'],
    [fail(401, 'expired'), 'has expired'],
    [fail(401, 'too_many_attempts'), 'Too many attempts'],
    [offline, 'Something went wrong'],
  ])('explains failure %# and stays put', async (response, message) => {
    const { wrapper, click, path } = await atCodeStep({ [VERIFY]: response });
    await wrapper.find('#code').setValue('123456');
    await click('Sign in');
    expect(wrapper.find('.error').text()).toContain(message);
    expect(store.user).toBeNull();
    expect(path()).toBe('/login');
  });

  it('can request a new code, clearing the old one', async () => {
    const { api, wrapper } = await atCodeStep();
    await wrapper.find('#code').setValue('111111');
    await wrapper.find('a').trigger('click');
    await flushPromises();
    expect(api.sent(REQUEST)).toHaveLength(2);
    expect(wrapper.findAll<HTMLInputElement>('.otp input').map((box) => box.element.value)).toEqual(Array(6).fill(''));
  });

  it('can be submitted with Enter from any box', async () => {
    const { api, wrapper } = await atCodeStep({ [VERIFY]: { user: user(), created: false } });
    await wrapper.find('#code').setValue('123456');
    await wrapper.findAll('.otp input')[5].trigger('keyup.enter');
    await flushPromises();
    expect(api.sent(VERIFY)).toMatchObject([{ code: '123456' }]);
  });
});
