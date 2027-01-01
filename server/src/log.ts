import type { NextFunction, Request, Response } from 'express';
import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { format } from 'node:util';

/**
 * The app's log: one file per UTC day, read over HTTPS by php/logs.php. Every
 * line starts with the time and a level, also within a stack trace, so a line
 * can be picked out by time without looking at the ones around it.
 *
 * Nothing is written until startLog() is called, which only index.ts does.
 */

const KEEP_DAYS = 14;
/** Per day, so that a flood of requests can't use up the disk the database is on. */
export const MAX_BYTES = 10 * 1024 * 1024;

let dir: string | null = null;
let currentFile = '';

/** Logs everything the app prints, and whatever makes it exit, until the returned function is called. */
export function startLog(logDir: string, release: string | null): () => void {
  dir = logDir;
  currentFile = '';
  write('INFO', `started release ${release ?? 'unknown'}, pid ${process.pid}, Node ${process.version}`);

  const { log, info, warn, error } = console;
  const tee = (original: typeof log, level: Level) => (...args: unknown[]) => {
    original(...args);
    write(level, mask(format(...args)));
  };
  console.log = tee(log, 'INFO');
  console.info = tee(info, 'INFO');
  console.warn = tee(warn, 'WARN');
  console.error = tee(error, 'ERROR');

  // Only watches: Node still prints the error and exits, as it does without this.
  const onCrash = (err: unknown) => write('FATAL', mask(format(err)));
  process.on('uncaughtExceptionMonitor', onCrash);

  return () => {
    dir = null;
    Object.assign(console, { log, info, warn, error });
    process.off('uncaughtExceptionMonitor', onCrash);
  };
}

type Level = 'INFO' | 'WARN' | 'ERROR' | 'FATAL';

function write(level: Level, text: string): void {
  if (!dir) return;
  const time = new Date().toISOString();
  const file = join(dir, `app-${time.slice(0, 10)}.log`);
  const prefix = `${time} ${level.padEnd(5)} `;
  const lines = text
    .replace(/(?![\t\n])\p{Cc}/gu, '') // control characters could rewrite the reader's terminal
    .trim()
    .split('\n')
    .map((line) => `${prefix}${line}\n`)
    .join('');
  try {
    if (file !== currentFile) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      deleteOldFiles(dir);
      currentFile = file;
    }
    const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
    if (size >= MAX_BYTES) return;
    const full = size + Buffer.byteLength(lines) >= MAX_BYTES;
    appendFileSync(file, full ? `${lines}${prefix}the log is full, nothing more is logged today\n` : lines, { mode: 0o600 });
  } catch {
    // A full disk, say. The app is worth more than its log.
  }
}

function deleteOldFiles(logDir: string): void {
  const oldest = new Date(Date.now() - KEEP_DAYS * 24 * 3600 * 1000).toISOString().slice(0, 10);
  for (const name of readdirSync(logDir)) {
    const date = name.match(/^app-(\d{4}-\d\d-\d\d)\.log$/)?.[1];
    if (date && date < oldest) rmSync(join(logDir, name));
  }
}

/** Long words that are no secrets: ids, error codes such as UNABLE_TO_GET_ISSUER_CERT_LOCALLY, and lines of dashes. */
const HARMLESS = /^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[A-Z_]+|-+)$/;

/** Takes out email addresses, login codes and anything that looks like a token or key. */
export function mask(text: string): string {
  return text
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '<email>')
    .replace(/[\w-]{32,}/g, (word) => (HARMLESS.test(word) ? word : '<token>'))
    .replace(/\b\d{6}\b/g, '<code>');
}

/**
 * Logs each request when it ends, with how long it took. Names the route
 * instead of the URL, because the URL of a team invite is a secret.
 */
export function requestLog(req: Request, res: Response, next: NextFunction): void {
  const started = performance.now();
  res.on('close', () => {
    const route = req.route ? `/api${req.route.path}` : '(no route)';
    const status = res.writableFinished ? res.statusCode : 'aborted';
    const ms = Math.round(performance.now() - started);
    write('INFO', `${req.method} ${route} ${status} ${ms} ms${req.user ? ` user=${req.user.id}` : ''}`);
  });
  next();
}
