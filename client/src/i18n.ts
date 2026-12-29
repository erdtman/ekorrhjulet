import { createI18n } from 'vue-i18n';
import en from './locales/en.json';
import sv from './locales/sv.json';

/** Swedish if the browser says so, else English; overridable per user (§7). */
export function detectLocale(): 'sv' | 'en' {
  return navigator.language?.toLowerCase().startsWith('sv') ? 'sv' : 'en';
}

export const i18n = createI18n({
  legacy: false,
  locale: detectLocale(),
  fallbackLocale: 'en',
  messages: { en, sv },
});

export function setLocale(locale: string): void {
  i18n.global.locale.value = locale.startsWith('sv') ? 'sv' : 'en';
  document.documentElement.lang = i18n.global.locale.value;
}
