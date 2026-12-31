import type { Express } from 'express';
import request from 'supertest';
import { expect, vi } from 'vitest';
import { createApp, type AppOptions } from '../app.js';
import { openDb, type DB } from '../db.js';
import { Repo } from '../repo.js';
import type { User } from '../types.js';
import { logDay } from './log-day.js';
import { parseDevMails, type Mail } from './mail.js';

export { logDay, parseDevMails, type Mail };

export function captureMails(): () => Mail[] {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  return () => parseDevMails(spy.mock.calls.map((args) => args.join(' ')).join('\n'));
}

export function otpFrom(mail: Mail | undefined): string {
  const code = mail?.text.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error(`no OTP code in mail: ${JSON.stringify(mail)}`);
  return code;
}

/** Freezes Date (only), leaving real timers so sockets and promises keep working. */
export function setNow(iso: string): void {
  // A repeated useFakeTimers() call ignores `now`, hence the explicit set.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

export function advance(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function memoryRepo(): { db: DB; repo: Repo } {
  const db = openDb(':memory:');
  return { db, repo: new Repo(db) };
}

type LoginOptions = { timezone?: string; locale?: string; device?: string; displayName?: string };
export type Client = ReturnType<typeof request.agent> & { user: User };

export interface TestApp {
  app: Express;
  db: DB;
  repo: Repo;
  mails: () => Mail[];
  /** Signs in through the real OTP flow; the returned agent keeps the cookie. */
  login(email: string, opts?: LoginOptions): Promise<Client>;
}

export function createTestApp(opts: AppOptions = {}): TestApp {
  const { db, repo } = memoryRepo();
  const app = createApp(repo, opts);
  const mails = captureMails();

  return {
    app,
    db,
    repo,
    mails,
    async login(email, { displayName, ...body } = {}) {
      const agent = request.agent(app);
      await agent.post('/api/auth/request-otp').send({ email, locale: body.locale ?? 'en' }).expect(200);
      const code = otpFrom(mails().filter((m) => m.to === email).at(-1));
      const res = await agent
        .post('/api/auth/verify-otp')
        .send({ email, code, timezone: 'Europe/Stockholm', locale: 'en', ...body });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      if (displayName) repo.updateUser(res.body.user.id, { display_name: displayName });
      return Object.assign(agent, { user: repo.findUserById(res.body.user.id)! });
    },
  };
}
