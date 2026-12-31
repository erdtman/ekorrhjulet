import { describe, expect, it } from 'vitest';
import { fail, mockApi } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import TeamsView from './TeamsView.vue';

const teams = [
  { id: 't1', name: 'Squirrels', role: 'owner', member_count: 1 },
  { id: 't2', name: 'Badgers', role: 'member', member_count: 3 },
];

describe('TeamsView', () => {
  it('lists teams with member counts and opens one', async () => {
    mockApi({ 'GET /teams': { teams } });
    const { wrapper, path } = await mountView(TeamsView, '/teams');
    expect(wrapper.findAll('.card').map((c) => c.text())).toEqual([
      expect.stringMatching(/Squirrels.*1 member(?!s)/),
      expect.stringMatching(/Badgers.*3 members/),
    ]);
    await wrapper.findAll('.card')[1].trigger('click');
    await new Promise((r) => setTimeout(r));
    expect(path()).toBe('/teams/t2');
  });

  it('encourages creating a team when there is none', async () => {
    mockApi({ 'GET /teams': { teams: [] } });
    expect((await mountView(TeamsView)).text()).toContain('not in a team yet');
  });

  it('creates a team with a trimmed name and opens it', async () => {
    const api = mockApi({ 'GET /teams': { teams: [] }, 'POST /teams': { team: { id: 'new' } } });
    const { wrapper, button, click, path } = await mountView(TeamsView, '/teams');
    await click('Create team');
    expect(button('Create team').attributes('disabled')).toBeDefined(); // no name yet
    await wrapper.find('#teamname').setValue(' Otters ');
    await click('Create team');
    expect(api.sent('POST /teams')).toEqual([{ name: 'Otters' }]);
    expect(path()).toBe('/teams/new');
  });

  it('keeps the form and explains when creating fails', async () => {
    mockApi({ 'GET /teams': { teams: [] }, 'POST /teams': fail(500) });
    const { wrapper, click, path } = await mountView(TeamsView, '/teams');
    await click('Create team');
    await wrapper.find('#teamname').setValue('Otters');
    await click('Create team');
    expect(wrapper.find('.error').text()).toContain('Something went wrong');
    expect(wrapper.find<HTMLInputElement>('#teamname').element.value).toBe('Otters');
    expect(path()).toBe('/teams');
  });

  it('reports a failed load', async () => {
    mockApi({ 'GET /teams': fail(500) });
    expect((await mountView(TeamsView)).wrapper.find('.error').exists()).toBe(true);
  });
});
