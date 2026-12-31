import { expect, home, navigate, test } from './fixtures.js';

test('settings save themselves and survive a reload', async ({ page, signedIn }) => {
  await signedIn(page, 'Anna');
  await page.goto('/#/settings');
  await page.getByLabel('Display name').fill('Annika');
  await page.getByLabel('Timezone').selectOption('America/New_York');
  const evening = page.locator('.reminder-row').nth(1);
  await evening.getByRole('combobox').first().selectOption('21');
  await expect(page.getByText('✓ Saved')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Display name')).toHaveValue('Annika');
  await expect(page.getByLabel('Timezone')).toHaveValue('America/New_York');
  await expect(evening.getByRole('combobox').first()).toHaveValue('21');
});

test('changing language switches the whole app, and sticks', async ({ page, signedIn }) => {
  await signedIn(page, 'Anna');
  await page.goto('/#/settings');
  await page.getByLabel('Language').selectOption('sv');
  await expect(page.getByRole('heading', { name: 'Inställningar' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv');
  await page.getByRole('navigation').getByRole('link', { name: 'Idag' }).click();
  await expect(home(page).today).toContainText('Planka');
});

test('unselecting an exercise changes today’s plan, but one per category must stay', async ({ page, signedIn }) => {
  await signedIn(page, 'Anna');
  await page.goto('/#/settings');
  const core = page.locator('.card').filter({ has: page.locator('.picker-cat', { hasText: 'Core' }) });
  const boxes = core.getByRole('checkbox');
  await expect(boxes).toHaveCount(6);
  for (let i = 0; i < 5; i++) await boxes.nth(i).uncheck();
  await expect(boxes.nth(5)).toBeDisabled();
  await expect(boxes.nth(5)).toBeChecked();
  await expect(page.getByText('✓ Saved')).toBeVisible();

  await navigate(page, 'Today');
  await expect(home(page).exercise('Core')).toContainText('Russian twist');
  await expect(home(page).tomorrow).toContainText('Russian twist');
});
