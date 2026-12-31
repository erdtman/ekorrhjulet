import { logDay } from '../../server/src/testing/log-day.js';
import { addDays, localDate } from '../../server/src/time.js';
import { checkOff, expect, home, navigate, test } from './fixtures.js';

const TODAY = () => localDate(new Date(), 'Europe/Stockholm');

test('checking off all four exercises completes the day', async ({ page, signedIn }) => {
  await signedIn(page, 'Anna');
  await page.goto('/');
  const { today, tomorrow, exercise } = home(page);
  await expect(today.locator('.dot.done')).toHaveCount(0);

  await checkOff(page, 'Core');
  await expect(today.locator('.dot.done')).toHaveCount(1);
  await expect(exercise('Core').getByRole('checkbox')).toBeDisabled(); // append-only
  await expect(page.getByText('All four done')).toBeHidden();
  for (const category of ['Push', 'Legs', 'Pull']) await checkOff(page, category);

  await expect(page.getByText('All four done for today')).toBeVisible();
  await expect(page.getByText('🔥 1 day')).toBeVisible();
  await expect(tomorrow).toContainText('Straight dips'); // the second push exercise

  await page.reload();
  await expect(today.getByRole('checkbox', { checked: true })).toHaveCount(4);

  await navigate(page, 'History');
  await page.locator('.heatmap .cell.full').click();
  await expect(page.locator('.modal .list-item')).toHaveCount(4);
  await expect(page.locator('.modal')).toContainText('Diamond push-up');
});

test('the plan continues from earlier days', async ({ page, server, signedIn }) => {
  const anna = await signedIn(page, 'Anna');
  logDay(server.repo, anna.id, addDays(TODAY(), -2), 4, 0);
  logDay(server.repo, anna.id, addDays(TODAY(), -1), 2, 1); // push and core only
  await page.goto('/');

  const { yesterday, exercise } = home(page);
  await expect(yesterday.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await expect(exercise('Push')).toContainText('Pike push-up'); // third: moved on
  await expect(exercise('Legs')).toContainText('Glute bridge'); // second: skipped yesterday
  await expect(yesterday.locator('.missed')).toHaveText(['Glute bridge', 'Table rows']);
});

test('history shows streaks and details of past days', async ({ page, server, signedIn }) => {
  const anna = await signedIn(page, 'Anna');
  for (let i = 1; i <= 5; i++) logDay(server.repo, anna.id, addDays(TODAY(), -i), 4, 5 - i);
  logDay(server.repo, anna.id, addDays(TODAY(), -7), 1);
  await page.goto('/#/history');

  await expect(page.locator('.heatmap .cell.full')).toHaveCount(5);
  const tile = (label: string) => page.locator('.tile').filter({ hasText: label }).locator('.value');
  await expect(tile('Current streak')).toHaveText('🔥 5');
  await expect(tile('Longest ever')).toHaveText('5');

  const day = (daysAgo: number) => page.locator('.heatmap .cell:not(.future)').nth(-1 - daysAgo);
  await day(7).click();
  await expect(page.locator('.modal .list-item')).toHaveCount(1);
  await page.getByRole('button', { name: 'Close' }).click();
  await day(6).click();
  await expect(page.getByText('No activities this day')).toBeVisible();
});

// Known bug, see client/src/known-bugs.test.ts; confirmed here in a real browser.
test('an exercise that could not be saved is not shown as done', async ({ page, signedIn }) => {
  test.fail();
  await signedIn(page, 'Anna');
  await page.goto('/');
  await page.route('**/api/activities', (route) => route.abort());
  await home(page).exercise('Core').getByRole('checkbox').click();
  await expect(page.getByText('Something went wrong')).toBeVisible();
  await expect(home(page).exercise('Core').getByRole('checkbox')).not.toBeChecked({ timeout: 1000 });
});
