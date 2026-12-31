import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSessionCookie,
  normalizeEmail,
  parseCookies,
  requestOtp,
  requireAuth,
  sessionCookie,
  SESSION_COOKIE,
  sessionMiddleware,
  verifyOtp,
} from './auth.js';
import { config } from './config.js';
import type { DB } from './db.js';
import type { Repo } from './repo.js';
import { advance, captureMails, DAY, HOUR, memoryRepo, MINUTE, otpFrom, setNow, type Mail } from './testing/harness.js';

const EMAIL = 'anna@example.com';
const OPTS = { device: 'phone', timezone: 'Europe/Stockholm', locale: 'sv' };
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

let db: DB;
let repo: Repo;
let mails: () => Mail[];

beforeEach(() => {
  setNow('2026-07-01T10:00:00Z');
  ({ db, repo } = memoryRepo());
  mails = captureMails();
});

async function newCode(): Promise<string> {
  expect(await requestOtp(repo, EMAIL, 'en')).toBe('sent');
  return otpFrom(mails().at(-1));
}

const wrong = (code: string) => (code === '000000' ? '000001' : '000000');

describe('normalizeEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Anna@Example.COM ')).toBe('anna@example.com');
    expect(normalizeEmail('a+tag@sub.example.co')).toBe('a+tag@sub.example.co');
  });

  it.each([undefined, null, 42, {}, ['a@b.se'], '', 'anna', 'anna@', '@example.com', 'a@b', 'a b@example.com', 'a@b@c.se'])(
    'rejects %j',
    (raw) => expect(normalizeEmail(raw)).toBeNull(),
  );

  it('rejects header injection and over-long addresses', () => {
    expect(normalizeEmail('a@example.com\nBcc: b@example.com')).toBeNull();
    const local = 'a'.repeat(254 - '@example.com'.length);
    expect(normalizeEmail(`${local}@example.com`)).toHaveLength(254);
    expect(normalizeEmail(`a${local}@example.com`)).toBeNull();
  });
});

describe('requestOtp', () => {
  it('mails a 6-digit code and stores only its hash', async () => {
    const code = await newCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(repo.latestOtp(EMAIL)?.code_hash).toBe(sha256(code));
    expect(JSON.stringify(db.prepare('SELECT * FROM otp_codes').all())).not.toContain(`"${code}"`);
  });

  it('enforces a one-minute cooldown between codes', async () => {
    await newCode();
    advance(config.otpResendCooldownMs - 1);
    expect(await requestOtp(repo, EMAIL, 'en')).toBe('cooldown');
    expect(mails()).toHaveLength(1);
    advance(1);
    expect(await requestOtp(repo, EMAIL, 'en')).toBe('sent');
  });

  it('allows five codes per hour per email, in a sliding window', async () => {
    for (let i = 0; i < 5; i++) {
      await newCode();
      advance(2 * MINUTE);
    }
    expect(await requestOtp(repo, EMAIL, 'en')).toBe('rate_limited');
    expect(await requestOtp(repo, 'other@example.com', 'en')).toBe('sent');
    advance(HOUR - 10 * MINUTE - 1); // one ms before the first code is an hour old
    expect(await requestOtp(repo, EMAIL, 'en')).toBe('rate_limited');
    advance(1);
    expect(await requestOtp(repo, EMAIL, 'en')).toBe('sent');
  });
});

describe('verifyOtp', () => {
  it('creates the account on first login and reuses it afterwards', async () => {
    const first = verifyOtp(repo, EMAIL, await newCode(), OPTS);
    expect(first).toMatchObject({ ok: true, created: true, user: { email: EMAIL, timezone: 'Europe/Stockholm', locale: 'sv', display_name: null } });
    advance(2 * MINUTE);
    const second = verifyOtp(repo, EMAIL, await newCode(), { ...OPTS, timezone: 'UTC', locale: 'en' });
    expect(second).toMatchObject({ ok: true, created: false, user: { timezone: 'Europe/Stockholm', locale: 'sv' } });
  });

  it.each([
    ['Mars/Olympus', 'de-DE', 'Europe/Stockholm', 'en'],
    ['America/New_York', 'sv-SE', 'America/New_York', 'sv'],
  ])('sanitizes signup timezone %s and locale %s', async (timezone, locale, tz, loc) => {
    expect(verifyOtp(repo, EMAIL, await newCode(), { device: null, timezone, locale })).toMatchObject({
      user: { timezone: tz, locale: loc },
    });
  });

  it('returns a session token that is stored only as a hash', async () => {
    const res = verifyOtp(repo, EMAIL, await newCode(), OPTS);
    if (!res.ok) throw new Error('expected success');
    expect(res.token).toMatch(/^[0-9a-f]{64}$/);
    expect(repo.findSession(sha256(res.token))?.user_id).toBe(res.user.id);
    expect(repo.findSession(res.token)).toBeUndefined();
  });

  it('rejects a code that was never requested, or was requested for another email', async () => {
    const code = await newCode();
    expect(verifyOtp(repo, 'mallory@example.com', code, OPTS)).toEqual({ ok: false, error: 'invalid_code' });
    expect(repo.findUserByEmail('mallory@example.com')).toBeUndefined();
  });

  it('is single use', async () => {
    const code = await newCode();
    expect(verifyOtp(repo, EMAIL, code, OPTS).ok).toBe(true);
    expect(verifyOtp(repo, EMAIL, code, OPTS)).toEqual({ ok: false, error: 'invalid_code' });
  });

  it('expires after ten minutes', async () => {
    const code = await newCode();
    advance(config.otpTtlMs + 1);
    expect(verifyOtp(repo, EMAIL, code, OPTS)).toEqual({ ok: false, error: 'expired' });
  });

  it('still works at the last instant before expiry', async () => {
    const code = await newCode();
    advance(config.otpTtlMs);
    expect(verifyOtp(repo, EMAIL, code, OPTS).ok).toBe(true);
  });

  it('locks a code after five wrong guesses, even for the right code', async () => {
    const code = await newCode();
    for (let i = 0; i < 5; i++) {
      expect(verifyOtp(repo, EMAIL, wrong(code), OPTS)).toEqual({ ok: false, error: 'invalid_code' });
    }
    expect(verifyOtp(repo, EMAIL, code, OPTS)).toEqual({ ok: false, error: 'too_many_attempts' });
  });

  it('accepts the right code on the fifth try', async () => {
    const code = await newCode();
    for (let i = 0; i < 4; i++) verifyOtp(repo, EMAIL, wrong(code), OPTS);
    expect(verifyOtp(repo, EMAIL, code, OPTS).ok).toBe(true);
  });

  it('invalidates the previous code when a new one is sent', async () => {
    const old = await newCode();
    advance(2 * MINUTE);
    let fresh = await newCode();
    if (fresh === old) {
      advance(2 * MINUTE);
      fresh = await newCode();
    }
    expect(verifyOtp(repo, EMAIL, old, OPTS)).toEqual({ ok: false, error: 'invalid_code' });
    expect(verifyOtp(repo, EMAIL, fresh, OPTS).ok).toBe(true);
  });
});

describe('cookies', () => {
  it('parses pairs, trimming and decoding, and skips malformed parts', () => {
    expect(parseCookies('=x; a=1; b = two ;c=%C3%A5; novalue; d=e=f')).toEqual({ a: '1', b: 'two', c: 'å', d: 'e=f' });
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies('')).toEqual({});
  });

  it('sets an HttpOnly, SameSite session cookie', () => {
    expect(sessionCookie('tok', 1500)).toBe(`${SESSION_COOKIE}=tok; Path=/; HttpOnly; SameSite=Lax; Max-Age=1`);
    expect(clearSessionCookie()).toBe(`${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  });

  it('adds Secure when served over https', async () => {
    vi.stubEnv('APP_ORIGIN', 'https://train.example');
    vi.resetModules();
    const auth = await import('./auth.js');
    expect(auth.sessionCookie('tok', 1000)).toMatch(/; Secure$/);
  });
});

describe('sessionMiddleware', () => {
  async function signIn(): Promise<string> {
    const res = verifyOtp(repo, EMAIL, await newCode(), OPTS);
    if (!res.ok) throw new Error('expected success');
    return res.token;
  }

  function run(cookie?: string) {
    const req: any = { headers: { cookie } };
    const next = vi.fn();
    sessionMiddleware(repo)(req, {} as any, next);
    expect(next).toHaveBeenCalledExactlyOnceWith(); // never rejects
    return req;
  }

  it('attaches the user for a valid cookie', async () => {
    const token = await signIn();
    expect(run(`other=1; ${SESSION_COOKIE}=${token}`).user.email).toBe(EMAIL);
  });

  it('leaves the request anonymous without a cookie or with an unknown token', () => {
    expect(run().user).toBeUndefined();
    expect(run(`${SESSION_COOKIE}=${'0'.repeat(64)}`).user).toBeUndefined();
  });

  it('ends a session idle for more than a week, and deletes it', async () => {
    const token = await signIn();
    advance(config.sessionIdleMs + 1);
    expect(run(`${SESSION_COOKIE}=${token}`).user).toBeUndefined();
    expect(repo.findSession(sha256(token))).toBeUndefined();
  });

  it('stays signed in with weekly use, until the one-year cap', async () => {
    const token = await signIn();
    const cookie = `${SESSION_COOKIE}=${token}`;
    for (let day = 6; day < 365; day += 6) {
      advance(6 * DAY);
      expect(run(cookie).user, `day ${day}`).toBeDefined();
    }
    advance(6 * DAY); // day 366
    expect(run(cookie).user).toBeUndefined();
  });

  it('writes the sliding expiry at most once per hour', async () => {
    const token = await signIn();
    const touch = vi.spyOn(repo, 'touchSession');
    advance(HOUR);
    run(`${SESSION_COOKIE}=${token}`);
    expect(touch).not.toHaveBeenCalled();
    advance(1);
    run(`${SESSION_COOKIE}=${token}`);
    run(`${SESSION_COOKIE}=${token}`);
    expect(touch).toHaveBeenCalledTimes(1);
  });
});

describe('requireAuth', () => {
  it('rejects anonymous requests and passes signed-in ones through', () => {
    const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    requireAuth({} as any, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'unauthenticated' });
    expect(next).not.toHaveBeenCalled();
    requireAuth({ user: {} } as any, res, next);
    expect(next).toHaveBeenCalledOnce();
  });
});
