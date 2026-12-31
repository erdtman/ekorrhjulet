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
});
