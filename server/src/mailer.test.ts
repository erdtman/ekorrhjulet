import nodemailer from 'nodemailer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { captureMails } from './testing/harness.js';

const sendMail = vi.fn();

async function loadMailer(env: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.resetModules();
  return import('./mailer.js');
}

beforeEach(() => {
  sendMail.mockReset().mockResolvedValue({});
  vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail } as any);
});

describe('transport selection', () => {
  it('prints to stdout and opens no transport without SMTP settings', async () => {
    const mails = captureMails();
    const mailer = await loadMailer();
    await mailer.sendOtpEmail('a@example.com', '123456', 'en');
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
    expect(mails()).toHaveLength(1);
  });

  it('uses discrete settings verbatim, so special characters need no encoding', async () => {
    await loadMailer({ SMTP_HOST: 'mail.example.com', SMTP_USER: 'me@example.com', SMTP_PASS: 'p@ss:/#?%' });
    expect(nodemailer.createTransport).toHaveBeenCalledExactlyOnceWith({
      host: 'mail.example.com',
      port: 465,
      secure: true,
      auth: { user: 'me@example.com', pass: 'p@ss:/#?%' },
    });
  });

  it('omits auth when no user is configured', async () => {
    await loadMailer({ SMTP_HOST: 'relay.local', SMTP_PORT: '25' });
    expect(nodemailer.createTransport).toHaveBeenCalledExactlyOnceWith({
      host: 'relay.local',
      port: 25,
      secure: false,
      auth: undefined,
    });
  });

  it('falls back to SMTP_URL, but prefers SMTP_HOST when both are set', async () => {
    await loadMailer({ SMTP_URL: 'smtp://u:p@url.example:587' });
    expect(nodemailer.createTransport).toHaveBeenLastCalledWith('smtp://u:p@url.example:587');
    await loadMailer({ SMTP_URL: 'smtp://u:p@url.example:587', SMTP_HOST: 'host.example' });
    expect(nodemailer.createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ host: 'host.example' }));
  });

  it('sends with the configured From header', async () => {
    const mailer = await loadMailer({ SMTP_HOST: 'mail.example.com', EMAIL_FROM: 'Tracker <t@example.com>' });
    await mailer.sendOtpEmail('a@example.com', '123456', 'en');
    expect(sendMail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ from: 'Tracker <t@example.com>', to: 'a@example.com' }),
    );
  });

  it('propagates delivery failures to the caller', async () => {
    const mailer = await loadMailer({ SMTP_HOST: 'mail.example.com' });
    sendMail.mockRejectedValue(new Error('550 mailbox unavailable'));
    await expect(mailer.sendOtpEmail('a@example.com', '123456', 'en')).rejects.toThrow('550');
  });
});

describe('message content', () => {
  it.each([
    ['en', '012345 is your login code', 'valid for 10 minutes'],
    ['sv', '012345 är din inloggningskod', 'gäller i 10 minuter'],
    ['sv-SE', '012345 är din inloggningskod', 'gäller i 10 minuter'],
    ['de', '012345 is your login code', 'valid for 10 minutes'], // English fallback
  ])('OTP mail in %s', async (locale, subject, body) => {
    const mails = captureMails();
    const mailer = await loadMailer();
    await mailer.sendOtpEmail('a@example.com', '012345', locale);
    expect(mails()).toEqual([{ to: 'a@example.com', subject, text: expect.stringContaining(body) }]);
    expect(mails()[0].text).toContain('012345');
  });

  it.each([
    ['en', 'Kim invited you to the team Squirrels'],
    ['sv', 'Kim har bjudit in dig till laget Squirrels'],
  ])("invite mail in the inviter's locale (%s) links to the join page", async (locale, subject) => {
    const mails = captureMails();
    const mailer = await loadMailer({ APP_ORIGIN: 'https://train.example' });
    await mailer.sendInviteEmail('b@example.com', 'Squirrels', 'Kim', 'tok_123-x', locale);
    expect(mails()[0]).toMatchObject({ to: 'b@example.com', subject });
    expect(mails()[0].text).toContain('https://train.example/#/join/tok_123-x');
    expect(mails()[0].text).toContain('14');
  });
});
