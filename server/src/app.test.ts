import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from './config.js';
import { createTestApp } from './testing/harness.js';

let clientDist: string;

beforeEach(() => {
  clientDist = mkdtempSync(join(tmpdir(), 'tt-dist-'));
  writeFileSync(join(clientDist, 'index.html'), '<title>SPA shell</title>');
  mkdirSync(join(clientDist, 'assets'));
  writeFileSync(join(clientDist, 'assets', 'app.js'), 'console.log(1)');
});
afterEach(() => rmSync(clientDist, { recursive: true, force: true }));

describe('serving the built client', () => {
  it('serves assets, and the SPA shell for any other path', async () => {
    const { app } = createTestApp({ clientDist });
    expect((await request(app).get('/assets/app.js').expect(200)).headers['content-type']).toContain('javascript');
    for (const path of ['/', '/history', '/some/deep/link']) {
      expect((await request(app).get(path).expect(200)).text).toContain('SPA shell');
    }
  });

  it('serves the Android app link file instead of the SPA shell', async () => {
    mkdirSync(join(clientDist, '.well-known'));
    writeFileSync(join(clientDist, '.well-known', 'assetlinks.json'), '[]');
    const { app } = createTestApp({ clientDist });
    const res = await request(app).get('/.well-known/assetlinks.json').expect(200, []);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('does not answer unknown API routes with the SPA shell', async () => {
    const { app } = createTestApp({ clientDist });
    expect((await request(app).get('/api/nope').expect(404)).text).not.toContain('SPA shell');
  });

  it('does not serve files outside the client directory', async () => {
    const { app } = createTestApp({ clientDist });
    const res = await request(app).get('/..%2f..%2f..%2fetc%2fpasswd');
    expect(res.text).not.toContain('root:');
  });

  it('runs API-only when the client has not been built', async () => {
    const { app } = createTestApp({ clientDist: join(clientDist, 'missing') });
    await request(app).get('/').expect(404);
    await request(app).get('/api/me').expect(401);
  });
});

describe('health check', () => {
  it('reports the running release without signing in', async () => {
    vi.spyOn(config, 'release', 'get').mockReturnValue('abc123-1-1');
    await request(createTestApp().app).get('/api/health').expect(200, { ok: true, release: 'abc123-1-1' });
  });
});

describe('error handling', () => {
  it('turns an unexpected error into a generic JSON 500 without leaking details', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = createTestApp();
    const anna = await t.login('anna@example.com');
    vi.spyOn(t.repo, 'dayCounts').mockImplementation(() => {
      throw new Error('SQLITE_CORRUPT: secret path');
    });
    const res = await anna.get('/api/stats').expect(500, { error: 'internal' });
    expect(res.text).not.toContain('SQLITE');
    expect(log).toHaveBeenCalledOnce();
  });

  it('does not advertise the framework', async () => {
    const res = await request(createTestApp().app).get('/api/me');
    expect(res.headers).not.toHaveProperty('x-powered-by');
  });
});
