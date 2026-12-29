import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import webpush from 'web-push';
import { config } from './config.js';
import type { Repo } from './repo.js';

/**
 * Web Push (VAPID). Keys are read from VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY or
 * generated once and persisted in the data dir so subscriptions survive restarts.
 */

let publicKey = process.env.VAPID_PUBLIC_KEY ?? '';
let privateKey = process.env.VAPID_PRIVATE_KEY ?? '';

export function initPush(): void {
  if (!publicKey || !privateKey) {
    const keyFile = join(config.dataDir, 'vapid.json');
    if (existsSync(keyFile)) {
      const saved = JSON.parse(readFileSync(keyFile, 'utf8'));
      publicKey = saved.publicKey;
      privateKey = saved.privateKey;
    } else {
      const keys = webpush.generateVAPIDKeys();
      publicKey = keys.publicKey;
      privateKey = keys.privateKey;
      mkdirSync(config.dataDir, { recursive: true });
      writeFileSync(keyFile, JSON.stringify(keys, null, 2));
    }
  }
  webpush.setVapidDetails(`mailto:admin@localhost`, publicKey, privateKey);
}

export function vapidPublicKey(): string {
  return publicKey;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

/** Sends to all of a user's subscriptions; prunes ones the push service rejects. */
export async function sendPushToUser(repo: Repo, userId: string, payload: PushPayload): Promise<void> {
  const subs = repo.pushSubscriptions(userId);
  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: JSON.parse(sub.keys_json) },
          JSON.stringify(payload),
        );
      } catch (err: any) {
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          repo.deletePushSubscriptionByEndpoint(sub.endpoint);
        } else {
          console.error('push send failed', err?.statusCode ?? err);
        }
      }
    }),
  );
}
