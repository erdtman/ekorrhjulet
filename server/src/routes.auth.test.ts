import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { config } from './config.js';
import { advance, createTestApp, DAY, MINUTE, otpFrom, setNow, type TestApp } from './testing/harness.js';

let t: TestApp;

beforeEach(() => {
  setNow('2026-07-01T10:00:00Z');
  t = createTestApp();
});

const post = (path: string, body?: object) => request(t.app).post(`/api${path}`).send(body);

describe('authorization', () => {
  // Every route except sign-in and the public invite preview. A new route that
  // forgets requireAuth won't be listed here, so the next test guards the list.
  const PROTECTED = [
    ['post', '/auth/logout'],
    ['get', '/me'],
    ['put', '/me'],
    ['put', '/me/reminders'],
    ['put', '/me/exercises'],
    ['get', '/catalog'],
    ['get', '/today'],
    ['post', '/activities'],
    ['get', '/activities/day/:date'],
    ['get', '/stats'],
    ['get', '/push/public-key'],
    ['post', '/push/subscribe'],
    ['post', '/push/unsubscribe'],
    ['get', '/teams'],
    ['post', '/teams'],
    ['get', '/teams/:id'],
    ['get', '/teams/:id/members/:userId/stats'],
    ['post', '/teams/:id/invites'],
    ['post', '/teams/:id/leave'],
    ['delete', '/teams/:id/members/:userId'],
    ['post', '/invites/:token/accept'],
  ] as const;
  const PUBLIC = ['get /health', 'post /auth/request-otp', 'post /auth/verify-otp', 'get /invites/:token'];

  it.each(PROTECTED)('%s %s requires a session', async (method, path) => {
    const res = await request(t.app)[method](`/api${path.replace(/:\w+/g, 'x')}`).send({});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'unauthenticated' });
  });

  it('covers every route the API exposes', () => {
    const api = (t.app as any)._router.stack.find((l: any) => l.name === 'router').handle;
    const routes: string[] = api.stack
      .filter((l: any) => l.route)
      .flatMap((l: any) => Object.keys(l.route.methods).map((m) => `${m} ${l.route.path}`));
    expect(routes.sort()).toEqual([...PUBLIC, ...PROTECTED.map(([m, p]) => `${m} ${p}`)].sort());
  });
});

describe('POST /auth/request-otp', () => {
  it('mails a code in the requested locale to the normalized address', async () => {
    await post('/auth/request-otp', { email: ' Anna@Example.com ', locale: 'sv' }).expect(200, { ok: true });
    expect(t.mails()).toHaveLength(1);
    expect(t.mails()[0]).toMatchObject({ to: 'anna@example.com', subject: expect.stringContaining('inloggningskod') });
  });

  it('answers the same for known and unknown emails, revealing nothing', async () => {
    await t.login('anna@example.com');
    advance(2 * MINUTE);
    const known = await post('/auth/request-otp', { email: 'anna@example.com' });
    const unknown = await post('/auth/request-otp', { email: 'nobody@example.com' });
    expect([known.status, known.body]).toEqual([unknown.status, unknown.body]);
  });

  it.each([{}, { email: 'nope' }, { email: 42 }, { email: ['a@b.se'] }])('rejects %j', async (body) => {
    await post('/auth/request-otp', body).expect(400, { error: 'invalid_email' });
    expect(t.mails()).toEqual([]);
  });

  it('reports cooldown and rate limiting as 429', async () => {
    const body = { email: 'anna@example.com' };
    await post('/auth/request-otp', body).expect(200);
    await post('/auth/request-otp', body).expect(429, { error: 'cooldown' });
    for (let i = 0; i < 4; i++) {
      advance(2 * MINUTE);
      await post('/auth/request-otp', body).expect(200);
    }
    advance(2 * MINUTE);
    await post('/auth/request-otp', body).expect(429, { error: 'rate_limited' });
  });
});

describe('POST /auth/verify-otp', () => {
  const email = 'anna@example.com';
  async function code() {
    await post('/auth/request-otp', { email }).expect(200);
    return otpFrom(t.mails().at(-1));
  }

  it('signs in, sets the session cookie, and returns the new user', async () => {
    const res = await post('/auth/verify-otp', { email, code: ` ${await code()} `, timezone: 'UTC', locale: 'sv' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      created: true,
      user: {
        id: expect.any(String), email, display_name: null, timezone: 'UTC', locale: 'sv',
        onboarded: false, reminders: [], excluded_exercise_ids: [],
      },
    });
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/^tt_session=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=31536000$/);
    await request(t.app).get('/api/me').set('Cookie', cookie.split(';')[0]).expect(200);
  });

  it('defaults timezone and locale when the client omits them', async () => {
    const res = await post('/auth/verify-otp', { email, code: await code() }).expect(200);
    expect(res.body.user).toMatchObject({ timezone: 'Europe/Stockholm', locale: 'en' });
  });

  it.each(['', '12345', '1234567', 'abcdef', 123456, null])('rejects malformed code %j without spending an attempt', async (bad) => {
    await code();
    await post('/auth/verify-otp', { email, code: bad }).expect(400, { error: 'invalid_code' });
    expect(t.repo.latestOtp(email)?.attempts).toBe(0);
  });

  it('answers 401 and sets no cookie for a wrong, expired or locked code', async () => {
    const good = await code();
    const bad = good === '000000' ? '000001' : '000000';
    const res = await post('/auth/verify-otp', { email, code: bad }).expect(401, { error: 'invalid_code' });
    expect(res.headers['set-cookie']).toBeUndefined();
    for (let i = 0; i < 4; i++) await post('/auth/verify-otp', { email, code: bad }).expect(401);
    await post('/auth/verify-otp', { email, code: good }).expect(401, { error: 'too_many_attempts' });
    advance(config.otpTtlMs + 1);
    await post('/auth/verify-otp', { email, code: good }).expect(401, { error: 'expired' });
  });
});

describe('session lifecycle', () => {
  it('signs out only the device that asked', async () => {
    const phone = await t.login('anna@example.com', { device: 'phone' });
    advance(2 * MINUTE);
    const laptop = await t.login('anna@example.com', { device: 'laptop' });
    const cookie = (await phone.post('/api/auth/logout').expect(200)).headers['set-cookie'][0];
    expect(cookie).toMatch(/^tt_session=; .*Max-Age=0/);
    await phone.get('/api/me').expect(401);
    await laptop.get('/api/me').expect(200);
  });

  it('invalidates the token server-side, not just the cookie', async () => {
    await post('/auth/request-otp', { email: 'anna@example.com' });
    const res = await post('/auth/verify-otp', { email: 'anna@example.com', code: otpFrom(t.mails().at(-1)) });
    const stolen = res.headers['set-cookie'][0].split(';')[0];
    await request(t.app).post('/api/auth/logout').set('Cookie', stolen).expect(200);
    await request(t.app).get('/api/me').set('Cookie', stolen).expect(401);
  });

  it('requires a new code after a week without use', async () => {
    const anna = await t.login('anna@example.com');
    advance(6 * DAY);
    await anna.get('/api/me').expect(200);
    advance(6 * DAY);
    await anna.get('/api/me').expect(200);
    advance(7 * DAY + 1);
    await anna.get('/api/me').expect(401);
  });
});
