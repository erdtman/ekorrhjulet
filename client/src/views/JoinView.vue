<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '../api';
import { loadUser, store } from '../store';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const token = String(route.params.token);

const info = ref<{ team_name: string; inviter_name: string; valid: boolean; expired: boolean } | null>(null);
const error = ref('');
const busy = ref(false);

async function load() {
  try {
    info.value = await api.inviteInfo(token);
  } catch {
    error.value = t('join.invalid');
  }
}

async function accept() {
  busy.value = true;
  error.value = '';
  try {
    const { team_id } = await api.acceptInvite(token);
    router.replace(`/teams/${team_id}`);
  } catch (err) {
    if (err instanceof ApiError && err.code === 'expired') error.value = t('join.expired');
    else if (err instanceof ApiError && err.code === 'already_used') error.value = t('join.used');
    else error.value = t('common.error');
  } finally {
    busy.value = false;
  }
}

function signIn() {
  router.push({ name: 'login', query: { redirect: `/join/${token}` } });
}

onMounted(async () => {
  if (!store.loaded) await loadUser();
  await load();
});
</script>

<template>
  <div style="padding-top: 10vh">
    <h1>{{ t('join.title') }}</h1>
    <div class="card">
      <p v-if="!info && !error" class="muted">{{ t('common.loading') }}</p>
      <template v-if="info">
        <p>{{ t('join.invitedBy', { name: info.inviter_name, team: info.team_name }) }}</p>
        <p v-if="info.expired" class="error">{{ t('join.expired') }}</p>
        <p v-else-if="!info.valid" class="error">{{ t('join.used') }}</p>
        <template v-else>
          <button v-if="store.user" :disabled="busy" @click="accept">{{ t('join.accept') }}</button>
          <template v-else>
            <p class="muted">{{ t('join.signInFirst') }}</p>
            <button @click="signIn">{{ t('login.title') }}</button>
          </template>
        </template>
      </template>
      <p v-if="error" class="error">{{ error }}</p>
    </div>
  </div>
</template>
