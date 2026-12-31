import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { setLocale } from '../i18n';
import { store } from '../store';
import { unexpectedRequests } from './mock-api';

enableAutoUnmount(afterEach);

beforeEach(() => {
  setLocale('en');
  store.user = null;
  store.loaded = false;
  vi.stubGlobal('fetch', () => {
    throw new Error('use mockApi() to declare the requests this test makes');
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  // Views swallow request errors by design, so surface undeclared calls here.
  expect(unexpectedRequests.splice(0), 'undeclared API requests').toEqual([]);
});
