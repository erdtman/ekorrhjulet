import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from './config.js';
import { sendOtpEmail } from './mailer.js';
import type { Repo } from './repo.js';
import { isValidTimezone } from './time.js';
import type { User } from './types.js';

/** Passwordless OTP auth (§5) + cookie sessions with sliding idle expiry. */

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 254 ? email : null;
}

export type OtpRequestResult = 'sent' | 'cooldown' | 'rate_limited';

export async function requestOtp(repo: Repo, email: string, locale: string): Promise<OtpRequestResult> {
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  if (repo.countRecentOtps(email, hourAgo) >= config.otpMaxPerHour) return 'rate_limited';
  const latest = repo.latestOtp(email);
  if (latest && Date.now() - new Date(latest.created_at).getTime() < config.otpResendCooldownMs) return 'cooldown';

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  repo.createOtp(email, sha256(code), config.otpTtlMs);
  await sendOtpEmail(email, code, locale);
  return 'sent';
}

export type OtpVerifyResult =
  | { ok: true; user: User; created: boolean; token: string }
  | { ok: false; error: 'invalid_code' | 'expired' | 'too_many_attempts' };

export function verifyOtp(
  repo: Repo,
  email: string,
  code: string,
  opts: { device: string | null; timezone: string; locale: string },
): OtpVerifyResult {
  const otp = repo.latestOtp(email);
  if (!otp || otp.used) return { ok: false, error: 'invalid_code' };
  if (new Date(otp.expires_at).getTime() < Date.now()) return { ok: false, error: 'expired' };
  if (otp.attempts >= config.otpMaxAttempts) return { ok: false, error: 'too_many_attempts' };
  if (sha256(code) !== otp.code_hash) {
    repo.bumpOtpAttempts(otp.rowid);
    return { ok: false, error: 'invalid_code' };
  }
  repo.markOtpUsed(otp.rowid);

  let user = repo.findUserByEmail(email);
  let created = false;
  if (!user) {
    const tz = isValidTimezone(opts.timezone) ? opts.timezone : 'Europe/Stockholm';
    const locale = opts.locale.startsWith('sv') ? 'sv' : 'en';
    user = repo.createUser(email, tz, locale);
    created = true;
  }

  const token = randomBytes(32).toString('hex');
  repo.createSession(sha256(token), user.id, opts.device, config.sessionIdleMs, config.sessionAbsoluteMs);
  return { ok: true, user, created, token };
}

export const SESSION_COOKIE = 'tt_session';

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

export function sessionCookie(token: string, maxAgeMs: number): string {
  const secure = config.appOrigin.startsWith('https') ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
      sessionTokenHash?: string;
    }
  }
}

/** Attaches req.user when a valid session cookie is present; never rejects. */
export function sessionMiddleware(repo: Repo) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token) return next();
    const hash = sha256(token);
    const session = repo.findSession(hash);
    if (!session) return next();
    const nowIso = new Date().toISOString();
    if (session.idle_expires_at < nowIso || session.absolute_expires_at < nowIso) {
      repo.deleteSession(hash);
      return next();
    }
    // Slide the idle window, throttled to at most once per hour.
    if (Date.now() - new Date(session.last_active_at).getTime() > 3600_000) {
      repo.touchSession(hash, config.sessionIdleMs);
    }
    req.user = repo.findUserById(session.user_id);
    req.sessionTokenHash = hash;
    next();
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'unauthenticated' });
  next();
}
