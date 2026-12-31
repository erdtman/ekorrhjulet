<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { api, ApiError } from '../api';
import { store } from '../store';

const { t, locale } = useI18n();
const router = useRouter();
const route = useRoute();

const step = ref<'email' | 'code'>('email');
const email = ref('');
const code = ref('');
const error = ref('');
const busy = ref(false);

async function sendCode() {
  error.value = '';
  busy.value = true;
  try {
    await api.requestOtp(email.value.trim(), locale.value);
    step.value = 'code';
    code.value = '';
  } catch (err) {
    if (err instanceof ApiError && err.code === 'cooldown') step.value = 'code';
    else if (err instanceof ApiError && err.code === 'rate_limited') error.value = t('login.rateLimited');
    else if (err instanceof ApiError && err.code === 'invalid_email') error.value = t('login.invalidEmail');
    else error.value = t('common.error');
  } finally {
    busy.value = false;
  }
}

async function verify() {
  error.value = '';
  busy.value = true;
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const { user } = await api.verifyOtp(email.value.trim(), code.value.trim(), timezone, locale.value, navigator.userAgent.slice(0, 200));
    store.user = user;
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    router.replace(user.onboarded ? redirect : { path: '/onboarding', query: { redirect: route.query.redirect } });
  } catch (err) {
    if (err instanceof ApiError && err.code === 'expired') error.value = t('login.expired');
    else if (err instanceof ApiError && err.code === 'too_many_attempts') error.value = t('login.tooManyAttempts');
    else if (err instanceof ApiError) error.value = t('login.invalidCode');
    else error.value = t('common.error');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div style="padding-top: 12vh">
    <h1 style="text-align: center; font-size: 1.8rem">💪 {{ t('common.appName') }}</h1>
    <div class="card">
      <template v-if="step === 'email'">
        <p class="muted">{{ t('login.intro') }}</p>
        <label for="email">{{ t('login.email') }}</label>
        <input id="email" v-model="email" type="email" autocomplete="email" inputmode="email" @keyup.enter="sendCode" />
        <button :disabled="busy || !email.includes('@')" @click="sendCode">{{ t('login.sendCode') }}</button>
      </template>
      <template v-else>
        <p class="muted">{{ t('login.codeSentTo', { email }) }}</p>
        <label for="code">{{ t('login.code') }}</label>
        <input
          id="code"
          v-model="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          pattern="[0-9]*"
          @keyup.enter="verify"
        />
        <button :disabled="busy || code.trim().length !== 6" @click="verify">{{ t('login.verify') }}</button>
        <p style="text-align: center; margin-top: 12px">
          <a href="#" @click.prevent="sendCode">{{ t('login.resend') }}</a>
        </p>
      </template>
      <p v-if="error" class="error">{{ error }}</p>
    </div>
  </div>
</template>
