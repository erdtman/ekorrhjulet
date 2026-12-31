import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { i18n } from '../i18n';
import { store } from '../store';
import { catalog, user } from '../testing/fixtures';
import ExercisePicker from './ExercisePicker.vue';

function picker(excluded: string[] = [], exercises = catalog) {
  const wrapper = mount(ExercisePicker, {
    props: {
      exercises,
      modelValue: excluded,
      'onUpdate:modelValue': (modelValue: string[]) => wrapper.setProps({ modelValue }),
    },
    global: { plugins: [i18n] },
  });
  const row = (name: string) => wrapper.findAll('.picker-row').find((r) => r.text().includes(name))!;
  const box = (name: string) => row(name).find<HTMLInputElement>('input');
  return { wrapper, row, box, excluded: () => wrapper.props('modelValue') };
}

describe('ExercisePicker', () => {
  it('groups by category in rotation order, regardless of input order', () => {
    const { wrapper } = picker([], [...catalog].reverse());
    expect(wrapper.findAll('.picker-cat').map((c) => c.text())).toEqual(['Push', 'Core', 'Legs', 'Pull']);
    expect(wrapper.findAll('.name').slice(0, 4).map((n) => n.text())).toEqual([
      'tryck exercise 1', 'tryck exercise 2', 'tryck exercise 3', 'bal exercise 1',
    ]);
  });

  it('checks everything except the excluded', () => {
    const { wrapper, box } = picker(['bal-2']);
    expect(box('bal exercise 2').element.checked).toBe(false);
    expect(wrapper.findAll<HTMLInputElement>('input').filter((i) => i.element.checked)).toHaveLength(11);
  });

  it('excludes and re-includes through the checkbox or the row text', async () => {
    const { row, box, excluded } = picker();
    await box('bal exercise 2').setValue(false);
    expect(excluded()).toEqual(['bal-2']);
    await row('ben exercise 1').find('.grow').trigger('click');
    expect(excluded()).toEqual(['bal-2', 'ben-1']);
    await box('bal exercise 2').setValue(true);
    expect(excluded()).toEqual(['ben-1']);
  });

  it('protects the last exercise in a category, by checkbox and by row', async () => {
    const { row, box, excluded } = picker(['drag-1', 'drag-2']);
    expect(box('drag exercise 3').element.disabled).toBe(true);
    expect(box('bal exercise 1').element.disabled).toBe(false);
    await row('drag exercise 3').find('.grow').trigger('click');
    expect(excluded()).toEqual(['drag-1', 'drag-2']);
  });

  it('unlocks it again when another one is included', async () => {
    const { box } = picker(['drag-1', 'drag-2']);
    await box('drag exercise 1').setValue(true);
    expect(box('drag exercise 3').element.disabled).toBe(false);
  });

  it('uses the user’s saved language over the browser’s', () => {
    store.user = user({ locale: 'sv' });
    expect(picker().row('tryck övning 1').text()).toContain('tryck anteckning 1');
  });
});
