import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { mask, MAX_BYTES, startLog } from './log.js';
import { createTestApp, setNow } from './testing/harness.js';

let root: string;
let dir: string;
let stop: () => void = () => {};

beforeEach(() => {
  setNow('2027-01-01T12:00:00.123Z');
  root = mkdtempSync(join(tmpdir(), 'tt-log-'));
  dir = join(root, 'logs');
  for (const method of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
  stop();
  rmSync(root, { recursive: true, force: true });
});

const start = (release: string | null = 'abc123-1-1') => (stop = startLog(dir, release));
const read = (day = '2027-01-01') => readFileSync(join(dir, `app-${day}.log`), 'utf8');
/** What was logged after the line about the start, without the times. */
const logged = () => read().split('\n').slice(1, -1).map((line) => line.slice(25));

describe('log file', () => {
  it('starts with the release, which the deploy looks for', () => {
    start();
    expect(read()).toBe(`2027-01-01T12:00:00.123Z INFO  started release abc123-1-1, pid ${process.pid}, Node ${process.version}\n`);
  });

  it('gets everything the app prints, which is still printed too', () => {
    const printed = vi.mocked(console.error);
    start();
    console.log('one %s', 'two');
    console.info('info');
    console.warn('careful');
    console.error('push send failed', 500);
    expect(logged()).toEqual(['INFO  one two', 'INFO  info', 'WARN  careful', 'ERROR push send failed 500']);
    expect(printed).toHaveBeenCalledExactlyOnceWith('push send failed', 500);
  });

  it('puts the time on every line of a stack trace', () => {
    start();
    console.error(new Error('boom'));
    expect(logged()[0]).toBe('ERROR Error: boom');
    expect(logged()[1]).toMatch(/^ERROR {5}at /);
    for (const line of read().trim().split('\n')) expect(line).toMatch(/^2027-01-01T12:00:00\.123Z /);
  });

  it('leaves out control characters, which could rewrite the terminal of whoever reads it', () => {
    start();
    console.log('a\x1b[2Jb\rc\u009bd');
    expect(logged()).toEqual(['INFO  a[2Jbcd']);
  });

  it('notes what makes the process exit, without stopping it from exiting', () => {
    const others = process.listeners('uncaughtExceptionMonitor'); // the test runner's
    start();
    const added = process.listeners('uncaughtExceptionMonitor').filter((listener) => !others.includes(listener));
    expect(added).toHaveLength(1);
    added[0](new Error("Cannot find package 'express'"), 'unhandledRejection');
    expect(logged()[0]).toBe("FATAL Error: Cannot find package 'express'");
    stop();
    expect(process.listeners('uncaughtExceptionMonitor')).toEqual(others);
  });

  it('can only be read by its owner', () => {
    start();
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, 'app-2027-01-01.log')).mode & 0o777).toBe(0o600);
  });

  it('starts a new file each UTC day, and keeps 14 days', () => {
    mkdirSync(dir);
    for (const name of ['app-2026-12-17.log', 'app-2026-12-18.log', 'app-2026-12-19.log', 'notes.txt']) writeFileSync(join(dir, name), '');
    start();
    expect(readdirSync(dir)).toEqual(['app-2026-12-18.log', 'app-2026-12-19.log', 'app-2027-01-01.log', 'notes.txt']);
    setNow('2027-01-02T00:00:00Z');
    console.log('next day');
    expect(readdirSync(dir)).toEqual(['app-2026-12-19.log', 'app-2027-01-01.log', 'app-2027-01-02.log', 'notes.txt']);
    expect(read('2027-01-02')).toBe('2027-01-02T00:00:00.000Z INFO  next day\n');
  });

  it('stops for the day when the file is full, and says so once', () => {
    start();
    writeFileSync(join(dir, 'app-2027-01-01.log'), `${'x'.repeat(MAX_BYTES - 60)}\n`);
    for (let i = 0; i < 5; i++) console.log('hello', i);
    expect(read().split('\n').slice(1, -1).map((line) => line.slice(25))).toEqual([
      'INFO  hello 0',
      'INFO  hello 1',
      'INFO  the log is full, nothing more is logged today',
    ]);
  });

  it('never gets in the way of the app when it cannot write', () => {
    writeFileSync(dir, 'a file where the folder should be');
    start();
    expect(() => console.log('still fine')).not.toThrow();
  });

  it('writes nothing unless started', async () => {
    await request(createTestApp().app).get('/api/health').expect(200);
    expect(existsSync(dir)).toBe(false);
  });
});

describe('mask', () => {
  it.each([
    ['550 <anna.b+x@example.com> unknown', '550 <<email>> unknown'],
    ['pär@exämple.se', '<email>'],
    ['code: 012345,', 'code: <code>,'],
    [`/#/join/${'aB3-_x7Z'.repeat(4)}`, '/#/join/<token>'], // as long as an invite token
    [`tt_session=${'0f'.repeat(32)}`, 'tt_session=<token>'],
  ])('takes out the secret in %j', (text, masked) => {
    expect(mask(text)).toBe(masked);
  });

  it.each([
    'reminder tick failed for 7d6f9c1e-0a1b-4c2d-8e3f-123456789012',
    'Error: unable to get local issuer certificate, UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
    'at /home/x/node_modules/@scope/pkg/index.js:128:18 (better-sqlite3@12.11.1)',
    'connect ECONNREFUSED 127.0.0.1:65535',
  ])('leaves %j alone', (text) => {
    expect(mask(text)).toBe(text);
  });
});

describe('request log', () => {
  it('names route, status, duration and user, but no secrets from the URL', async () => {
    const t = createTestApp();
    const anna = await t.login('anna@example.com');
    start();
    await anna.get('/api/me?code=123456').expect(200);
    await request(t.app).get('/api/me').expect(401);
    await request(t.app).get('/api/invites/secret-token').expect(404);
    await request(t.app).get('/api/secret-path').expect(404);
    expect(logged().map((line) => line.replace(/\d+ ms/, 'N ms'))).toEqual([
      `INFO  GET /api/me 200 N ms user=${anna.user.id}`,
      'INFO  GET /api/me 401 N ms',
      'INFO  GET /api/invites/:token 404 N ms',
      'INFO  GET (no route) 404 N ms',
    ]);
  });

  it('follows the error that made a request fail', async () => {
    const t = createTestApp();
    const anna = await t.login('anna@example.com');
    vi.spyOn(t.repo, 'dayCounts').mockImplementation(() => {
      throw new Error('disk I/O error');
    });
    start();
    await anna.get('/api/stats').expect(500);
    expect(logged()[0]).toBe('ERROR Error: disk I/O error');
    expect(logged().at(-1)).toMatch(/^INFO {2}GET \/api\/stats 500 \d+ ms user=/);
  });

  it('leaves out what the user sent when it is malformed', async () => {
    const { app } = createTestApp();
    start();
    const body = `{"timezone":"Europe/Stockholm","display_name":"Anna Andersson",}`;
    await request(app).put('/api/me').set('Content-Type', 'application/json').send(body).expect(500);
    expect(logged()[0]).toMatch(/^ERROR SyntaxError: /);
    expect(read()).not.toContain('Anna');
  });

  it('notes a request that the client gave up on', async () => {
    const server = createTestApp().app.listen(0, '127.0.0.1');
    onTestFinished(() => void server.close());
    await once(server, 'listening');
    start();
    const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
    socket.write('POST /api/auth/verify-otp HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{');
    await once(server, 'request');
    socket.destroy();
    await vi.waitFor(() => expect(logged().at(-1)).toMatch(/^INFO {2}POST \(no route\) aborted \d+ ms$/));
  });
});
