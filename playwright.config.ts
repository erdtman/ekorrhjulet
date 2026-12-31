import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the production build (npm run build first; `npm run
 * test:e2e` does both). Servers are started per worker in tests/e2e/fixtures.ts.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Pixel 7'], // the app is mobile-first
    locale: 'en-US',
    timezoneId: 'Europe/Stockholm',
    trace: 'on-first-retry',
    // The app shell is precached, which would bypass page.route(); pwa.spec.ts opts back in.
    serviceWorkers: 'block',
  },
});
