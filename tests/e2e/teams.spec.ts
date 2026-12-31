import { checkOff, expect, INVITE, navigate, OTP, test, uniqueEmail } from './fixtures.js';

test('two people train together: create, invite by email, join, compare, remove', async ({ page: anna, browser, contextOptions, server, signedIn }) => {
  await signedIn(anna, 'Anna');
  await anna.goto('/');
  await navigate(anna, 'Teams');
  await anna.getByRole('button', { name: 'Create team' }).click();
  await anna.getByLabel('Team name').fill('Squirrels');
  await anna.getByRole('button', { name: 'Create team' }).click();
  await expect(anna.getByRole('heading', { name: 'Squirrels' })).toBeVisible();

  const email = uniqueEmail('bo');
  await anna.getByPlaceholder('Email').fill(email);
  await anna.getByRole('button', { name: 'Send invite' }).click();
  await expect(anna.getByText('Invite sent!')).toBeVisible();

  // Bo has no account and follows the link in the email on another device.
  const context = await browser.newContext({ ...contextOptions, baseURL: server.url });
  const bo = await context.newPage();
  const invite = await server.mail(email, INVITE);
  await bo.goto(invite);
  await expect(bo.getByText('Anna has invited you to the team Squirrels')).toBeVisible();
  await bo.getByRole('button', { name: 'Sign in' }).click();
  await bo.getByLabel('Email').fill(email);
  await bo.getByRole('button', { name: 'Send code' }).click();
  await bo.getByLabel('Code').fill(await server.mail(email, OTP));
  await bo.getByLabel('Code').press('Enter');
  await bo.getByLabel('Display name').fill('Bo');
  await bo.getByRole('button', { name: 'Get started' }).click();
  await checkOff(bo, 'Core');
  // Known bug (client/src/known-bugs.test.ts): onboarding forgets the invite, so open it again.
  await bo.goto(invite);
  await bo.getByRole('button', { name: 'Join team' }).click();
  await expect(bo.getByRole('heading', { name: 'Squirrels' })).toBeVisible();
  await expect(bo.getByRole('button', { name: 'Remove' })).toHaveCount(0); // not the owner

  await anna.reload();
  await expect(anna.getByText('Bo joined the team')).toBeVisible();
  await expect(anna.getByText('Bo did Plank')).toBeVisible();
  await anna.locator('.list-item', { hasText: 'Bo' }).first().click();
  await expect(anna.locator('.modal').getByRole('heading', { name: 'Bo' })).toBeVisible();
  await anna.getByRole('button', { name: 'Close' }).click();

  anna.on('dialog', (dialog) => dialog.accept());
  await anna.getByRole('button', { name: 'Remove' }).click();
  await expect(anna.getByRole('heading', { name: '1 member' })).toBeVisible();
  await bo.reload();
  await expect(bo.getByText('not in a team yet')).toBeVisible();

  // The invite cannot be used again to get back in.
  await bo.goto(invite);
  await expect(bo.getByText('already been used')).toBeVisible();
  await context.close();
});

test('an invalid invite link is explained', async ({ page }) => {
  await page.goto('/#/join/not-a-real-token');
  await expect(page.getByText('This invite link is not valid')).toBeVisible();
});
