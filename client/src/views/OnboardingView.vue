<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api, type Exercise } from '../api';
import ExercisePicker from '../components/ExercisePicker.vue';
import TimePicker24 from '../components/TimePicker24.vue';
import { store } from '../store';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();

const name = ref(store.user?.display_name ?? '');
const timezone = ref(store.user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
const locale = ref(store.user?.locale ?? 'en');
const time1 = ref('07:00');
const time2 = ref('19:00');
const catalog = ref<Exercise[]>([]);
const excluded = ref<string[]>([]);
const busy = ref(false);
const error = ref('');

const timezones: string[] = (Intl as any).supportedValuesOf?.('timeZone') ?? [timezone.value];

onMounted(async () => {
  try {
    catalog.value = (await api.catalog()).exercises;
    excluded.value = [...(store.user?.excluded_exercise_ids ?? [])];
  } catch {
    /* picker simply stays empty; selection can be adjusted in settings */
  }
});

async function finish() {
  error.value = '';
  busy.value = true;
  try {
    await api.updateMe({ display_name: name.value.trim(), timezone: timezone.value, locale: locale.value });
    await api.updateExercises(excluded.value);
    const { user } = await api.updateReminders([
      { slot: 1, local_time: time1.value, enabled: true },
      { slot: 2, local_time: time2.value, enabled: true },
    ]);
    store.user = user;
    router.replace(typeof route.query.redirect === 'string' ? route.query.redirect : '/');
  } catch {
    error.value = t('common.error');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div>
    <h1>{{ t('onboarding.title') }}</h1>
    <p class="muted">{{ t('onboarding.intro') }}</p>
    <div class="card">
      <label for="name">{{ t('onboarding.name') }}</label>
      <input id="name" v-model="name" maxlength="60" />

      <label for="tz">{{ t('onboarding.timezone') }}</label>
      <select id="tz" v-model="timezone">
        <option v-for="tz in timezones" :key="tz" :value="tz">{{ tz }}</option>
      </select>

      <label for="loc">{{ t('onboarding.language') }}</label>
      <select id="loc" v-model="locale">
        <option value="sv">{{ t('language.sv') }}</option>
        <option value="en">{{ t('language.en') }}</option>
      </select>
    </div>

    <template v-if="catalog.length">
      <h2>{{ t('exercises.title') }}</h2>
      <p class="muted">{{ t('exercises.hint') }}</p>
      <ExercisePicker v-model="excluded" :exercises="catalog" />
    </template>

    <h2>{{ t('onboarding.remindersTitle') }}</h2>
    <p class="muted">{{ t('onboarding.remindersIntro') }}</p>
    <div class="card">
      <label>{{ t('onboarding.reminder1') }}</label>
      <div style="margin: 4px 0 12px"><TimePicker24 v-model="time1" /></div>
      <label>{{ t('onboarding.reminder2') }}</label>
      <div style="margin: 4px 0 12px"><TimePicker24 v-model="time2" /></div>
    </div>

    <p v-if="error" class="error">{{ error }}</p>
    <button :disabled="busy || !name.trim()" @click="finish">{{ t('onboarding.finish') }}</button>
  </div>
</template>
