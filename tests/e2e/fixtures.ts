import { expect, test as base, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../../server/src/db.js';
import { Repo } from '../../server/src/repo.js';
import { parseDevMails, type Mail } from '../../server/src/testing/mail.js';
import { startServer } from '../../server/src/testing/process.js';

interface Server {
  url: string;
  /** Direct access to the live database, for history older than the UI can add. */
  repo: Repo;
  /** Waits for the newest email to an address matching `pattern`; returns its first group. */
  mail(to: string, pattern: RegExp): Promise<string>;
}

interface Person {
  id: string;
  email: string;
}

let counter = 0;
/** An address no other test uses: rate limits and data are per email. */
export const uniqueEmail = (name: string) => `${name.toLowerCase()}-${process.pid}-${++counter}@example.com`;

export const OTP = /\b(\d{6})\b/;
export const INVITE = /(\/#\/join\/[\w-]+)/;

export const test = base.extend<
  { signedIn: (page: Page, name: string, locale?: string) => Promise<Person>; noPageErrors: void },
  { server: Server }
>({
  server: [
    async ({}, use) => {
      for (const path of ['server/dist/index.js', 'client/dist/index.html']) {
        if (!existsSync(path)) throw new Error(`${path} is missing: run "npm run build" first`);
      }
      const dataDir = mkdtempSync(join(tmpdir(), 'tt-e2e-'));
      const process = await startServer({ DATA_DIR: dataDir }, 'dist/index.js');
      const db = openDb(join(dataDir, 'app.db'));

      await use({
        url: process.url,
        repo: new Repo(db),
        async mail(to, pattern) {
          let latest: Mail | undefined;
          await expect
            .poll(() => (latest = parseDevMails(process.output()).filter((m) => m.to === to && pattern.test(m.text)).at(-1)), {
              message: `an email to ${to} matching ${pattern}`,
            })
            .toBeDefined();
          return latest!.text.match(pattern)![1];
        },
      });

      db.close();
      await process.stop();
      rmSync(dataDir, { recursive: true, force: true });
    },
    { scope: 'worker' },
  ],

  baseURL: async ({ server }, use) => use(server.url),

  /** Creates an onboarded user through the API and signs `page` in as them. */
  signedIn: async ({ server }, use) => {
    await use(async (page, name, locale = 'en') => {
      const email = uniqueEmail(name);
      const send = async (method: 'post' | 'put', path: string, data: object) => {
        const res = await page.request[method](`${server.url}/api${path}`, { data });
        expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
        return res.json();
      };
      await send('post', '/auth/request-otp', { email, locale });
      const { user } = await send('post', '/auth/verify-otp', {
        email, locale, code: await server.mail(email, OTP), timezone: 'Europe/Stockholm',
      });
      await send('put', '/me', { display_name: name });
      return { id: user.id, email };
    });
  },

  /** Any uncaught exception in the app fails the test. */
  noPageErrors: [
    async ({ context }, use) => {
      const errors: string[] = [];
      context.on('weberror', (e) => errors.push(e.error().stack ?? String(e.error())));
      await use();
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The three cards on the home page. */
export const home = (page: Page) => ({
  today: page.locator('.today-card'),
  yesterday: page.locator('.yesterday-card'),
  tomorrow: page.locator('.tomorrow-card'),
  exercise: (category: string) => page.locator('.today-card .exercise-row').filter({ has: page.getByText(category, { exact: true }) }),
});

/** Checks an exercise off and waits until the server has accepted it. */
export async function checkOff(page: Page, category: string) {
  const row = home(page).exercise(category);
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/activities') && r.status() === 201);
  await row.getByRole('checkbox').click();
  await saved;
  await expect(row).toHaveClass(/done/);
}

/** Types a login code the way a person does: into the first box and onwards, then Enter. */
export async function enterCode(page: Page, code: string) {
  await page.locator('#code').click();
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
}

export const navigate = (page: Page, tab: 'Today' | 'History' | 'Teams' | 'Settings') =>
  page.getByRole('navigation').getByRole('link', { name: tab }).click();
