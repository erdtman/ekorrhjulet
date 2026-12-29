<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { api, type Exercise, type ReminderSetting } from '../api';
import ExercisePicker from '../components/ExercisePicker.vue';
import TimePicker24 from '../components/TimePicker24.vue';
import { currentSubscription, disablePush, enablePush, pushPermission, pushSupported } from '../push';
import { store } from '../store';

const { t } = useI18n();
const router = useRouter();

const name = ref(store.user?.display_name ?? '');
const timezone = ref(store.user?.timezone ?? 'Europe/Stockholm');
const locale = ref(store.user?.locale ?? 'en');
const reminders = ref<ReminderSetting[]>(
  [1, 2].map((slot) => {
    const existing = store.user?.reminders.find((r) => r.slot === slot);
    return existing ?? { slot: slot as 1 | 2, local_time: slot === 1 ? '07:00' : '19:00', enabled: true };
  }),
);

const catalog = ref<Exercise[]>([]);
const excluded = ref<string[]>([...(store.user?.excluded_exercise_ids ?? [])]);
const timezones: string[] = (Intl as any).supportedValuesOf?.('timeZone') ?? [timezone.value];
const saved = ref(false);
const busy = ref(false);
const error = ref('');
const pushState = ref<'unsupported' | 'denied' | 'on' | 'off'>('off');

async function refreshPushState() {
  if (!pushSupported()) {
    pushState.value = 'unsupported';
    return;
  }
  if (pushPermission() === 'denied') {
    pushState.value = 'denied';
    return;
  }
  pushState.value = (await currentSubscription()) ? 'on' : 'off';
}

async function save() {
  if (!name.value.trim()) return; // wait until the name is valid again
  busy.value = true;
  saved.value = false;
  error.value = '';
  try {
    await api.updateMe({ display_name: name.value.trim(), timezone: timezone.value, locale: locale.value });
    await api.updateExercises(excluded.value);
    const { user } = await api.updateReminders(reminders.value);
    store.user = user;
    saved.value = true;
    setTimeout(() => (saved.value = false), 1800);
  } catch {
    error.value = t('common.error');
  } finally {
    busy.value = false;
  }
}

// Autosave: debounce edits, and hold off while a save is already in flight.
let saveTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  [name, timezone, locale, reminders, excluded],
  () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function trySave() {
      if (busy.value) {
        saveTimer = setTimeout(trySave, 400);
        return;
      }
      void save();
    }, 700);
  },
  { deep: true },
);

async function togglePush() {
  error.value = '';
  try {
    if (pushState.value === 'on') {
      await disablePush();
    } else {
      const result = await enablePush();
      if (result === 'denied') pushState.value = 'denied';
    }
  } catch {
    error.value = t('common.error');
  }
  await refreshPushState();
}

async function signOut() {
  await api.logout();
  store.user = null;
  router.replace('/login');
}

onMounted(async () => {
  await refreshPushState();
  try {
    catalog.value = (await api.catalog()).exercises;
  } catch {
    /* section stays hidden */
  }
});
</script>

<template>
  <div>
    <h1>{{ t('settings.title') }}</h1>

    <h2>{{ t('settings.profile') }}</h2>
    <div class="card">
      <label for="name">{{ t('settings.name') }}</label>
      <input id="name" v-model="name" maxlength="60" />
      <label for="tz">{{ t('settings.timezone') }}</label>
      <select id="tz" v-model="timezone">
        <option v-for="tz in timezones" :key="tz" :value="tz">{{ tz }}</option>
      </select>
      <label for="loc">{{ t('settings.language') }}</label>
      <select id="loc" v-model="locale">
        <option value="sv">{{ t('language.sv') }}</option>
        <option value="en">{{ t('language.en') }}</option>
      </select>
    </div>

    <h2>{{ t('settings.reminders') }}</h2>
    <p class="muted">{{ t('settings.reminderHint') }}</p>
    <div class="card">
      <div v-for="r in reminders" :key="r.slot" class="reminder-row">
        <input v-model="r.enabled" type="checkbox" class="checkbox" />
        <TimePicker24 v-model="r.local_time" :disabled="!r.enabled" />
      </div>
      <div class="push-controls">
        <p v-if="pushState === 'unsupported'" class="muted" style="margin: 0">{{ t('settings.pushUnsupported') }}</p>
        <p v-else-if="pushState === 'denied'" class="muted" style="margin: 0">{{ t('settings.pushDenied') }}</p>
        <template v-else>
          <p v-if="pushState === 'on'" class="muted" style="margin: 0 0 10px">✅ {{ t('settings.pushEnabled') }}</p>
          <button class="secondary" @click="togglePush">
            {{ pushState === 'on' ? t('settings.disablePush') : t('settings.enablePush') }}
          </button>
        </template>
      </div>
    </div>

    <template v-if="catalog.length">
      <h2>{{ t('exercises.title') }}</h2>
      <p class="muted">{{ t('exercises.hint') }}</p>
      <ExercisePicker v-model="excluded" :exercises="catalog" />
    </template>

    <p v-if="error" class="error">{{ error }}</p>

    <button class="danger" style="margin-top: 16px" @click="signOut">{{ t('settings.signOut') }}</button>

    <transition name="toast">
      <div v-if="saved" class="save-toast">✓ {{ t('common.saved') }}</div>
    </transition>
  </div>
</template>

<style scoped>
.save-toast {
  position: fixed;
  top: calc(14px + env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
  background: var(--surface-2);
  border: 1px solid var(--accent);
  color: var(--accent);
  font-size: 0.85rem;
  font-weight: 700;
  padding: 6px 14px;
  border-radius: 999px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  z-index: 60;
  pointer-events: none;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.25s, transform 0.25s;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-8px);
}
</style>
