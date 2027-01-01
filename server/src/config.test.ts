import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { readRelease } from './config.js';

/** config.ts reads the environment once at import, so each case re-imports it. */
async function loadConfig(env: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return (await import('./config.js')).config;
}

beforeEach(() => vi.resetModules());

describe('config', () => {
  it('has development defaults with SMTP disabled', async () => {
    const config = await loadConfig();
    expect(config).toMatchObject({ port: 3001, appOrigin: 'http://localhost:5173', smtpPort: 465, smtpSecure: true });
    expect(config.smtpHost).toBeUndefined();
    expect(config.smtpUrl).toBeUndefined();
  });

  it.each([
    [{}, true],
    [{ SMTP_PORT: '465' }, true],
    [{ SMTP_PORT: '587' }, false],
    [{ SMTP_PORT: '587', SMTP_SECURE: 'true' }, true],
    [{ SMTP_PORT: '465', SMTP_SECURE: 'false' }, false],
  ] as [Record<string, string>, boolean][])('TLS mode for %j is %s', async (env, secure) => {
    expect((await loadConfig(env)).smtpSecure).toBe(secure);
  });

  it('reads overrides from the environment', async () => {
    const config = await loadConfig({
      PORT: '8080',
      DATA_DIR: '/srv/data',
      APP_ORIGIN: 'https://train.example',
      EMAIL_FROM: 'T <t@example.com>',
      SESSION_IDLE_MS: '1000',
      SESSION_ABSOLUTE_MS: '2000',
    });
    expect(config).toMatchObject({
      port: 8080,
      dataDir: '/srv/data',
      appOrigin: 'https://train.example',
      emailFrom: 'T <t@example.com>',
      sessionIdleMs: 1000,
      sessionAbsoluteMs: 2000,
    });
  });

  it('matches the lifetimes promised in emails and the PRD', async () => {
    const config = await loadConfig();
    expect(config.otpTtlMs).toBe(10 * 60_000); // "valid for 10 minutes"
    expect(config.inviteTtlMs).toBe(14 * 86_400_000); // "valid for 14 days"
    expect(config.sessionIdleMs).toBe(7 * 86_400_000);
    expect(config.sessionAbsoluteMs).toBe(365 * 86_400_000);
  });
});

describe('readRelease', () => {
  it('reads the release the deploy wrote, and is null without one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tt-release-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    expect(readRelease(dir)).toBeNull();
    mkdirSync(join(dir, 'tmp'));
    writeFileSync(join(dir, 'tmp', 'restart.txt'), 'abc123-1-1\n');
    expect(readRelease(dir)).toBe('abc123-1-1');
  });
});
