<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { addDays, monthLabel, startOfIsoWeek } from '../dates';
import { useI18n } from 'vue-i18n';

const props = withDefaults(
  defineProps<{
    /** date -> activity count (personal) or 0..1 share (team) */
    data: Record<string, number>;
    today: string;
    mode?: 'personal' | 'team';
    weeks?: number;
  }>(),
  { mode: 'personal', weeks: 53 },
);

const emit = defineEmits<{ select: [date: string] }>();
const { locale } = useI18n();
const scroller = ref<HTMLElement | null>(null);

interface Cell {
  date: string;
  cls: string;
  style?: Record<string, string>;
}

const grid = computed<Cell[]>(() => {
  const end = addDays(startOfIsoWeek(props.today), 6); // Sunday of current week
  const start = addDays(end, -(props.weeks * 7 - 1));
  const cells: Cell[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (d > props.today) {
      cells.push({ date: d, cls: 'future' });
      continue;
    }
    const v = props.data[d] ?? 0;
    if (props.mode === 'personal') {
      // v = exercises done (target 4): full color at 4, partial shade at 1-3
      cells.push({
        date: d,
        cls: v >= 4 ? 'full' : '',
        style: v > 0 && v < 4 ? { background: `rgba(16, 185, 129, ${0.15 + (v / 4) * 0.55})` } : undefined,
      });
    } else {
      cells.push({
        date: d,
        cls: v > 0 ? 'team' : '',
        style: v > 0 ? { background: `rgba(16, 185, 129, ${0.25 + v * 0.75})` } : undefined,
      });
    }
  }
  return cells;
});

const monthLabels = computed(() => {
  const labels: string[] = [];
  let prev = '';
  for (let i = 0; i < grid.value.length; i += 7) {
    const month = grid.value[i].date.slice(0, 7);
    labels.push(month !== prev ? monthLabel(grid.value[i].date, locale.value) : '');
    prev = month;
  }
  return labels;
});

onMounted(() => {
  if (scroller.value) scroller.value.scrollLeft = scroller.value.scrollWidth;
});
</script>

<template>
  <div ref="scroller" class="heatmap-scroll">
    <div class="heatmap-months">
      <span v-for="(m, i) in monthLabels" :key="i" style="width: 12px; overflow: visible; white-space: nowrap">{{ m }}</span>
    </div>
    <div class="heatmap">
      <div
        v-for="cell in grid"
        :key="cell.date"
        class="cell"
        :class="cell.cls"
        :style="cell.style"
        @click="cell.cls !== 'future' && emit('select', cell.date)"
      />
    </div>
  </div>
</template>
