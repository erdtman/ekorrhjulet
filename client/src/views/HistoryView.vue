<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, type Activity, type Exercise, type StatsPayload } from '../api';
import Heatmap from '../components/Heatmap.vue';
import { formatDate, formatTime, localDate } from '../dates';
import { exerciseName, store } from '../store';

const { t, locale } = useI18n();

const data = ref<StatsPayload | null>(null);
const catalog = ref<Map<string, Exercise>>(new Map());
const dayDate = ref<string | null>(null);
const dayActivities = ref<Activity[]>([]);
const error = ref('');

async function load() {
  try {
    const [s, c] = await Promise.all([api.stats(), api.catalog()]);
    data.value = s;
    catalog.value = new Map(c.exercises.map((e) => [e.id, e]));
  } catch {
    error.value = t('common.error');
  }
}

async function openDay(date: string) {
  dayDate.value = date;
  dayActivities.value = [];
  try {
    dayActivities.value = (await api.dayActivities(date)).activities;
  } catch {
    /* keep empty */
  }
}

function name(a: Activity): string {
  const e = catalog.value.get(a.exercise_id);
  return e ? exerciseName(e, store.user?.locale ?? locale.value) : a.exercise_id;
}

function category(a: Activity): string {
  return catalog.value.get(a.exercise_id)?.category ?? '';
}

/** When it was done; unknown for exercises checked off the day after. */
function time(a: Activity): string {
  const late = localDate(a.performed_at, store.user?.timezone) > a.performed_on;
  return late ? t('history.addedLater') : formatTime(a.performed_at, locale.value);
}

onMounted(load);
</script>

<template>
  <div>
    <h1>{{ t('history.title') }}</h1>
    <div v-if="!data" class="muted">{{ t('common.loading') }}</div>
    <template v-else>
      <div class="card">
        <Heatmap :data="data.heatmap" :today="data.today" mode="personal" @select="openDay" />
        <div class="legend">
          <span><span class="cell" style="background: var(--accent)" />{{ t('history.legendFull') }}</span>
          <span><span class="cell" style="background: rgba(16, 185, 129, 0.42)" />{{ t('history.legendHalf') }}</span>
          <span><span class="cell" style="background: var(--surface-2)" />{{ t('history.legendMissed') }}</span>
        </div>
      </div>

      <h2>{{ t('history.currentStreak') }}</h2>
      <div class="tiles">
        <div class="tile">
          <div class="value">🔥 {{ data.stats.current_streak }}</div>
          <div class="label">{{ t('history.currentStreak') }}</div>
        </div>
        <div class="tile">
          <div class="value">{{ data.stats.longest_streak_all_time }}</div>
          <div class="label">{{ t('history.longestAllTime') }}</div>
        </div>
        <div class="tile">
          <div class="value">{{ data.stats.longest_streak_year }}</div>
          <div class="label">{{ t('history.longestYear') }}</div>
        </div>
        <div class="tile">
          <div class="value">{{ data.stats.longest_streak_month }}</div>
          <div class="label">{{ t('history.longestMonth') }}</div>
        </div>
      </div>

      <h2>%</h2>
      <div class="tiles">
        <div class="tile">
          <div class="value">{{ data.stats.pct_week }}%</div>
          <div class="label">{{ t('history.week') }} ({{ t('history.prevWeek') }}: {{ data.stats.pct_prev_week }}%)</div>
        </div>
        <div class="tile">
          <div class="value">{{ data.stats.pct_month }}%</div>
          <div class="label">{{ t('history.month') }} ({{ t('history.prevMonth') }}: {{ data.stats.pct_prev_month }}%)</div>
        </div>
        <div class="tile">
          <div class="value">{{ data.stats.pct_year }}%</div>
          <div class="label">{{ t('history.year') }} ({{ t('history.prevYear') }}: {{ data.stats.pct_prev_year }}%)</div>
        </div>
      </div>
    </template>
    <p v-if="error" class="error">{{ error }}</p>

    <div v-if="dayDate" class="modal-backdrop" @click.self="dayDate = null">
      <div class="modal">
        <h2 style="margin-top: 0">{{ t('history.dayTitle', { date: formatDate(dayDate, locale) }) }}</h2>
        <p v-if="dayActivities.length === 0" class="muted">{{ t('history.noActivities') }}</p>
        <div v-for="a in dayActivities" :key="a.id" class="list-item">
          <div>
            <div style="font-weight: 700">{{ name(a) }}</div>
            <div class="muted" v-if="category(a)">{{ t(`category.${category(a)}`) }}</div>
            <div v-if="a.note" class="muted">📝 {{ a.note }}</div>
          </div>
          <div class="muted">{{ time(a) }}</div>
        </div>
        <button class="secondary" style="margin-top: 14px" @click="dayDate = null">{{ t('common.close') }}</button>
      </div>
    </div>
  </div>
</template>
