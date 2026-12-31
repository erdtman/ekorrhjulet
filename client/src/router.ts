import { createRouter, createWebHashHistory } from 'vue-router';
import { loadUser, store } from './store';

const routes = [
  { path: '/login', name: 'login', component: () => import('./views/LoginView.vue'), meta: { public: true } },
  { path: '/onboarding', name: 'onboarding', component: () => import('./views/OnboardingView.vue') },
  { path: '/', name: 'home', component: () => import('./views/HomeView.vue') },
  { path: '/history', name: 'history', component: () => import('./views/HistoryView.vue') },
  { path: '/teams', name: 'teams', component: () => import('./views/TeamsView.vue') },
  { path: '/teams/:id', name: 'team', component: () => import('./views/TeamDetailView.vue') },
  { path: '/join/:token', name: 'join', component: () => import('./views/JoinView.vue'), meta: { public: true } },
  { path: '/settings', name: 'settings', component: () => import('./views/SettingsView.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
});

router.beforeEach(async (to) => {
  if (!store.loaded) await loadUser();
  if (to.meta.public) return true;
  if (!store.user) return { name: 'login', query: { redirect: to.fullPath } };
  if (!store.user.onboarded && to.name !== 'onboarding') return { name: 'onboarding', query: { redirect: to.fullPath } };
  if (store.user.onboarded && to.name === 'onboarding') return { name: 'home' };
  return true;
});
