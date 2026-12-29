import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

export const config = {
  port: Number(process.env.PORT ?? 3001),
  dataDir: process.env.DATA_DIR ?? join(here, '..', 'data'),
  /** Public origin of the app, used in emails and push links. */
  appOrigin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
  /**
   * SMTP credentials as discrete values -- preferred, because nothing has to be
   * percent-encoded. SMTP_HOST enables SMTP; SMTP_SECURE defaults to true on
   * port 465 (implicit TLS) and false elsewhere (STARTTLS on 587).
   */
  smtpHost: process.env.SMTP_HOST,
  smtpPort: Number(process.env.SMTP_PORT ?? 465),
  smtpUser: process.env.SMTP_USER,
  smtpPass: process.env.SMTP_PASS,
  smtpSecure: process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === 'true'
    : Number(process.env.SMTP_PORT ?? 465) === 465,
  /**
   * SMTP URL (smtp://user:pass@host:port), used only when SMTP_HOST is unset.
   * Every component must be percent-encoded: the `@` in an address-style
   * username is `%40`, and `@ : / # ?` in a password need encoding too.
   * With neither this nor SMTP_HOST set, emails are logged to stdout.
   */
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
