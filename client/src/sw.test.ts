import { precacheAndRoute } from 'workbox-precaching';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('workbox-precaching', () => ({ precacheAndRoute: vi.fn() }));

const handlers: Record<string, (event: any) => void> = {};
const showNotification = vi.fn(async () => {});
const openWindow = vi.fn(async () => null);
const matchAll = vi.fn(async (): Promise<unknown[]> => []);
const skipWaiting = vi.fn();

/** Dispatches an event and resolves with everything passed to waitUntil. */
async function dispatch(type: string, event: object) {
  const pending: unknown[] = [];
  handlers[type]({ waitUntil: (p: unknown) => pending.push(p), ...event });
  await Promise.all(pending);
  return pending.length;
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.stubGlobal('self', {
    __WB_MANIFEST: [{ url: 'index.html', revision: '1' }],
    addEventListener: (type: string, fn: (event: any) => void) => (handlers[type] = fn),
    registration: { showNotification },
    clients: { matchAll, openWindow },
    skipWaiting,
  });
  // @ts-ignore sw.ts has no exports; it is imported for its side effects
  await import('./sw');
});

it('precaches the injected app shell', () => {
  expect(precacheAndRoute).toHaveBeenCalledExactlyOnceWith([{ url: 'index.html', revision: '1' }]);
});

describe('push', () => {
  const push = (data: object | null) => dispatch('push', { data });

  it('shows the reminder sent by the server', async () => {
    await push({ json: () => ({ title: '2 exercises left today', body: 'Plank · Squats', url: '/' }) });
    expect(showNotification).toHaveBeenCalledExactlyOnceWith('2 exercises left today', {
      body: 'Plank · Squats',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: '/' },
      tag: 'training-reminder', // a later reminder replaces an unread one
    });
  });

  it('falls back to plain text and default title', async () => {
    await push({ json: () => { throw new SyntaxError(); }, text: () => 'hello' });
    expect(showNotification).toHaveBeenCalledWith('Training Tracker', expect.objectContaining({ body: 'hello', data: { url: '/' } }));
  });

  it('ignores a push without data', async () => {
    expect(await push(null)).toBe(0);
    expect(showNotification).not.toHaveBeenCalled();
  });
});

describe('notificationclick', () => {
  const click = async (data?: object) => {
    const close = vi.fn();
    await dispatch('notificationclick', { notification: { close, data } });
    expect(close).toHaveBeenCalledOnce();
  };

  it('focuses the app when it is already open', async () => {
    const focus = vi.fn(async () => {});
    matchAll.mockResolvedValueOnce([{ focus }]);
    await click({ url: '/' });
    expect(focus).toHaveBeenCalledOnce();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('opens the notification’s url, or the start page, otherwise', async () => {
    await click({ url: '/#/teams' });
    await click();
    expect(openWindow.mock.calls).toEqual([['/#/teams'], ['/']]);
  });
});

it('activates a waiting update only when asked', async () => {
  await dispatch('message', { data: 'something else' });
  expect(skipWaiting).not.toHaveBeenCalled();
  await dispatch('message', { data: 'SKIP_WAITING' });
  expect(skipWaiting).toHaveBeenCalledOnce();
});
