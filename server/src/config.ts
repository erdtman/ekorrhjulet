import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

export const config = {
  port: Number(process.env.PORT ?? 3001),
  dataDir: process.env.DATA_DIR ?? join(here, '..', 'data'),
  /** Public origin of the app, used in emails and push links. */
  appOrigin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
  /** SMTP URL (smtp://user:pass@host:port). Unset -> emails are logged to stdout. */
  smtpUrl: process.env.SMTP_URL,
  emailFrom: process.env.EMAIL_FROM ?? 'Training Tracker <no-reply@localhost>',
  otpTtlMs: 10 * 60 * 1000,
  otpResendCooldownMs: 60 * 1000,
  otpMaxPerHour: 5,
  otpMaxAttempts: 5,
  sessionIdleMs: Number(process.env.SESSION_IDLE_MS ?? 7 * 24 * 3600 * 1000),
  sessionAbsoluteMs: Number(process.env.SESSION_ABSOLUTE_MS ?? 365 * 24 * 3600 * 1000),
  inviteTtlMs: 14 * 24 * 3600 * 1000,
};
