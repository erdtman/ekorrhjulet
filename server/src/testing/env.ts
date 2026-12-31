import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Runs before every server test file. config.ts reads the environment at import
 * time, so a developer's exported SMTP/VAPID settings would otherwise make the
 * suite send real mail or touch the real database.
 */
for (const key of [
  'PORT', 'APP_ORIGIN', 'EMAIL_FROM',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE', 'SMTP_URL',
  'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY',
  'SESSION_IDLE_MS', 'SESSION_ABSOLUTE_MS',
]) {
  delete process.env[key];
}
process.env.DATA_DIR = join(tmpdir(), 'training-tracker-tests-must-not-write-here');
