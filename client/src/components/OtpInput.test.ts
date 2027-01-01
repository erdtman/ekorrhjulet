import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, ref } from 'vue';
import { i18n } from '../i18n';
import OtpInput from './OtpInput.vue';

function otp(initial = '') {
  const code = ref(initial);
  const Form = defineComponent({
    components: { OtpInput },
    setup: () => ({ code }),
    template: '<OtpInput id="code" v-model="code" />',
  });
  const wrapper = mount(Form, { global: { plugins: [i18n] }, attachTo: document.body });
  const boxes = wrapper.findAll('input');
  const focused = () => boxes.findIndex((b) => b.element === document.activeElement);

  return {
    code,
    boxes,
    focused,
    shown: () => boxes.map((b) => b.element.value || '_').join(''),
    /** Presses keys in whichever box has focus, as a browser would: over the selection, or after the digit. */
    async type(keys: string, { selected = true } = {}) {
      for (const key of keys) {
        const box = boxes[focused()];
        await box.setValue(selected ? key : box.element.value + key);
      }
    },
    backspace: () => boxes[focused()].trigger('keydown', { key: 'Backspace' }),
    paste: (box: number, text: string) => boxes[box].trigger('paste', { clipboardData: { getData: () => text } }),
  };
}

describe('OtpInput', () => {
  it('has a box per digit, the first taking the id and the autofill', () => {
    const { boxes } = otp();
    expect(boxes.map((b) => b.attributes('aria-label'))).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Digit ${n} of 6`));
    expect(boxes.map((b) => b.attributes('id'))).toEqual(['code', ...Array(5).fill(undefined)]);
    expect(boxes.map((b) => b.attributes('autocomplete'))).toEqual(['one-time-code', ...Array(5).fill('off')]);
  });

  it('moves to the next box for each digit and stays in the last', async () => {
    const { boxes, code, focused, shown, type } = otp();
    boxes[0].element.focus();
    await type('1');
    expect([focused(), code.value]).toEqual([1, '1']);
    await type('2345');
    expect([focused(), code.value]).toEqual([5, '12345']);
    await type('6');
    expect([focused(), code.value, shown()]).toEqual([5, '123456', '123456']);
  });

  it('erases one digit per backspace, moving back', async () => {
    const { boxes, backspace, code, focused, type } = otp('123456');
    boxes[5].element.focus();
    await backspace();
    expect([focused(), code.value]).toEqual([5, '12345']);
    await backspace();
    expect([focused(), code.value]).toEqual([4, '1234']);
    await type('9'); // goes where the erased digit was
    expect([focused(), code.value]).toEqual([5, '12349']);
    for (let i = 0; i < 9; i++) await backspace();
    expect([focused(), code.value]).toEqual([0, '']);
  });

  it('erases when the keyboard only reports the emptied box, as on Android', async () => {
    const { boxes, code, focused } = otp('123');
    boxes[2].element.focus();
    await boxes[2].setValue('');
    expect([focused(), code.value]).toEqual([2, '12']);
  });

  it('ignores anything but digits', async () => {
    const { boxes, code, focused, shown, type } = otp('1');
    boxes[1].element.focus();
    await type('a -');
    expect([focused(), code.value, shown()]).toEqual([1, '1', '1_____']);
    boxes[0].element.focus();
    await type('x');
    expect([focused(), code.value, shown()]).toEqual([0, '1', '1_____']);
  });

  it.each([true, false])('replaces the digit in a filled box (selected: %s)', async (selected) => {
    const { boxes, code, focused, shown, type } = otp('123456');
    boxes[2].element.focus();
    await type('9', { selected });
    expect([focused(), code.value]).toEqual([3, '129456']);
    await type('4', { selected }); // the same digit again
    expect([focused(), shown()]).toEqual([4, '129456']);
  });

  it('keeps the other digits in place when one in the middle is erased', async () => {
    const { boxes, backspace, code, shown, type } = otp('123456');
    boxes[2].element.focus();
    await backspace();
    expect([shown(), code.value]).toEqual(['12_456', '12456']);
    await type('3');
    expect(code.value).toBe('123456');
  });

  it.each([
    [0, '123456', '123456', 5],
    [0, ' 123 456\n', '123456', 5],
    [0, '1234567890', '123456', 5],
    [3, '123456', '123456', 5], // a complete code fits only one way
    [0, '123', '123___', 3],
    [2, '34', '__34__', 4],
    [0, 'hello', '______', -1],
  ])('spreads a paste into box %i: %j', async (box, text, expected, next) => {
    const { focused, paste, shown } = otp();
    await paste(box, text);
    expect([shown(), focused()]).toEqual([expected, next]);
  });

  it('spreads a code autofilled into the first box', async () => {
    const { boxes, code, shown } = otp('999');
    await boxes[0].setValue('123456');
    expect([shown(), code.value]).toEqual(['123456', '123456']);
  });

  it('moves between boxes with the arrow keys, selecting the digit', async () => {
    const { boxes, focused } = otp('123456');
    boxes[1].element.focus();
    await boxes[1].trigger('keydown', { key: 'ArrowRight' });
    expect(focused()).toBe(2);
    expect([boxes[2].element.selectionStart, boxes[2].element.selectionEnd]).toEqual([0, 1]);
    await boxes[2].trigger('keydown', { key: 'ArrowLeft' });
    expect(focused()).toBe(1);
    boxes[0].element.focus();
    await boxes[0].trigger('keydown', { key: 'ArrowLeft' });
    expect(focused()).toBe(0);
  });
});
