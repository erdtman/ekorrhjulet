import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startLog } from '../../server/src/log.js';

/**
 * logs.php under PHP's own web server, in the same folders as on the host.
 * Without PHP these are skipped, except in CI, where that is an error.
 */
const hasPhp = spawnSync('php', ['-v']).status === 0;

const TOKEN = 'correct-horse-battery-staple-0123456789abcdef';
let root: string;
let logs: string;
let php: ChildProcess;
let origin: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tt-php-'));
  logs = join(root, 'ekorrhjulet-server', 'data', 'logs');
  mkdirSync(logs, { recursive: true });
  mkdirSync(join(root, 'public_html'));
  copyFileSync(fileURLToPath(new URL('../../php/logs.php', import.meta.url)), join(root, 'public_html', 'logs.php'));
  setHash(createHash('sha256').update(TOKEN).digest('hex') + '\n');
  // Apache sets HTTPS; PHP's own server can't, so /http/ stands in for a request without it.
  writeFileSync(
    join(root, 'router.php'),
    `<?php if (!str_starts_with($_SERVER['REQUEST_URI'], '/http/')) { $_SERVER['HTTPS'] = 'on'; } require __DIR__ . '/public_html/logs.php';`,
  );

  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as { port: number };
  probe.close();
  origin = `http://127.0.0.1:${port}`;
  php = spawn('php', ['-d', 'display_errors=1', '-S', `127.0.0.1:${port}`, join(root, 'router.php')], { stdio: 'ignore' });
  await vi.waitFor(() => fetch(origin), { timeout: 5000 });
});
afterEach(async () => {
  php.kill();
  await once(php, 'exit');
  rmSync(root, { recursive: true, force: true });
});

const setHash = (content: string) => writeFileSync(join(root, 'ekorrhjulet-server', 'log-token.sha256'), content);
const log = (day: string, content: string) => appendFileSync(join(logs, `app-${day}.log`), content);
const open = (query = '', token: string | null = TOKEN, path = '/logs.php') =>
  fetch(`${origin}${path}${query}`, { headers: token === null ? {} : { 'X-Log-Token': token } });
const lines = async (query = '') => {
  const res = await open(query);
  expect(res.status).toBe(200);
  return (await res.text()).split('\n').slice(0, -1);
};

const A = '2026-12-31T23:59:59.000Z INFO  a';
const B = '2027-01-01T18:00:00.000Z ERROR b';
const C = '2027-01-01T18:00:00.500Z INFO  c';
const D = '2027-01-01T18:00:01.000Z INFO  d';

describe.runIf(hasPhp || process.env.CI)('log page', () => {
  describe('access', () => {
    beforeEach(() => log('2027-01-01', `${B}\n`));

    it('shows the log to someone with the token, and keeps it out of caches', async () => {
      const res = await open();
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).toBe(`${B}\n`);
    });

    it.each([
      ['no token', () => open('', null), 401],
      ['an empty token', () => open('', ''), 401],
      ['a wrong token', () => open('', `${TOKEN}x`), 401],
      ['the hash in place of the token', () => open('', createHash('sha256').update(TOKEN).digest('hex')), 401],
      ['the token in the URL', () => open(`?token=${TOKEN}&X-Log-Token=${TOKEN}`, null), 401],
      ['http instead of https', () => open('', TOKEN, '/http/logs.php'), 403],
    ])('refuses %s', async (_what, send, status) => {
      const res = await send();
      expect(res.status).toBe(status);
      expect(await res.text()).not.toContain('ERROR');
    });

    it.each([
      ['there is no hash', ''],
      ['the hash is damaged', 'abc'],
    ])('is closed to everyone when %s', async (_what, hash) => {
      setHash(hash);
      expect((await open()).status).toBe(503);
      expect((await open('', '')).status).toBe(503);
    });

    it('does not accept an empty token even if its hash was uploaded', async () => {
      setHash(createHash('sha256').update('').digest('hex'));
      expect((await open('', '')).status).toBe(401);
      expect((await open('', null)).status).toBe(401);
    });
  });

  describe('choosing lines', () => {
    beforeEach(() => {
      log('2026-12-31', `${A}\n`);
      log('2027-01-01', `${B}\n${C}\n${D}\n`);
    });

    it('shows the latest lines, across days', async () => {
      expect(await lines()).toEqual([A, B, C, D]);
      expect(await lines('?lines=2')).toEqual([C, D]);
      expect(await lines('?lines=4')).toEqual([A, B, C, D]);
      expect(await lines('?lines=1&end=2027-01-01T18:00:00Z')).toEqual([B]);
    });

    it('shows 200 lines unless asked for more', async () => {
      log('2027-01-02', Array.from({ length: 300 }, (_, i) => `2027-01-02T00:00:00.000Z INFO  ${i}\n`).join(''));
      expect(await lines()).toHaveLength(200);
      expect(await lines('?lines=304')).toHaveLength(304);
      expect(await lines('?start=2026-12-31T00:00Z')).toHaveLength(304);
    });

    it.each([
      ['?start=2027-01-01T18:00:00Z', [B, C, D]],
      ['?start=2027-01-01T18:00:00.001Z', [C, D]],
      ['?start=2026-12-31T00:00Z&end=2027-01-01T18:00:00.500Z', [A, B, C]],
      ['?start=2027-01-01T18:00:00Z&end=2027-01-01T18:00:00Z', [B]],
      ['?start=2027-01-01T19:00:01%2B01:00', [D]],
      ['?start=2027-01-01T19:00:01+01:00', [D]], // the + arrives as a space
      ['?start=2027-01-02T00:00Z', []],
    ])('%s', async (query, expected) => {
      expect(await lines(query)).toEqual(expected);
    });

    it.each([
      '?start=2027-01-01T18:00', // whose time zone?
      '?start=2027-01-01',
      '?end=2027-01-01T25:00Z',
      '?end=yesterday',
      '?start=',
      '?start[]=2027-01-01T18:00Z',
      '?lines=0',
      '?lines=10001',
      '?lines=many',
    ])('refuses %s', async (query) => {
      const res = await open(query);
      expect(res.status).toBe(400);
      expect(await res.text()).toMatch(/^(start|end|lines) must be /);
    });

    it('is empty when nothing has been logged', async () => {
      rmSync(logs, { recursive: true });
      expect(await lines()).toEqual([]);
    });

    it('reads what the app writes', async () => {
      const stop = startLog(logs, 'abc123-1-1');
      stop();
      expect((await lines('?lines=1'))[0]).toMatch(/Z INFO {2}started release abc123-1-1, /);
    });
  });

  describe('following', () => {
    /** Collects what arrives, as it arrives. */
    async function follow(query: string) {
      const res = await open(query);
      let text = '';
      const ended = (async () => {
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        for (let part = await reader.read(); !part.done; part = await reader.read()) {
          text += decoder.decode(part.value, { stream: true });
        }
      })();
      const arrives = (expected: string) => vi.waitFor(() => expect(text).toBe(expected), { timeout: 3000, interval: 20 });
      return { arrives, ended, text: () => text, cancel: () => php.kill() };
    }

    it('sends new lines while the connection is open, whole, and across midnight', async () => {
      log('2026-12-31', `${A}\n`);
      const { arrives, ended, cancel } = await follow('?follow=1');
      await arrives(`${A}\n`);
      log('2026-12-31', '2026-12-31T23:59:59.900Z INFO  la');
      await new Promise((resolve) => setTimeout(resolve, 700));
      await arrives(`${A}\n`); // not half a line
      log('2026-12-31', 'te\n');
      log('2027-01-01', `${B}\n`);
      await arrives(`${A}\n2026-12-31T23:59:59.900Z INFO  late\n${B}\n`);
      cancel();
      await ended.catch(() => {});
    });

    it('starts from a time, and stops by itself at the end time', async () => {
      const now = Date.now();
      const at = (ms: number) => new Date(now + ms).toISOString();
      const day = at(0).slice(0, 10);
      log(day, `${at(-2000)} INFO  before\n${at(-1000)} INFO  recent\n`);
      const { arrives, ended, text } = await follow(`?start=${at(-1000)}&end=${at(1000)}&follow=1`);
      await arrives(`${at(-1000)} INFO  recent\n`);
      log(at(500).slice(0, 10), `${at(500)} INFO  new\n${at(1001)} INFO  after\n`);
      await ended;
      expect(text()).toBe(`${at(-1000)} INFO  recent\n${at(500)} INFO  new\n`);
    });
  });
});
