import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { i18n, setLocale } from '../i18n';
import Heatmap from './Heatmap.vue';

const TODAY = '2026-07-01'; // a Wednesday

function heatmap(props: Partial<InstanceType<typeof Heatmap>['$props']> = {}) {
  const wrapper = mount(Heatmap, { props: { data: {}, today: TODAY, weeks: 2, ...props }, global: { plugins: [i18n] } });
  const cells = wrapper.findAll('.heatmap .cell');
  return { wrapper, cells, alpha: (i: number) => Number(cells[i].attributes('style')?.match(/([\d.]+)\)/)?.[1]) };
}

// With weeks=2 the grid is Monday 06-22 .. Sunday 07-05, so 07-01 has index 9.
describe('Heatmap grid', () => {
  it('ends on the Sunday of the current week, with days after today blank', () => {
    const { cells } = heatmap();
    expect(cells).toHaveLength(14);
    expect(cells.map((c) => c.classes().includes('future'))).toEqual([...Array(10).fill(false), ...Array(4).fill(true)]);
  });

  it('spans a trailing year by default', () => {
    expect(heatmap({ weeks: undefined }).cells).toHaveLength(53 * 7);
  });

  it('has no future cells on a Sunday and six on a Monday', () => {
    const future = (today: string) => heatmap({ today }).wrapper.findAll('.future').length;
    expect([future('2026-07-05'), future('2026-06-29')]).toEqual([0, 6]);
  });

  it('labels a month above its first week only, in the app language', async () => {
    const { wrapper } = heatmap({ weeks: 4, today: '2026-07-08' }); // weeks of 06-15, 06-22, 06-29, 07-06
    const labels = () => wrapper.findAll('.heatmap-months span').map((s) => s.text());
    expect(labels()).toEqual(['Jun', '', '', 'Jul']);
    setLocale('sv');
    await wrapper.vm.$nextTick();
    expect(labels()).toEqual(['juni', '', '', 'juli']);
  });
});

describe('Heatmap shading', () => {
  it('personal: stronger with each exercise, full at four', () => {
    const { cells, alpha } = heatmap({
      data: { '2026-06-22': 1, '2026-06-23': 2, '2026-06-24': 3, '2026-06-25': 4, '2026-06-26': 5 },
    });
    expect(alpha(0)).toBeGreaterThan(0);
    expect(alpha(1)).toBeGreaterThan(alpha(0));
    expect(alpha(2)).toBeGreaterThan(alpha(1));
    expect(cells.slice(0, 6).map((c) => c.classes('full'))).toEqual([false, false, false, true, true, false]);
    expect(cells[5].attributes('style')).toBeUndefined(); // nothing done
  });

  it('team: by share of members, solid when everyone finished', () => {
    const { cells, alpha } = heatmap({ mode: 'team', data: { '2026-06-22': 0, '2026-06-23': 0.5 } });
    expect(cells[0].classes('team')).toBe(false);
    expect(cells[1].classes('team')).toBe(true);
    expect(alpha(1)).toBeCloseTo(0.625);
    const full = heatmap({ mode: 'team', data: { '2026-06-22': 1 } });
    expect(full.cells[0].attributes('style')).toMatch(/rgb\(16, 185, 129\)|rgba\(16, 185, 129, 1\)/);
  });
});

describe('Heatmap selection', () => {
  it('selects past days and today, but not future ones', async () => {
    const { wrapper, cells } = heatmap();
    await cells[0].trigger('click');
    await cells[9].trigger('click');
    await cells[10].trigger('click');
    expect(wrapper.emitted('select')).toEqual([['2026-06-22'], [TODAY]]);
  });
});
