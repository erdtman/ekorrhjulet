import { onTestFinished, vi } from 'vitest';

/** Installs a working in-memory Push API, which jsdom lacks. */
export function fakePush() {
  const state = {
    answer: 'granted' as NotificationPermission,
    subscribed: false,
    subscribe: vi.fn(async (_options: PushSubscriptionOptionsInit) => {
      state.subscribed = true;
      return subscription;
    }),
  };
  const subscription = {
    endpoint: 'https://push/1',
    toJSON: () => ({ endpoint: 'https://push/1', keys: { p256dh: 'k', auth: 'a' } }),
    unsubscribe: async () => {
      state.subscribed = false;
      return true;
    },
  };
  const registration = {
    pushManager: { subscribe: state.subscribe, getSubscription: async () => (state.subscribed ? subscription : null) },
  };
  const notification = {
    permission: 'default' as NotificationPermission,
    requestPermission: async () => (notification.permission = state.answer),
  };

  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(registration), getRegistration: async () => registration },
  });
  onTestFinished(() => void delete (navigator as any).serviceWorker);
  return state;
}
