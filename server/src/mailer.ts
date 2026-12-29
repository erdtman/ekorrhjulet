import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config.js';

/**
 * Email delivery. With SMTP_URL set, mails go through SMTP; otherwise they are
 * printed to stdout (dev mode). OTP mails use the recipient's locale; invite
 * mails use the inviter's locale (§7-O).
 */

let transporter: Transporter | null = null;
if (config.smtpUrl) transporter = nodemailer.createTransport(config.smtpUrl);

async function send(to: string, subject: string, text: string): Promise<void> {
  if (!transporter) {
    console.log(`\n--- EMAIL (dev mode, not sent) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n----------------------------------\n`);
    return;
  }
  await transporter.sendMail({ from: config.emailFrom, to, subject, text });
}

export async function sendOtpEmail(to: string, code: string, locale: string): Promise<void> {
  const sv = locale.startsWith('sv');
  const subject = sv ? `${code} är din inloggningskod` : `${code} is your login code`;
  const text = sv
    ? `Din engångskod för Training Tracker är: ${code}\n\nKoden gäller i 10 minuter och kan bara användas en gång.\n\nOm du inte försökte logga in kan du ignorera det här mejlet.`
    : `Your one-time code for Training Tracker is: ${code}\n\nThe code is valid for 10 minutes and can only be used once.\n\nIf you didn't try to sign in, you can ignore this email.`;
  await send(to, subject, text);
}

export async function sendInviteEmail(to: string, teamName: string, inviterName: string, token: string, inviterLocale: string): Promise<void> {
  const sv = inviterLocale.startsWith('sv');
  const link = `${config.appOrigin}/#/join/${token}`;
  const subject = sv
    ? `${inviterName} har bjudit in dig till laget ${teamName}`
    : `${inviterName} invited you to the team ${teamName}`;
  const text = sv
    ? `${inviterName} har bjudit in dig till laget "${teamName}" i Training Tracker.\n\nGå med här: ${link}\n\nLänken gäller i 14 dagar.`
    : `${inviterName} invited you to the team "${teamName}" in Training Tracker.\n\nJoin here: ${link}\n\nThe link is valid for 14 days.`;
  await send(to, subject, text);
}
