import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import App from './App.vue';
import { i18n } from './i18n';
import { store } from './store';
import { user } from './testing/fixtures';

async function app(routeName: string) {
  const names = ['home', 'history', 'teams', 'settings', 'login', 'onboarding', 'join'];
  const router = createRouter({
    history: createMemoryHistory(),
    routes: names.map((name) => ({ path: name === 'home' ? '/' : `/${name}`, name, component: { template: `<p>${name} page</p>` } })),
  });
  await router.push({ name: routeName });
  return mount(App, { global: { plugins: [router, i18n] } });
}

describe('App', () => {
  it('shows labelled navigation next to the page for onboarded users', async () => {
    store.user = user();
    const wrapper = await app('home');
    expect(wrapper.text()).toContain('home page');
    const links = wrapper.findAll('nav a').map((a) => [a.attributes('aria-label'), a.attributes('href')]);
    expect(links).toEqual([['Today', '/'], ['History', '/history'], ['Teams', '/teams'], ['Settings', '/settings']]);
  });

  it.each(['login', 'onboarding', 'join'])('hides navigation on %s', async (route) => {
    store.user = user();
    expect((await app(route)).find('nav').exists()).toBe(false);
  });

  it('hides navigation while signed out or not onboarded', async () => {
    expect((await app('home')).find('nav').exists()).toBe(false);
    store.user = user({ onboarded: false });
    expect((await app('home')).find('nav').exists()).toBe(false);
  });

  it('follows the user’s saved language, also when it changes', async () => {
    store.user = user({ locale: 'sv' });
    const wrapper = await app('home');
    expect(i18n.global.locale.value).toBe('sv');
    store.user = user({ locale: 'en' });
    await wrapper.vm.$nextTick();
    expect(document.documentElement.lang).toBe('en');
  });
});
