import { beforeEach, describe, expect, it, vi } from 'vitest';
import { currentSubscription, disablePush, enablePush, pushPermission, pushSupported } from './push';
import { fakePush } from './testing/fake-push';
import { fail, mockApi } from './testing/mock-api';

describe('without browser support', () => {
  it('reports unsupported and does nothing', async () => {
    expect(pushSupported()).toBe(false);
    expect(pushPermission()).toBe('unsupported');
    expect(await currentSubscription()).toBeNull();
    expect(await enablePush()).toBe('unsupported');
    await disablePush();
  });
});

describe('with browser support', () => {
  let push: ReturnType<typeof fakePush>;
  beforeEach(() => {
    push = fakePush();
  });

  it('subscribes with the server’s VAPID key and registers the subscription', async () => {
    // "-_" and missing padding: exercises the base64url conversion
    const api = mockApi({ 'GET /push/public-key': { key: '-_8AAQ' }, 'POST /push/subscribe': { ok: true } });
    expect(await enablePush()).toBe('ok');
    expect(push.subscribe).toHaveBeenCalledExactlyOnceWith({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from([0xfb, 0xff, 0x00, 0x01]),
    });
    expect(api.sent('POST /push/subscribe')).toEqual([
      { subscription: { endpoint: 'https://push/1', keys: { p256dh: 'k', auth: 'a' } }, device: navigator.userAgent.slice(0, 200) },
    ]);
    expect(await currentSubscription()).not.toBeNull();
  });

  it('stops when the user declines permission', async () => {
    push.answer = 'denied';
    expect(await enablePush()).toBe('denied');
    expect(push.subscribe).not.toHaveBeenCalled();
    expect(pushPermission()).toBe('denied');
  });

  it('unsubscribes on the server and in the browser', async () => {
    push.subscribed = true;
    const api = mockApi({ 'POST /push/unsubscribe': { ok: true } });
    await disablePush();
    expect(api.sent('POST /push/unsubscribe')).toEqual([{ endpoint: 'https://push/1' }]);
    expect(push.subscribed).toBe(false);
  });

  it('keeps the browser subscription if the server call fails, so it can be retried', async () => {
    push.subscribed = true;
    mockApi({ 'POST /push/unsubscribe': fail(500) });
    await expect(disablePush()).rejects.toThrow();
    expect(push.subscribed).toBe(true);
  });

  it('has nothing to disable without a service worker registration', async () => {
    vi.spyOn(navigator.serviceWorker, 'getRegistration').mockResolvedValue(undefined);
    expect(await currentSubscription()).toBeNull();
    await disablePush();
  });
});
