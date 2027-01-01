import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from './db.js';
import { Repo } from './repo.js';
import { otpFrom, parseDevMails } from './testing/harness.js';
import { runScript, startServer, type ServerProcess } from './testing/process.js';

/** The wiring in index.ts and seed-demo.ts, run as real processes on a real disk. */

let dataDir: string;
let server: ServerProcess | undefined;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'tt-proc-'));
});
afterEach(async () => {
  await server?.stop();
  server = undefined;
  rmSync(dataDir, { recursive: true, force: true });
});

const readLog = () => {
  const logs = join(dataDir, 'logs');
  return readdirSync(logs).sort().map((name) => readFileSync(join(logs, name), 'utf8')).join('');
};
const post = (path: string, body: object, cookie = '') =>
  fetch(`${server!.url}/api${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
const get = (path: string, cookie: string) => fetch(`${server!.url}/api${path}`, { headers: { cookie } });

describe('server process', () => {
  it('boots, signs a user in, and keeps session, data and VAPID key across a restart', async () => {
    server = await startServer({ DATA_DIR: dataDir });
    const email = 'anna@example.com';
    expect((await post('/auth/request-otp', { email })).status).toBe(200);
    const res = await post('/auth/verify-otp', { email, code: otpFrom(parseDevMails(server.output()).at(-1)) });
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    expect((await post('/activities', { category: 'bal' }, cookie)).status).toBe(201);
    const key = await (await get('/push/public-key', cookie)).json();
    expect(key.key).toMatch(/^[\w-]{80,}$/);
    expect(existsSync(join(dataDir, 'app.db'))).toBe(true);

    await server.stop();
    server = await startServer({ DATA_DIR: dataDir });

    const { stats } = await (await get('/stats', cookie)).json();
    expect(stats.pct_week).toBeGreaterThan(0);
    expect(await (await get('/push/public-key', cookie)).json()).toEqual(key);
  }, 30_000);

  it('keeps running when the mail server is unreachable', async () => {
    server = await startServer({
      DATA_DIR: dataDir, SMTP_HOST: '127.0.0.1', SMTP_PORT: '9', SMTP_SECURE: 'false', // nothing listens on port 9
    });
    expect((await post('/auth/request-otp', { email: 'anna@example.com' })).status).toBe(500);
    expect((await get('/me', '')).status).toBe(401);
    expect(readLog()).toMatch(/ERROR Error: connect ECONNREFUSED 127\.0\.0\.1:9\n/);
    expect(readLog()).toMatch(/INFO {2}POST \/api\/auth\/request-otp 500 \d+ ms\n/);
  }, 30_000);

  it('logs why it cannot start', async () => {
    writeFileSync(join(dataDir, 'app.db'), 'this is not a database');
    await expect(startServer({ DATA_DIR: dataDir })).rejects.toThrow('server did not start');
    expect(readLog()).toMatch(/INFO {2}started release .*\n.*FATAL SqliteError: file is not a database\n/);
  }, 30_000);

  it('can be loaded with require(), which is how Passenger does it', async () => {
    const { code, output } = await runScript('-e', ["require('./src/index.ts'); setTimeout(() => process.exit(), 50)"], {
      DATA_DIR: dataDir, PORT: '0',
    });
    expect(code, output).toBe(0);
    expect(readLog()).toContain('started release');
  }, 30_000);
});

describe('demo seeder', () => {
  it('fills two weeks of history once, leaving today empty', async () => {
    const seed = () => runScript('src/seed-demo.ts', ['demo@example.com'], { DATA_DIR: dataDir });
    const first = await seed();
    expect(first.code, first.output).toBe(0);
    expect(first.output).toContain('created user demo@example.com');
    const second = await seed();
    expect(second.output).not.toContain('created user');

    const db = openDb(join(dataDir, 'app.db'));
    const repo = new Repo(db);
    const counts = repo.dayCounts(repo.findUserByEmail('demo@example.com')!.id);
    db.close();
    // Seeding again only retries the one deliberately missed day, which stays empty.
    expect([...counts.values()]).toEqual([4, 4, 3, 4, 4, 4, 4, 4, 2, 4, 4, 4, 3]);
  }, 30_000);
});
