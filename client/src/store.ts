import { reactive } from 'vue';
import { api, type ApiUser } from './api';

/** Minimal app-wide state: the signed-in user, loaded once per page load. */

export const store = reactive({
  user: null as ApiUser | null,
  loaded: false,
});

export async function loadUser(): Promise<ApiUser | null> {
  try {
    const { user } = await api.me();
    store.user = user;
  } catch {
    // 401 (not signed in) or network failure: treat as signed out so the
    // router can land on the login screen instead of blocking navigation.
    store.user = null;
  } finally {
    store.loaded = true;
  }
  return store.user;
}

export function exerciseName(e: { name_sv: string; name_en: string }, locale: string): string {
  return locale.startsWith('sv') ? e.name_sv : e.name_en;
}

export function exerciseNotes(e: { notes_sv: string; notes_en: string }, locale: string): string {
  return locale.startsWith('sv') ? e.notes_sv : e.notes_en;
}
