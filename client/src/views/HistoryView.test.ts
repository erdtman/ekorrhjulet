import { flushPromises } from '@vue/test-utils';
import { beforeEach, describe, expect, it } from 'vitest';
import { store } from '../store';
import { catalog, stats, user } from '../testing/fixtures';
import { deferred, fail, mockApi } from '../testing/mock-api';
import { mountView } from '../testing/mount';
import HistoryView from './HistoryView.vue';

const activity = (exercise_id: string, performed_at: string, note: string | null = null) => ({
  id: performed_at, performed_on: performed_at.slice(0, 10), performed_at, exercise_id, note,
});

async function history(routes: Record<string, unknown> = {}) {
  const api = mockApi({ 'GET /stats': stats({}, { '2026-06-30': 2 }), 'GET /catalog': { exercises: catalog }, ...routes });
  const view = await mountView(HistoryView);
  /** Opens the day `n` cells before today. */
  const openDay = async (n: number) => {
    const past = view.wrapper.findAll('.heatmap .cell:not(.future)');
    await past[past.length - 1 - n].trigger('click');
    await flushPromises();
  };
  return { api, openDay, modal: () => view.wrapper.find('.modal'), ...view };
}

beforeEach(() => {
  store.user = user();
});

describe('HistoryView', () => {
  it('shows each statistic under its own label', async () => {
    const { wrapper } = await history({
      'GET /stats': stats({
        current_streak: 3, longest_streak_all_time: 40, longest_streak_year: 21, longest_streak_month: 9,
        pct_week: 83.3, pct_month: 70, pct_year: 60, pct_prev_week: 50, pct_prev_month: 41, pct_prev_year: 32,
      }),
    });
    const tiles = wrapper.findAll('.tile').map((tile) => [tile.find('.value').text(), tile.find('.label').text()]);
    expect(tiles).toEqual([
      ['🔥 3', 'Current streak'],
      ['40', 'Longest ever'],
      ['21', 'Longest this year'],
      ['9', 'Longest this month'],
      ['83.3%', 'This week (Last week: 50%)'],
      ['70%', 'This month (Last month: 41%)'],
      ['60%', 'This year (Last year: 32%)'],
    ]);
  });

  it('opens a day with its exercises, categories, notes and times', async () => {
    const { openDay, modal, click } = await history({
      'GET /activities/day/2026-06-30': { activities: [
        activity('bal-1', '2026-06-30T06:15:00.000Z', 'felt good'),
        activity('retired-exercise', '2026-06-30T17:00:00.000Z'),
      ] },
    });
    await openDay(1);
    expect(modal().text()).toContain('Activities on Jun 30, 2026');
    const items = modal().findAll('.list-item').map((i) => i.text());
    expect(items[0]).toMatch(/bal exercise 1.*Core.*felt good.*6:15\sAM/);
    expect(items[1]).toContain('retired-exercise'); // unknown id: still listed
    await click('Close');
    expect(modal().exists()).toBe(false);
  });

  it('shows no time for an exercise added the day after', async () => {
    const late = activity('ben-1', '2026-06-30T22:30:00.000Z'); // 00:30 on 07-01 in Stockholm
    const { openDay, modal } = await history({
      'GET /activities/day/2026-06-30': { activities: [activity('bal-1', '2026-06-30T21:30:00.000Z'), late] },
    });
    await openDay(1);
    const items = modal().findAll('.list-item').map((i) => i.text());
    expect(items[0]).toMatch(/9:30\sPM/);
    expect(items[1]).toMatch(/ben exercise 1.*Added later$/);
  });

  it('says so when a day is empty, and closes on a backdrop click', async () => {
    const { wrapper, openDay, modal } = await history({ 'GET /activities/day/2026-07-01': { activities: [] } });
    await openDay(0);
    expect(modal().text()).toContain('No activities this day');
    await modal().trigger('click');
    expect(modal().exists()).toBe(true); // clicks inside don't close it
    await wrapper.find('.modal-backdrop').trigger('click');
    expect(modal().exists()).toBe(false);
  });

  it('never shows the previous day’s activities while the next one loads', async () => {
    const slow = deferred<object>();
    const { openDay, modal } = await history({
      'GET /activities/day/2026-06-30': { activities: [activity('bal-1', '2026-06-30T06:15:00.000Z')] },
      'GET /activities/day/2026-06-29': () => slow.promise,
    });
    await openDay(1);
    await openDay(2);
    expect(modal().text()).toContain('Jun 29, 2026');
    expect(modal().text()).not.toContain('bal exercise 1');
    slow.resolve({ activities: [] });
    await flushPromises();
  });

  it('still opens the day when its activities fail to load', async () => {
    const { openDay, modal } = await history({ 'GET /activities/day/2026-07-01': fail(500) });
    await openDay(0);
    expect(modal().text()).toContain('Jul 1, 2026');
  });

  it('reports a failed load', async () => {
    expect((await history({ 'GET /stats': fail(500) })).wrapper.find('.error').text()).toContain('Something went wrong');
  });
});
