import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../server/src/app.js';
import { expect, test } from './fixtures.js';

test('is installable: manifest and icons are served', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: 'Training Tracker', display: 'standalone', start_url: '/' });
  const pageIcons = await page.locator('link[rel~=icon], link[rel=apple-touch-icon]').evaluateAll((els) => els.map((e) => e.getAttribute('href')!));
  for (const src of [...manifest.icons.map((i: { src: string }) => i.src), ...pageIcons]) {
    const res = await request.get(src);
    expect(res.status(), src).toBe(200);
    expect(res.headers()['content-type'], src).toMatch(/^image\//); // not the SPA fallback
  }
});

test('fits the phone screen without sideways scrolling', async ({ page, signedIn }) => {
  await signedIn(page, 'Anna');
  for (const path of ['/', '/history', '/teams', '/settings']) {
    await page.goto(`/#${path}`);
    await expect(page.locator('main > *').first()).toBeVisible();
    await expect(page.getByText('Loading…')).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test.describe('service worker', () => {
  test.use({ serviceWorkers: 'allow' });

  test('precaches the app shell and shows pushed reminders', async ({ page, context, server }) => {
    const cdp = await context.newCDPSession(page);
    const registered = new Promise<string>((resolve) =>
      cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
        if (registrations[0]) resolve(registrations[0].registrationId);
      }),
    );
    await cdp.send('ServiceWorker.enable');
    await page.goto('/');
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(scope).toBe(`${server.url}/`);
    const cached = await page.evaluate(async () => {
      const urls = await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)));
      return urls.flat().map((u) => new URL(u).pathname);
    });
    expect(cached).toContain('/index.html');

    // Headless Chromium denies notifications, so record what would be shown.
    const [worker] = context.serviceWorkers();
    await worker.evaluate(() => {
      const scope = globalThis as any;
      scope.shown = [];
      scope.registration.showNotification = async (title: string, options: { body: string }) => scope.shown.push([title, options.body]);
    });
    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin: server.url,
      registrationId: await registered,
      data: JSON.stringify({ title: '2 exercises left today', body: 'Plank · Squats', url: '/' }),
    });
    await expect.poll(() => worker.evaluate(() => (globalThis as any).shown)).toEqual([['2 exercises left today', 'Plank · Squats']]);
  });

  test.describe('a new release', () => {
    let url: string;
    let deploy: () => void;
    let cleanUp: () => void;

    test.beforeEach(async ({ server, page }) => {
      const dist = mkdtempSync(join(tmpdir(), 'tt-dist-'));
      cpSync('client/dist', dist, { recursive: true });
      const http = createApp(server.repo, { clientDist: dist }).listen(0, '127.0.0.1');
      await once(http, 'listening');
      url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/`;
      cleanUp = () => {
        http.close();
        http.closeAllConnections();
        rmSync(dist, { recursive: true, force: true });
      };

      // What a build with other content gives: a new page, and a worker listing its new revision.
      const edit = (file: string, from: RegExp, to: string) => {
        const old = readFileSync(join(dist, file), 'utf8');
        expect(old).toMatch(from);
        writeFileSync(join(dist, file), old.replace(from, to));
      };
      deploy = () => {
        edit('index.html', /<title>.*<\/title>/, '<title>New release</title>');
        edit('sw.js', /"revision":"\w+","url":"index.html"/, '"revision":"new","url":"index.html"');
      };

      // Installed: from here on the app is served from the worker's cache.
      await page.goto(url);
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      await expect(page).toHaveTitle('Training Tracker');
    });

    test.afterEach(() => cleanUp());

    test('shows up when the app is opened', async ({ page }) => {
      deploy();
      // Nothing may look at the page before it reloads itself: to the browser, that is the user touching it.
      let loads = 0;
      const reloaded = new Promise<void>((resolve) => page.on('load', () => ++loads === 2 && resolve()));
      await page.reload();
      await reloaded;
      await expect(page).toHaveTitle('New release');
    });

    test('waits for what the user is typing when the app is brought back', async ({ page }) => {
      await page.locator('#email').click();
      await page.keyboard.type('anna@example.com');
      deploy();
      await page.evaluate(async () => {
        const takenOver = new Promise((resolve) => navigator.serviceWorker.addEventListener('controllerchange', resolve));
        document.dispatchEvent(new Event('visibilitychange')); // brought back from the background
        await takenOver;
      });
      await expect(page.locator('#email')).toHaveValue('anna@example.com');
      await expect(page).toHaveTitle('Training Tracker');

      await page.evaluate(() => (location.hash = '#/join/some-invite'));
      await expect(page).toHaveTitle('New release');
      expect(new URL(page.url()).hash).toBe('#/join/some-invite');
    });
  });
});
