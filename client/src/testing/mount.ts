import { flushPromises, mount } from '@vue/test-utils';
import type { Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { i18n } from '../i18n';

const Stub = { template: '<div />' };

/**
 * Mounts a view at `path` with the app's i18n and stub target routes. Errors
 * that escape the view fail the run, unless an `onError` is given to take them.
 */
export async function mountView(view: Component, path = '/', onError?: (err: unknown) => void) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: Stub },
      { path: '/teams/:id', name: 'team', component: Stub },
      { path: '/join/:token', name: 'join', component: Stub },
      { path: '/:rest(.*)*', component: Stub },
    ],
  });
  await router.push(path);
  const wrapper = mount(view, {
    global: { plugins: [router, i18n], config: onError && { errorHandler: onError } },
    attachTo: document.body,
  });
  await flushPromises();

  const button = (label: string) => {
    const found = wrapper.findAll('button').find((b) => b.text().includes(label));
    if (!found) throw new Error(`no button "${label}" in: ${wrapper.text()}`);
    return found;
  };

  return {
    wrapper,
    button,
    path: () => router.currentRoute.value.fullPath,
    text: () => wrapper.text(),
    async click(label: string) {
      await button(label).trigger('click');
      await flushPromises();
    },
  };
}
