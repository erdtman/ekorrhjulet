<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api, type Exercise, type TodayPayload } from '../api';
import { exerciseName, exerciseNotes, store } from '../store';

const { t, locale } = useI18n();

const today = ref<TodayPayload | null>(null);
const streak = ref<number | null>(null);
const busyCategory = ref<string | null>(null);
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

async function checkOff(category: Exercise['category'], done: boolean, box: HTMLInputElement) {
  if (done || busyCategory.value) return;
  busyCategory.value = category;
  error.value = '';
  try {
    const { activity: _logged, ...payload } = await api.logActivity(category);
    today.value = payload;
    const res = payload;
    if (res.done_count >= res.daily_target) {
      const s = await api.stats();
      streak.value = s.stats.current_streak;
    }
  } catch {
    error.value = t('common.error');
    // The browser checked the box on tap; Vue won't undo that, as item.done didn't change.
    box.checked = today.value?.items.find((i) => i.category === category)?.done ?? false;
    await load();
  } finally {
    busyCategory.value = null;
  }
}

onMounted(load);
</script>

<template>
  <div class="home">
    <div v-if="streak !== null && streak > 0" class="muted" style="text-align: right; margin-bottom: 8px">
      🔥 {{ t('home.days', streak) }}
    </div>

    <div v-if="!today" class="muted">{{ t('common.loading') }}</div>
    <template v-else>
      <div v-if="today.yesterday.length" class="card yesterday-card">
        <div>
          <div class="muted" style="margin-bottom: 4px">{{ t('home.yesterday') }}</div>
          <div v-for="y in today.yesterday" :key="y.category" class="exercise-row" :class="{ done: y.done }">
            <input type="checkbox" class="checkbox" :checked="y.done" disabled />
            <div class="grow">
              <div class="cat">{{ t(`category.${y.category}`) }}</div>
              <div class="name" :class="{ missed: !y.done }">{{ exerciseName(y.exercise, store.user?.locale ?? locale) }}</div>
            </div>
          </div>
        </div>
      </div>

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
            :disabled="item.done || busyCategory !== null"
            @change="checkOff(item.category, item.done, $event.target as HTMLInputElement)"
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
    </template>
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

/* Cap the view at the visible area (viewport minus main padding + tab bar)
   so the page itself never scrolls; yesterday/tomorrow absorb the squeeze. */
.home {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 116px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
}

.home > * {
  flex: 0 0 auto;
}

/* yesterday: same layout as today's card, grayed out with an upward fade.
   Content anchors to the bottom so a squeeze clips into the top fade. */
.yesterday-card {
  flex: 0 1 auto;
  min-height: 82px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  filter: grayscale(0.7);
  mask-image: linear-gradient(to top, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0.4) 65%, rgba(0, 0, 0, 0.08) 100%);
  -webkit-mask-image: linear-gradient(to top, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0.4) 65%, rgba(0, 0, 0, 0.08) 100%);
}

.yesterday-card .name.missed {
  text-decoration: line-through;
  opacity: 0.6;
}

/* tomorrow: same layout as today's card, grayed out with a downward fade.
   Shrinks a bit more eagerly than yesterday when space is tight. */
.tomorrow-card {
  flex: 0 3 auto;
  min-height: 82px;
  overflow: hidden;
  margin-bottom: 0;
  filter: grayscale(0.7);
  mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0.4) 65%, rgba(0, 0, 0, 0.08) 100%);
  -webkit-mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0.4) 65%, rgba(0, 0, 0, 0.08) 100%);
}
</style>
