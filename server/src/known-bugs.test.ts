import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { advance, createTestApp, MINUTE, setNow, type Client, type TestApp } from './testing/harness.js';
import { startServer } from './testing/process.js';
import { CATEGORIES } from './types.js';

/**
 * Confirmed bugs, written as the behavior we want. `it.fails` passes while the
 * bug exists and turns red once it's fixed: then change it to `it` and move it
 * next to the related tests.
 */

let t: TestApp;
let anna: Client;

beforeEach(async () => {
  setNow('2026-07-01T10:00:00Z');
  t = createTestApp();
  anna = await t.login('anna@example.com');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('known bugs', () => {
  // Express 4 does not catch rejected async handlers, so a failed sendMail in
  // request-otp (or in team invites) is an unhandled rejection: Node exits.
  it.fails('survives an SMTP failure while sending a login code', async () => {
    vi.useRealTimers();
    const dataDir = mkdtempSync(join(tmpdir(), 'tt-smtp-'));
    const server = await startServer({
      DATA_DIR: dataDir, SMTP_HOST: '127.0.0.1', SMTP_PORT: '9', SMTP_SECURE: 'false', // nothing listens on port 9
    });
    try {
      const status = await fetch(`${server.url}/api/auth/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"email":"anna@example.com"}',
      }).then((r) => r.status, () => 'connection lost');
      expect(status).toBe(500);
    } finally {
      await server.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 30_000);

  // parseCookies() lets decodeURIComponent throw, so any foreign cookie with a
  // stray % locks that browser out of the whole API.
  it.fails('ignores a malformed cookie set by someone else', async () => {
    const res = await request(t.app).get('/api/invites/nope').set('Cookie', 'other=100%');
    expect(res.status).toBe(404);
  });

  // The error handler answers 500 to everything, discarding body-parser's status.
  it.fails('answers 400 to invalid JSON', async () => {
    const res = await request(t.app)
      .post('/api/auth/request-otp')
      .set('Content-Type', 'application/json')
      .send('{bad');
    expect(res.status).toBe(400);
  });

  it.fails('answers 413 to an oversized body', async () => {
    const res = await request(t.app).post('/api/auth/request-otp').send({ email: 'x'.repeat(70_000) });
    expect(res.status).toBe(413);
  });

  it.fails('answers 400 to a null reminder', async () => {
    const res = await anna.put('/api/me/reminders').send({ reminders: [null] });
    expect(res.status).toBe(400);
  });

  // typeof null === 'object'; every later push to this device then fails.
  it.fails('rejects a push subscription with null keys', async () => {
    const res = await anna.post('/api/push/subscribe').send({ subscription: { endpoint: 'https://push/1', keys: null } });
    expect(res.status).toBe(400);
  });

  // joined_at is cut to a UTC date but compared with local dates, so west of
  // UTC an evening join hides that day's work from the team views.
  it.fails('counts the join day in the member’s own timezone', async () => {
    setNow('2026-07-02T03:00:00Z'); // still 07-01, 20:00, in Los Angeles
    const lee = await t.login('lee@example.com', { timezone: 'America/Los_Angeles' });
    const { id } = (await lee.post('/api/teams').send({ name: 'West' })).body.team;
    for (const category of CATEGORIES) await lee.post('/api/activities').send({ category });
    const { body } = await lee.get(`/api/teams/${id}`);
    expect(body.leaderboard[0]).toMatchObject({ current_streak: 1, today_count: 4 });
  });

  // Nobody can remove members once the only owner has left.
  it.fails('always leaves a team with an owner', async () => {
    const { id } = (await anna.post('/api/teams').send({ name: 'Squirrels' })).body.team;
    const bo = await t.login('bo@example.com');
    advance(MINUTE);
    t.repo.addOrRejoinMember(id, bo.user.id);
    await anna.post(`/api/teams/${id}/leave`);
    expect(t.repo.activeMembers(id).map((m) => m.role)).toContain('owner');
  });
});
