<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError, type Exercise, type StatsPayload, type TeamDetail } from '../api';
import Heatmap from '../components/Heatmap.vue';
import { formatTime } from '../dates';
import { exerciseName, store } from '../store';

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const teamId = String(route.params.id);

const detail = ref<TeamDetail | null>(null);
const catalog = ref<Map<string, Exercise>>(new Map());
const inviteEmail = ref('');
const inviteMsg = ref('');
const busy = ref(false);
const error = ref('');
const memberView = ref<(StatsPayload & { user: { id: string; display_name: string } }) | null>(null);

const teamHeatmapData = computed(() => {
  const out: Record<string, number> = {};
  for (const cell of detail.value?.heatmap ?? []) out[cell.date] = cell.share;
  return out;
});

async function load() {
  try {
    const [d, c] = await Promise.all([api.teamDetail(teamId), api.catalog()]);
    detail.value = d;
    catalog.value = new Map(c.exercises.map((e) => [e.id, e]));
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) router.replace('/teams');
    else error.value = t('common.error');
  }
}

async function invite() {
  busy.value = true;
  inviteMsg.value = '';
  error.value = '';
  try {
    await api.invite(teamId, inviteEmail.value.trim());
    inviteMsg.value = t('teams.inviteSent');
    inviteEmail.value = '';
  } catch (err) {
    if (err instanceof ApiError && err.code === 'already_member') error.value = t('teams.alreadyMember');
    else if (err instanceof ApiError && err.code === 'invalid_email') error.value = t('login.invalidEmail');
    else error.value = t('common.error');
  } finally {
    busy.value = false;
  }
}

async function leave() {
  if (!confirm(t('teams.leaveConfirm'))) return;
  await api.leaveTeam(teamId);
  router.replace('/teams');
}

async function removeMember(userId: string, name: string) {
  if (!confirm(t('teams.removeConfirm', { name }))) return;
  await api.removeMember(teamId, userId);
  await load();
}

async function openMember(userId: string) {
  memberView.value = null;
  try {
    memberView.value = await api.memberStats(teamId, userId);
  } catch {
    /* ignore */
  }
}

function exName(id: string): string {
  const e = catalog.value.get(id);
  return e ? exerciseName(e, store.user?.locale ?? locale.value) : id;
}

const medals = ['🥇', '🥈', '🥉'];

onMounted(load);
</script>

<template>
  <div>
    <div v-if="!detail" class="muted">{{ t('common.loading') }}</div>
    <template v-else>
      <h1>{{ detail.team.name }}</h1>

      <div class="tiles">
        <div class="tile">
          <div class="value">🔥 {{ detail.full_team_streak }}</div>
          <div class="label">{{ t('teams.fullTeamStreak') }} — {{ t('teams.fullTeamStreakHint') }}</div>
        </div>
        <div class="tile">
          <div class="value">{{ detail.pct_week }}%</div>
          <div class="label">{{ t('teams.pctWeek') }} ({{ t('teams.pctMonth') }}: {{ detail.pct_month }}%)</div>
        </div>
      </div>

      <h2>{{ t('teams.teamHeatmap') }}</h2>
      <div class="card">
        <Heatmap :data="teamHeatmapData" :today="detail.heatmap[detail.heatmap.length - 1]?.date ?? ''" mode="team" />
      </div>

      <h2>{{ t('teams.leaderboard') }}</h2>
      <div class="card">
        <div v-for="(entry, i) in detail.leaderboard" :key="entry.user_id" class="list-item" style="cursor: pointer" @click="openMember(entry.user_id)">
          <div>
            <span style="margin-right: 8px">{{ medals[i] ?? `${i + 1}.` }}</span>
            <span style="font-weight: 700">{{ entry.display_name }}</span>
          </div>
          <div>
            🔥 {{ entry.current_streak }}
            <span class="muted" style="margin-left: 8px">{{ entry.today_count }}/{{ detail.daily_target }}</span>
          </div>
        </div>
      </div>

      <h2>{{ t('teams.stream') }}</h2>
      <div class="card">
        <div v-for="(item, i) in detail.stream" :key="i" class="stream-item">
          <div style="flex: 1">
            <template v-if="item.type === 'join'">👋 {{ t('teams.joined', { name: item.display_name }) }}</template>
            <template v-else>
              {{ t('teams.didExercise', { name: item.display_name, exercise: exName(item.exercise_id ?? '') }) }}
              <span v-if="item.completed_day" class="badge">✅ {{ t('teams.completedDay') }}</span>
              <span v-if="item.milestone_streak" class="badge">🏆 {{ t('teams.milestone', { n: item.milestone_streak }) }}</span>
            </template>
          </div>
          <div class="when">{{ formatTime(item.at, locale) }}</div>
        </div>
      </div>

      <h2>{{ t('teams.invite') }}</h2>
      <div class="card">
        <input v-model="inviteEmail" type="email" inputmode="email" :placeholder="t('login.email')" @keyup.enter="invite" />
        <button :disabled="busy || !inviteEmail.includes('@')" @click="invite">{{ t('teams.inviteSend') }}</button>
        <p v-if="inviteMsg" class="muted" style="margin-top: 8px">{{ inviteMsg }}</p>
      </div>

      <h2>{{ t('teams.members', detail.members.length) }}</h2>
      <div class="card">
        <div v-for="m in detail.members" :key="m.user_id" class="list-item">
          <div style="cursor: pointer" @click="openMember(m.user_id)">
            {{ m.display_name }}
            <span v-if="m.role === 'owner'" class="badge">{{ t('teams.owner') }}</span>
          </div>
          <button
            v-if="detail.role === 'owner' && m.user_id !== store.user?.id"
            class="danger small"
            @click="removeMember(m.user_id, m.display_name)"
          >
            {{ t('teams.remove') }}
          </button>
        </div>
      </div>

      <button class="danger" style="margin-top: 8px" @click="leave">{{ t('teams.leave') }}</button>
    </template>
    <p v-if="error" class="error">{{ error }}</p>

    <div v-if="memberView" class="modal-backdrop" @click.self="memberView = null">
      <div class="modal">
        <h2 style="margin-top: 0">{{ memberView.user.display_name }}</h2>
        <Heatmap :data="memberView.heatmap" :today="memberView.today" mode="personal" />
        <div class="tiles" style="margin-top: 12px">
          <div class="tile">
            <div class="value">🔥 {{ memberView.stats.current_streak }}</div>
            <div class="label">{{ t('history.currentStreak') }}</div>
          </div>
          <div class="tile">
            <div class="value">{{ memberView.stats.pct_week }}%</div>
            <div class="label">{{ t('history.week') }}</div>
          </div>
        </div>
        <button class="secondary" style="margin-top: 14px" @click="memberView = null">{{ t('common.close') }}</button>
      </div>
    </div>
  </div>
</template>
