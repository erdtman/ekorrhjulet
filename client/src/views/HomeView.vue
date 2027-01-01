<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, type TodayItem, type TodayPayload } from '../api';
import { addDays } from '../dates';
import { exerciseName, exerciseNotes, store } from '../store';

const { t, locale } = useI18n();

const today = ref<TodayPayload | null>(null);
const streak = ref<number | null>(null);
const busy = ref(false);
const error = ref('');

async function load() {
  try {
    const [d, s] = await Promise.all([api.today(), api.stats()]);
    today.value = d;
    streak.value = s.stats.current_streak;
  } catch {
    error.value = t('common.error');
  }
}

/** Logs an exercise for today, or for the earlier day given by `date`. */
async function checkOff(item: TodayItem, event: Event, date?: string) {
  if (item.done || busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    const { activity: _logged, ...payload } = await api.logActivity(item.category, date).catch((e) => {
      // The browser ticked the box by itself; Vue sees no change to undo.
      (event.target as HTMLInputElement).checked = false;
      throw e;
    });
    today.value = payload;
    if ((date ? payload.yesterday : payload.items).every((i) => i.done)) {
      const s = await api.stats();
      streak.value = s.stats.current_streak;
    }
  } catch {
    error.value = t('common.error');
    await load();
  } finally {
    busy.value = false;
  }
}

// Yesterday lies above today in a scroll area that starts out resting on today,
// with PEEK px of yesterday (including the gap between the cards) showing.
const PEEK = 94;
const peek = `${PEEK}px`;
const days = ref<HTMLElement | null>(null);
const now = ref<HTMLElement | null>(null);

// Open once scrolled up to, or if everything fits. Until then a stray tap must
// not log anything, as that can't be undone.
const yesterdayOpen = ref(false);

function onScroll() {
  yesterdayOpen.value = days.value!.scrollTop < 24;
}

function showToday() {
  if (!days.value || !now.value) return;
  days.value.scrollTop = now.value.offsetTop - PEEK;
  onScroll();
}

watch(() => today.value?.today, showToday, { flush: 'post' });
onMounted(load);
</script>

<template>
  <div class="home">
    <div v-if="streak !== null && streak > 0" class="muted" style="text-align: right; margin-bottom: 8px">
      🔥 {{ t('home.days', streak) }}
    </div>

    <div v-if="!today" class="muted">{{ t('common.loading') }}</div>
    <div v-else ref="days" class="days" :class="{ resting: !yesterdayOpen }" @scroll.passive="onScroll">
      <div v-if="today.yesterday.length" class="card yesterday-card">
        <div class="muted" style="margin-bottom: 4px">{{ t('home.yesterday') }}</div>
        <div v-for="y in today.yesterday" :key="y.category" class="exercise-row" :class="{ done: y.done }">
          <input
            type="checkbox"
            class="checkbox"
            :checked="y.done"
            :disabled="y.done || busy"
            @change="checkOff(y, $event, addDays(today.today, -1))"
          />
          <div class="grow">
            <div class="cat">{{ t(`category.${y.category}`) }}</div>
            <div class="name" :class="{ missed: !y.done }">{{ exerciseName(y.exercise, store.user?.locale ?? locale) }}</div>
          </div>
        </div>
      </div>

      <div ref="now" class="now">
        <div class="card today-card" :class="{ complete: today.done_count >= today.daily_target }">
          <div class="spread" style="margin-bottom: 4px">
            <div class="muted">{{ t('home.nextUp') }}</div>
            <div class="dots">
              <span v-for="i in today.daily_target" :key="i" class="dot" :class="{ done: i <= today.done_count }" />
            </div>
          </div>

          <div v-for="item in today.items" :key="item.category" class="exercise-row" :class="{ done: item.done }">
            <input
              type="checkbox"
              class="checkbox"
              :checked="item.done"
              :disabled="item.done || busy"
              @change="checkOff(item, $event)"
            />
            <div class="grow">
              <div class="cat">{{ t(`category.${item.category}`) }}</div>
              <div class="name">{{ exerciseName(item.exercise, store.user?.locale ?? locale) }}</div>
              <div class="muted">{{ exerciseNotes(item.exercise, store.user?.locale ?? locale) }}</div>
            </div>
            <a :href="item.exercise.video_url" target="_blank" rel="noopener">▶ {{ t('home.video') }}</a>
          </div>

          <div v-if="today.done_count >= today.daily_target" class="day-check">✓</div>
        </div>

        <div v-if="today.done_count >= today.daily_target" class="card" style="text-align: center">
          🎉 {{ t('home.allDone') }}
        </div>

        <div class="card tomorrow-card">
          <div class="muted" style="margin-bottom: 4px">{{ t('home.tomorrow') }}</div>
          <div v-for="tm in today.tomorrow" :key="tm.category" class="exercise-row">
            <input type="checkbox" class="checkbox" disabled />
            <div class="grow">
              <div class="cat">{{ t(`category.${tm.category}`) }}</div>
              <div class="name">{{ exerciseName(tm.exercise, store.user?.locale ?? locale) }}</div>
              <div class="muted">{{ exerciseNotes(tm.exercise, store.user?.locale ?? locale) }}</div>
            </div>
            <a :href="tm.exercise.video_url" target="_blank" rel="noopener">▶ {{ t('home.video') }}</a>
          </div>
        </div>
      </div>
    </div>
    <p v-if="error" class="error">{{ error }}</p>
  </div>
</template>

<style scoped>
.exercise-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border);
}

.exercise-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.exercise-row .grow {
  flex: 1;
  min-width: 0;
}

.exercise-row .cat {
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--accent);
}

.exercise-row .name {
  font-weight: 700;
  margin: 2px 0;
}

.exercise-row a {
  color: var(--text-dim);
  font-size: 0.85rem;
  white-space: nowrap;
}

.exercise-row.done .name,
.exercise-row.done .muted {
  text-decoration: line-through;
  opacity: 0.55;
}

/* big overlaid check mark when the day is complete */
.today-card {
  position: relative;
}

.today-card.complete .exercise-row,
.today-card.complete .spread {
  opacity: 0.45;
}

.day-check {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  font-size: 9rem;
  font-weight: 800;
  line-height: 1;
  color: var(--accent);
  text-shadow: 0 6px 32px rgba(16, 185, 129, 0.45);
  animation: day-check-pop 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.35);
}

@keyframes day-check-pop {
  from {
    transform: scale(0.3);
    opacity: 0;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}

/* Fill the visible area (viewport minus main padding + tab bar) so the page
   itself never scrolls; the days scroll inside it. */
.home {
  display: flex;
  flex-direction: column;
  height: calc(100dvh - 116px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
}

.home > * {
  flex: 0 0 auto;
}

.home > .days {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scroll-snap-type: y proximity;
}

/* Scrolling settles on yesterday, on today, or — where today and tomorrow
   don't fit together — on the end of tomorrow. */
.yesterday-card {
  scroll-snap-align: start;
}

.now {
  scroll-snap-align: start;
  scroll-margin-top: v-bind(peek);
  max-height: 100%;
  display: flex;
  flex-direction: column;
}

.tomorrow-card {
  scroll-snap-align: end;
}

/* leaves room for yesterday to show above today */
.yesterday-card + .now {
  max-height: 67%;
}

.now > * {
  flex: 0 0 auto;
}

/* yesterday: same layout as today's card, grayed out with an upward fade until
   it is scrolled to */
.yesterday-card {
  transition: opacity 0.2s, filter 0.2s;
}

.days.resting .yesterday-card {
  pointer-events: none;
  filter: grayscale(0.7);
  opacity: 0.6;
}

.days.resting .yesterday-card .name.missed {
  text-decoration: line-through;
  opacity: 0.6;
}

.days.resting:has(.yesterday-card) {
  mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.1), #000 v-bind(peek));
  -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.1), #000 v-bind(peek));
}

/* tomorrow: same layout as today's card, grayed out with a downward fade.
   Absorbs the squeeze when space is tight. */
.now > .tomorrow-card {
  flex: 0 1 auto;
  min-height: 82px;
  overflow: hidden;
  margin-bottom: 0;
  filter: grayscale(0.7);
  mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0.4) 65%, rgba(0, 0, 0, 0.08) 100%);
  -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0.4) 65%, rgba(0, 0, 0, 0.08) 100%);
}
</style>
