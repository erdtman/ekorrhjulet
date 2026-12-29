<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { setLocale } from './i18n';
import { store } from './store';

const route = useRoute();
const showNav = computed(() => store.user?.onboarded && !['login', 'onboarding', 'join'].includes(String(route.name)));

watch(
  () => store.user?.locale,
  (locale) => {
    if (locale) setLocale(locale);
  },
  { immediate: true },
);
</script>

<template>
  <main>
    <router-view />
  </main>
  <nav v-if="showNav" class="tabbar">
    <router-link to="/" :aria-label="$t('nav.home')"><span class="icon">💪</span></router-link>
    <router-link to="/history" :aria-label="$t('nav.history')"><span class="icon">📅</span></router-link>
    <router-link to="/teams" :aria-label="$t('nav.teams')"><span class="icon">👥</span></router-link>
    <router-link to="/settings" :aria-label="$t('nav.settings')"><span class="icon">⚙️</span></router-link>
  </nav>
</template>
