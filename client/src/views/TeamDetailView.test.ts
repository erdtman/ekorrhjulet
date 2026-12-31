import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../store';
import { catalog, stats, team, user } from '../testing/fixtures';
import { fail, mockApi } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import TeamDetailView from './TeamDetailView.vue';

const INVITE = 'POST /teams/t1/invites';

async function detail(routes: Record<string, unknown> = {}) {
  const api = mockApi({ 'GET /teams/t1': team(), 'GET /catalog': { exercises: catalog }, ...routes });
  const view = await mountView(TeamDetailView, '/teams/t1');
  return { api, error: () => view.wrapper.find('.error').text(), ...view };
}

/** Answers the browser confirm() dialog. */
function answerConfirm(answer: boolean) {
  const confirm = vi.fn((_message?: string) => answer);
  vi.stubGlobal('confirm', confirm);
  return confirm;
}

beforeEach(() => {
  store.user = user();
});

describe('team overview', () => {
  it('shows team streak, percentages and heatmap', async () => {
    const { wrapper } = await detail();
    expect(wrapper.find('h1').text()).toBe('Squirrels');
    expect(wrapper.findAll('.tile .value').map((v) => v.text())).toEqual(['🔥 2', '62.5%']);
    expect(wrapper.findAll('.heatmap .cell.team')).toHaveLength(2);
  });

  it('gives medals to the top three and numbers the rest', async () => {
    const leaderboard = [9, 7, 5, 3].map((n) => ({ user_id: `u${n}`, display_name: `P${n}`, current_streak: n, today_count: 2 }));
    const { wrapper } = await detail({ 'GET /teams/t1': team({ leaderboard }) });
    const rows = wrapper.findAll('.list-item').slice(0, 4).map((r) => r.text().replace(/\s+/g, ' '));
    expect(rows.map((r) => r.match(/^(\S+?) ?P/)?.[1])).toEqual(['🥇', '🥈', '🥉', '4.']);
    expect(rows[0]).toContain('🔥 9');
    expect(rows[0]).toContain('2/4');
  });

  it('describes joins, exercises, completed days and milestones in the stream', async () => {
    const item = { at: '2026-07-01T09:00:00.000Z', user_id: 'u-bo', display_name: 'Bo' };
    const { wrapper } = await detail({
      'GET /teams/t1': team({
        stream: [
          { ...item, type: 'activity', exercise_id: 'bal-1', completed_day: true, milestone_streak: 7 },
          { ...item, type: 'activity', exercise_id: 'gone', completed_day: false },
          { ...item, type: 'join' },
        ],
      }),
    });
    const rows = wrapper.findAll('.stream-item').map((r) => r.text());
    expect(rows[0]).toMatch(/Bo did bal exercise 1.*day complete.*7-day streak!/);
    expect(rows[1]).toContain('Bo did gone');
    expect(rows[1]).not.toContain('day complete');
    expect(rows[2]).toContain('Bo joined the team');
  });

  it('returns to the list when the team is gone, but reports other failures', async () => {
    expect((await detail({ 'GET /teams/t1': fail(404, 'not_found') })).path()).toBe('/teams');
    const { path, error } = await detail({ 'GET /teams/t1': fail(500) });
    expect(path()).toBe('/teams/t1');
    expect(error()).toContain('Something went wrong');
  });

  it('opens a teammate’s stats and closes them again', async () => {
    const { wrapper, click } = await detail({
      'GET /teams/t1/members/u-bo/stats': { user: { id: 'u-bo', display_name: 'Bo' }, ...stats({ current_streak: 5, pct_week: 91.7 }) },
    });
    await wrapper.find('.list-item').trigger('click');
    await flushPromises();
    expect(wrapper.find('.modal').text()).toMatch(/Bo.*🔥 5.*91\.7%/);
    await click('Close');
    expect(wrapper.find('.modal').exists()).toBe(false);
  });
});

it('stays usable when a teammate’s stats fail to load', async () => {
  const { wrapper } = await detail({ 'GET /teams/t1/members/u-bo/stats': fail(404, 'not_found') });
  await wrapper.find('.list-item').trigger('click');
  await flushPromises();
  expect(wrapper.find('.modal').exists()).toBe(false);
  expect(wrapper.find('h1').text()).toBe('Squirrels');
});

describe('inviting', () => {
  it('sends the invite, confirms and clears the field', async () => {
    const { api, wrapper, button, click, text } = await detail({ [INVITE]: { ok: true } });
    expect(button('Send invite').attributes('disabled')).toBeDefined();
    await wrapper.find('input[type=email]').setValue(' cia@example.com ');
    await click('Send invite');
    expect(api.sent(INVITE)).toEqual([{ email: 'cia@example.com' }]);
    expect(text()).toContain('Invite sent!');
    expect(wrapper.find<HTMLInputElement>('input[type=email]').element.value).toBe('');
  });

  it.each([
    [fail(409, 'already_member'), 'already a member'],
    [fail(400, 'invalid_email'), 'look like an email'],
    [fail(500), 'Something went wrong'],
  ])('explains failure %# and keeps the address', async (response, message) => {
    const { wrapper, click, error } = await detail({ [INVITE]: response });
    await wrapper.find('input[type=email]').setValue('cia@example.com');
    await click('Send invite');
    expect(error()).toContain(message);
    expect(wrapper.find<HTMLInputElement>('input[type=email]').element.value).toBe('cia@example.com');
  });
});

describe('leaving and removing', () => {
  it('lets only the owner remove others, and never themselves', async () => {
    const owner = await detail();
    expect(owner.wrapper.findAll('button.small')).toHaveLength(1);
    const member = await detail({ 'GET /teams/t1': team({ role: 'member' }) });
    expect(member.wrapper.findAll('button.small')).toHaveLength(0);
  });

  it('removes a member after confirmation and refreshes', async () => {
    const confirm = answerConfirm(true);
    const { api, click, wrapper } = await detail({ 'DELETE /teams/t1/members/u-bo': { ok: true } });
    api.set('GET /teams/t1', team({ members: team().members.slice(0, 1) }));
    await click('Remove');
    expect(confirm).toHaveBeenCalledWith('Remove Bo from the team?');
    expect(api.sent('DELETE /teams/t1/members/u-bo')).toHaveLength(1);
    expect(wrapper.findAll('button.small')).toHaveLength(0);
  });

  it('leaves after confirmation', async () => {
    answerConfirm(true);
    const { api, click, path } = await detail({ 'POST /teams/t1/leave': { ok: true } });
    await click('Leave team');
    expect(api.sent('POST /teams/t1/leave')).toHaveLength(1);
    expect(path()).toBe('/teams');
  });

  it('does nothing when the confirmation is declined', async () => {
    answerConfirm(false);
    const { api, click, path } = await detail();
    await click('Remove');
    await click('Leave team');
    expect(api.calls.every((c) => c.route.startsWith('GET'))).toBe(true);
    expect(path()).toBe('/teams/t1');
  });
});
