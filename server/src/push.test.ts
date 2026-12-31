import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import webpush from 'web-push';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Repo } from './repo.js';
import { memoryRepo } from './testing/harness.js';
import type { User } from './types.js';

let dir: string;

/** push.ts holds the keys in module state, so each case gets a fresh module. */
async function loadPush(env: Record<string, string> = {}) {
  vi.stubEnv('DATA_DIR', dir);
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.resetModules();
  return import('./push.js');
}

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'tt-push-')), 'data');
});
afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }));

describe('initPush', () => {
  it('generates keys once and reuses them after a restart', async () => {
    const first = await loadPush();
    first.initPush();
    const key = first.vapidPublicKey();
    expect(key).toMatch(/^[\w-]{80,}$/);
    expect(JSON.parse(readFileSync(join(dir, 'vapid.json'), 'utf8')).publicKey).toBe(key);

    const second = await loadPush();
    second.initPush();
    // A new key would silently invalidate every existing subscription.
    expect(second.vapidPublicKey()).toBe(key);
  });

  it('prefers keys from the environment and writes nothing', async () => {
    const keys = webpush.generateVAPIDKeys();
    const push = await loadPush({ VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey });
    push.initPush();
    expect(push.vapidPublicKey()).toBe(keys.publicKey);
    expect(existsSync(dir)).toBe(false);
  });
});

describe('sendPushToUser', () => {
  const payload = { title: 'T', body: 'B', url: '/' };
  let repo: Repo;
  let user: User;
  let send: MockInstance<typeof webpush.sendNotification>;

  beforeEach(() => {
    ({ repo } = memoryRepo());
    user = repo.createUser('a@example.com', 'UTC', 'en');
    repo.upsertPushSubscription(user.id, 'https://push/phone', '{"p256dh":"k1","auth":"a1"}', 'phone');
    repo.upsertPushSubscription(user.id, 'https://push/tablet', '{"p256dh":"k2","auth":"a2"}', 'tablet');
    send = vi.spyOn(webpush, 'sendNotification').mockResolvedValue({} as any);
  });

  const endpoints = () => repo.pushSubscriptions(user.id).map((s) => s.endpoint);
  const failFor = (endpoint: string, err: unknown) =>
    send.mockImplementation((async (sub: { endpoint: string }) => {
      if (sub.endpoint === endpoint) throw err;
      return {};
    }) as any);

  it('sends the JSON payload to each of the user’s devices', async () => {
    const other = repo.createUser('b@example.com', 'UTC', 'en');
    repo.upsertPushSubscription(other.id, 'https://push/other', '{}', null);
    const { sendPushToUser } = await loadPush();
    await sendPushToUser(repo, user.id, payload);
    expect(send.mock.calls).toEqual([
      [{ endpoint: 'https://push/phone', keys: { p256dh: 'k1', auth: 'a1' } }, JSON.stringify(payload)],
      [{ endpoint: 'https://push/tablet', keys: { p256dh: 'k2', auth: 'a2' } }, JSON.stringify(payload)],
    ]);
  });

  it.each([404, 410])('forgets a subscription the push service reports gone (%i)', async (statusCode) => {
    failFor('https://push/phone', { statusCode });
    const { sendPushToUser } = await loadPush();
    await sendPushToUser(repo, user.id, payload);
    expect(send).toHaveBeenCalledTimes(2);
    expect(endpoints()).toEqual(['https://push/tablet']);
  });

  it.each([{ statusCode: 500 }, { statusCode: 429 }, new Error('ECONNRESET')])(
    'keeps subscriptions on a temporary failure (%j) and does not throw',
    async (err) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      failFor('https://push/phone', err);
      const { sendPushToUser } = await loadPush();
      await sendPushToUser(repo, user.id, payload);
      expect(endpoints()).toHaveLength(2);
      expect(log).toHaveBeenCalledOnce();
    },
  );
});
