import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import TimePicker24 from './TimePicker24.vue';

const picker = (props: { modelValue: string; disabled?: boolean }) => {
  const wrapper = mount(TimePicker24, { props });
  const [hour, minute] = wrapper.findAll('select');
  const options = (s: typeof hour) => s.findAll('option').map((o) => o.text());
  return { wrapper, hour, minute, options };
};

describe('TimePicker24', () => {
  it('offers 24 hours and five-minute steps, whatever the device locale', () => {
    const { hour, minute, options } = picker({ modelValue: '19:05' });
    expect(options(hour)).toEqual(Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')));
    expect(options(minute)).toEqual(['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55']);
    expect([hour.element.value, minute.element.value]).toEqual(['19', '05']);
  });

  it('keeps an off-step minute selectable instead of silently changing it', () => {
    const { minute, options } = picker({ modelValue: '07:12' });
    expect(options(minute)).toHaveLength(13);
    expect(options(minute).slice(2, 5)).toEqual(['10', '12', '15']);
    expect(minute.element.value).toBe('12');
  });

  it('changes one part at a time', async () => {
    const { wrapper, hour, minute } = picker({ modelValue: '07:30' });
    await hour.setValue('00');
    await minute.setValue('55');
    expect(wrapper.emitted('update:modelValue')).toEqual([['00:30'], ['07:55']]);
  });

  it('disables both selects', () => {
    const { hour, minute } = picker({ modelValue: '07:30', disabled: true });
    expect([hour.element.disabled, minute.element.disabled]).toEqual([true, true]);
  });
});
