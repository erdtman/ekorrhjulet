<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Exercise } from '../api';
import { exerciseName, exerciseNotes, store } from '../store';

/**
 * Per-category exercise selection. v-model holds the *excluded* exercise ids
 * (default = everything enabled). The last remaining exercise in a category
 * can't be unchecked — every category keeps at least one.
 */

const props = defineProps<{ exercises: Exercise[]; modelValue: string[] }>();
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>();
const { t, locale } = useI18n();

const CATEGORY_ORDER: Exercise['category'][] = ['tryck', 'bal', 'ben', 'drag'];

const grouped = computed(() =>
  CATEGORY_ORDER.map((category) => ({
    category,
    exercises: props.exercises.filter((e) => e.category === category).sort((a, b) => a.pool_order - b.pool_order),
  })).filter((g) => g.exercises.length > 0),
);

const excluded = computed(() => new Set(props.modelValue));

function isIncluded(id: string): boolean {
  return !excluded.value.has(id);
}

function isLastIncluded(e: Exercise): boolean {
  if (!isIncluded(e.id)) return false;
  const group = grouped.value.find((g) => g.category === e.category)!;
  return group.exercises.filter((x) => isIncluded(x.id)).length === 1;
}

function toggle(e: Exercise) {
  if (isIncluded(e.id)) {
    if (isLastIncluded(e)) return;
    emit('update:modelValue', [...props.modelValue, e.id]);
  } else {
    emit('update:modelValue', props.modelValue.filter((id) => id !== e.id));
  }
}
</script>

<template>
  <div>
    <div v-for="group in grouped" :key="group.category" class="card">
      <div class="picker-cat">{{ t(`category.${group.category}`) }}</div>
      <div v-for="e in group.exercises" :key="e.id" class="picker-row" :class="{ off: !isIncluded(e.id) }">
        <input
          type="checkbox"
          class="checkbox"
          :checked="isIncluded(e.id)"
          :disabled="isLastIncluded(e)"
          @change="toggle(e)"
        />
        <div class="grow" @click="toggle(e)">
          <div class="name">{{ exerciseName(e, store.user?.locale ?? locale) }}</div>
          <div class="muted">{{ exerciseNotes(e, store.user?.locale ?? locale) }}</div>
        </div>
        <a :href="e.video_url" target="_blank" rel="noopener">▶</a>
      </div>
    </div>
  </div>
</template>

<style scoped>
.picker-cat {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--accent);
  margin-bottom: 4px;
}

.picker-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}

.picker-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.picker-row .grow {
  flex: 1;
  min-width: 0;
  cursor: pointer;
}

.picker-row .name {
  font-weight: 600;
}

.picker-row.off .name,
.picker-row.off .muted {
  opacity: 0.45;
}

.picker-row a {
  color: var(--text-dim);
  text-decoration: none;
  font-size: 0.9rem;
}
</style>
