import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '../store';
import { user } from '../testing/fixtures';
import { fail, mockApi } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import JoinView from './JoinView.vue';

const INFO = 'GET /invites/tok';
const ACCEPT = 'POST /invites/tok/accept';
const valid = { team_name: 'Squirrels', inviter_name: 'Bo', email: 'anna@example.com', valid: true, expired: false };

async function join(routes: Record<string, unknown> = {}) {
  const api = mockApi({ [INFO]: valid, ...routes });
  const view = await mountView(JoinView, '/join/tok');
  return { api, error: () => view.wrapper.find('.error').text(), ...view };
}

beforeEach(() => {
  store.user = user();
  store.loaded = true;
});

describe('JoinView', () => {
  it('names the inviter and team, and joins', async () => {
    const { text, click, path } = await join({ [ACCEPT]: { team_id: 't1' } });
    expect(text()).toContain('Bo has invited you to the team Squirrels.');
    await click('Join team');
    expect(path()).toBe('/teams/t1');
  });

  it('asks signed-out visitors to sign in first, then come back', async () => {
    store.user = null;
    const { wrapper, click, path } = await join();
    expect(wrapper.text()).toContain('Sign in with your email to join.');
    expect(wrapper.text()).not.toContain('Join team');
    await click('Sign in');
    expect(path()).toBe('/login?redirect=/join/tok');
  });

  it('checks for a session when opened directly from the email', async () => {
    store.loaded = false;
    store.user = null;
    const { button } = await join({ 'GET /me': { user: user() } });
    expect(button('Join team').exists()).toBe(true);
  });

  it.each([
    [{ ...valid, valid: false, expired: true }, 'expired'],
    [{ ...valid, valid: false, expired: false }, 'already been used'],
  ])('offers no button for a dead invite', async (info, message) => {
    const { wrapper, error } = await join({ [INFO]: info });
    expect(error()).toContain(message);
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it('rejects an unknown link', async () => {
    const { error, wrapper } = await join({ [INFO]: fail(404, 'not_found') });
    expect(error()).toContain('not valid');
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it.each([
    [fail(410, 'expired'), 'expired'],
    [fail(410, 'already_used'), 'already been used'],
    [fail(500), 'Something went wrong'],
  ])('explains when accepting fails %#', async (response, message) => {
    const { click, error, path } = await join({ [ACCEPT]: response });
    await click('Join team');
    expect(error()).toContain(message);
    expect(path()).toBe('/join/tok');
  });
});
