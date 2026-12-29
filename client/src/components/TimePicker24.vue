<script setup lang="ts">
import { computed } from 'vue';

/**
 * 24-hour time picker ("HH:MM"). Native <input type="time"> renders AM/PM on
 * 12-hour-locale devices with no reliable way to force 24h, so we use two
 * native selects instead.
 */

const props = defineProps<{ modelValue: string; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));

const minutes = computed(() => {
  const list = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
  const current = props.modelValue.slice(3, 5);
  if (current && !list.includes(current)) list.push(current);
  return list.sort();
});

const hour = computed({
  get: () => props.modelValue.slice(0, 2),
  set: (h: string) => emit('update:modelValue', `${h}:${props.modelValue.slice(3, 5)}`),
});

const minute = computed({
  get: () => props.modelValue.slice(3, 5),
  set: (m: string) => emit('update:modelValue', `${props.modelValue.slice(0, 2)}:${m}`),
});
</script>

<template>
  <div class="timepicker">
    <select v-model="hour" :disabled="disabled">
      <option v-for="h in hours" :key="h" :value="h">{{ h }}</option>
    </select>
    <span class="sep">:</span>
    <select v-model="minute" :disabled="disabled">
      <option v-for="m in minutes" :key="m" :value="m">{{ m }}</option>
    </select>
  </div>
</template>

<style scoped>
.timepicker {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.timepicker select {
  width: auto;
  margin: 0;
  text-align: center;
}

.timepicker .sep {
  font-weight: 700;
  color: var(--text-dim);
}
</style>
