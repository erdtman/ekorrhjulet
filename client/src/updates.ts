import type { Router } from 'vue-router';

/**
 * Registers the service worker and keeps the app on the latest release.
 *
 * The worker serves the app from its cache, so a page keeps showing the release
 * it was loaded with. When the worker of a new release has taken over (sw.ts),
 * the page reloads to show it. That loses whatever is being typed, such as a
 * login code, so once the page has been touched it waits until the user moves
 * to another view.
 */
export async function keepUpdated(router: Router): Promise<void> {
  const workers = navigator.serviceWorker;
  if (!workers) return;

  let outdated = false;
  workers.addEventListener('controllerchange', () => {
    if (navigator.userActivation?.hasBeenActive === false) location.reload();
    else outdated = true;
  });
  router.afterEach(() => {
    if (outdated) location.reload();
  });

  const registration = await workers.register('/sw.js').catch(() => undefined);
  if (!registration) return; // blocked by the browser: the app works without it

  // Browsers look for a new release when a page loads, but an installed app can
  // be brought back from the background for days without loading again.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
  });
}
