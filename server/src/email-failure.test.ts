import express from 'express';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, sessionMiddleware } from './auth.js';
import { openDb } from './db.js';
import { sendInviteEmail, sendOtpEmail } from './mailer.js';
import { Repo } from './repo.js';
import { createRouter } from './routes.js';

vi.mock('./mailer.js', () => ({ sendOtpEmail: vi.fn(), sendInviteEmail: vi.fn() }));

/**
 * A failed delivery must fail that one request. If the rejection escapes the
 * handler instead, Node exits and takes the app down for everyone.
 */
describe('when an email cannot be sent', () => {
  let repo: Repo;
  let server: Server;
  const handled: unknown[] = [];

  beforeEach(async () => {
    handled.length = 0;
    repo = new Repo(openDb(':memory:'));
    const app = express();
    app.use(express.json());
    app.use(sessionMiddleware(repo));
    app.use('/api', createRouter(repo));
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      handled.push(err);
      res.status(500).json({ error: 'internal' });
    });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
  });
  afterEach(() => {
    server.close();
  });

  const post = (path: string, body: object, cookie = '') =>
    fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2000), // a dropped rejection leaves the request hanging
    });

  it('a login code request reaches the error handler', async () => {
    const failure = new Error('550 no such user');
    vi.mocked(sendOtpEmail).mockRejectedValueOnce(failure);
    expect((await post('/auth/request-otp', { email: 'anna@example.com' })).status).toBe(500);
    expect(handled).toEqual([failure]);
  });

  it('a team invite reaches the error handler', async () => {
    const anna = repo.createUser('anna@example.com', 'UTC', 'en');
    const team = repo.createTeam('Squirrels', anna.id);
    repo.createSession(createHash('sha256').update('token').digest('hex'), anna.id, null, 60_000, 60_000);
    const failure = new Error('connect ECONNREFUSED');
    vi.mocked(sendInviteEmail).mockRejectedValueOnce(failure);
    const res = await post(`/teams/${team.id}/invites`, { email: 'bo@example.com' }, `${SESSION_COOKIE}=token`);
    expect(res.status).toBe(500);
    expect(handled).toEqual([failure]);
  });
});
