<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

/**
 * One-time code entry with one box per digit. The boxes have no maxlength:
 * autofill and keyboard suggestions put the whole code into a single box as
 * ordinary input, and a limit would cut it down to its first digit.
 */

const LENGTH = 6;

/** `id` goes on the first box, so that a <label for> leads there. */
defineProps<{ id?: string }>();
const code = defineModel<string>({ required: true });

const { t } = useI18n();
const boxes = ref<HTMLInputElement[]>([]);

const split = (value: string) => Array.from({ length: LENGTH }, (_, i) => value[i] ?? '');
// Kept per box, since a digit erased in the middle leaves a gap `code` can't express.
const digits = ref(split(code.value));
watch(code, (value) => {
  if (value !== digits.value.join('')) digits.value = split(value);
});

function focus(box: number) {
  boxes.value[box]?.focus();
  boxes.value[box]?.select(); // so that typing replaces the digit
}

/** Enters digits as if typed one by one from `box`; a complete code always starts at the first. */
function enter(box: number, entered: string) {
  const start = entered.length >= LENGTH ? 0 : box;
  const fitting = [...entered].slice(0, LENGTH - start);
  fitting.forEach((digit, i) => (digits.value[start + i] = digit));
  code.value = digits.value.join('');
  focus(Math.min(start + fitting.length, LENGTH - 1));
}

function erase(box: number) {
  digits.value[box] = '';
  code.value = digits.value.join('');
  focus(box);
}

const onlyDigits = (text: string) => text.replace(/\D/g, '');

function onInput(box: number, event: Event) {
  const input = event.target as HTMLInputElement;
  const previous = digits.value[box];
  let entered = onlyDigits(input.value);
  // Typed next to the digit already there rather than over it: keep the new one.
  if (previous && entered.length === 2) entered = entered.replace(previous, '');

  if (entered) enter(box, entered);
  else if (!input.value) erase(box);
  input.value = digits.value[box]; // Vue won't undo what was typed if the digit is unchanged
}

function onPaste(box: number, event: ClipboardEvent) {
  const entered = onlyDigits(event.clipboardData?.getData('text') ?? '');
  if (entered) enter(box, entered);
}

/** The reverse of typing: from an empty box, step back and erase the digit before it. */
function onBackspace(box: number) {
  erase(digits.value[box] ? box : Math.max(box - 1, 0));
}
</script>

<template>
  <div class="otp" role="group">
    <input
      v-for="(digit, i) in digits"
      :id="i === 0 ? id : undefined"
      :key="i"
      ref="boxes"
      :value="digit"
      :aria-label="t('login.codeDigit', { n: i + 1, total: LENGTH })"
      :autocomplete="i === 0 ? 'one-time-code' : 'off'"
      inputmode="numeric"
      pattern="[0-9]*"
      @input="onInput(i, $event)"
      @paste.prevent="onPaste(i, $event)"
      @keydown.backspace.prevent="onBackspace(i)"
      @keydown.left.prevent="focus(i - 1)"
      @keydown.right.prevent="focus(i + 1)"
      @focus="focus(i)"
      @click="focus(i)"
    />
  </div>
</template>

<style scoped>
.otp {
  display: flex;
  gap: 8px;
}

.otp input {
  flex: 1;
  min-width: 0;
  padding: 12px 0;
  text-align: center;
  font-size: 1.4rem;
  font-weight: 700;
}
</style>
