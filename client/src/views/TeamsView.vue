<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { api, type TeamSummary } from '../api';

const { t } = useI18n();
const router = useRouter();

const teams = ref<TeamSummary[] | null>(null);
const creating = ref(false);
const name = ref('');
const busy = ref(false);
const error = ref('');

async function load() {
  try {
    teams.value = (await api.teams()).teams;
  } catch {
    error.value = t('common.error');
  }
}

async function create() {
  busy.value = true;
  error.value = '';
  try {
    const { team } = await api.createTeam(name.value.trim());
    router.push(`/teams/${team.id}`);
  } catch {
    error.value = t('common.error');
  } finally {
    busy.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <h1>{{ t('teams.title') }}</h1>
    <div v-if="teams === null" class="muted">{{ t('common.loading') }}</div>
    <template v-else>
      <p v-if="teams.length === 0" class="muted">{{ t('teams.empty') }}</p>
      <div v-for="team in teams" :key="team.id" class="card spread" style="cursor: pointer" @click="router.push(`/teams/${team.id}`)">
        <div>
          <div style="font-weight: 700">{{ team.name }}</div>
          <div class="muted">{{ t('teams.members', team.member_count) }}</div>
        </div>
        <div>›</div>
      </div>

      <div v-if="creating" class="card">
        <label for="teamname">{{ t('teams.name') }}</label>
        <input id="teamname" v-model="name" maxlength="60" @keyup.enter="create" />
        <button :disabled="busy || !name.trim()" @click="create">{{ t('teams.create') }}</button>
      </div>
      <button v-else class="secondary" @click="creating = true">＋ {{ t('teams.create') }}</button>
    </template>
    <p v-if="error" class="error">{{ error }}</p>
  </div>
</template>
