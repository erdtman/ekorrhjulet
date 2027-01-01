import { createApp } from 'vue';
import App from './App.vue';
import { i18n } from './i18n';
import { router } from './router';
import './style.css';
import { keepUpdated } from './updates';

createApp(App).use(router).use(i18n).mount('#app');

if (import.meta.env.PROD) keepUpdated(router); // the dev server has no service worker
