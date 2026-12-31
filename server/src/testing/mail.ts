export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/**
 * Parses the emails the server prints in dev mode (no SMTP configured). Tests
 * read OTP codes and invite links from here, so the real mailer is exercised.
 */
export function parseDevMails(output: string): Mail[] {
  const re = /--- EMAIL \(dev mode, not sent\) ---\nTo: (.*)\nSubject: (.*)\n\n([\s\S]*?)\n-{34}/g;
  return [...output.matchAll(re)].map(([, to, subject, text]) => ({ to, subject, text }));
}
