import { enterCode, expect, home, OTP, test, uniqueEmail } from './fixtures.js';

test('a new user signs in, onboards, and gets a plan', async ({ page, server }) => {
  const email = uniqueEmail('anna');

  await page.goto('/');
  await expect(page).toHaveURL(/#\/login/);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(`We sent a 6-digit code to ${email}`)).toBeVisible();

  const code = await server.mail(email, OTP);
  await enterCode(page, code === '000000' ? '000001' : '000000');
  await expect(page.getByText('Wrong code')).toBeVisible();
  await enterCode(page, code); // over the wrong one

  await expect(page.getByRole('heading', { name: 'Welcome!' })).toBeVisible();
  await expect(page.getByLabel('Timezone')).toHaveValue('Europe/Stockholm'); // detected
  await expect(page.getByRole('navigation')).toBeHidden();
  await page.getByLabel('Display name').fill('Anna');
  await page.getByText('Diamond push-up', { exact: true }).click(); // opt out of the first push exercise
  await page.getByRole('button', { name: 'Get started' }).click();

  await expect(home(page).exercise('Push')).toContainText('Straight dips');
  await expect(home(page).exercise('Core')).toContainText('Plank');
  await expect(home(page).yesterday).toBeHidden();
  await expect(page.getByRole('navigation')).toBeVisible();
  expect(server.repo.getReminders(server.repo.findUserByEmail(email)!.id)).toMatchObject([
    { slot: 1, local_time: '07:00', enabled: true },
    { slot: 2, local_time: '19:00', enabled: true },
  ]);

  // The session survives a reload; onboarding is not shown again.
  await page.reload();
  await expect(home(page).today).toBeVisible();
  await page.goto('/#/onboarding');
  await expect(home(page).today).toBeVisible();
});

test('the login code can be typed, erased and pasted across its boxes', async ({ page, context, server }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const email = uniqueEmail('anna');
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const boxes = page.getByRole('group', { name: 'Code' }).getByRole('textbox');
  const expectBoxes = async (digits: string[], focused: number) => {
    await expect(boxes).toHaveCount(6);
    for (const [i, digit] of digits.entries()) await expect(boxes.nth(i)).toHaveValue(digit);
    await expect(boxes.nth(focused)).toBeFocused();
  };

  await page.getByText('Code', { exact: true }).click(); // the label leads to the first box
  await page.keyboard.type('12x3');
  await expectBoxes(['1', '2', '3', '', '', ''], 3);
  await page.keyboard.press('Backspace');
  await expectBoxes(['1', '2', '', '', '', ''], 2);
  await page.keyboard.press('Backspace');
  await expectBoxes(['1', '', '', '', '', ''], 1);
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();

  const code = await server.mail(email, OTP);
  await page.evaluate((text) => navigator.clipboard.writeText(text), ` ${code}\n`);
  await boxes.first().click();
  await page.keyboard.press('ControlOrMeta+V');
  await expectBoxes([...code], 5);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome!' })).toBeVisible();
});

test('signing out ends the session', async ({ page, signedIn }) => {
  await signedIn(page, 'Anna');
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.goto('/#/history');
  await expect(page).toHaveURL(/#\/login\?redirect=\/history/);
});

test.describe('in a Swedish browser', () => {
  test.use({ locale: 'sv-SE' });

  test('the app and the login email are in Swedish', async ({ page, server }) => {
    const email = uniqueEmail('sven');
    await page.goto('/');
    await page.getByLabel('E-post').fill(email);
    await page.getByRole('button', { name: 'Skicka kod' }).click();
    await enterCode(page, await server.mail(email, /Din engångskod för Training Tracker är: (\d{6})/));
    await expect(page.locator('#loc')).toHaveValue('sv');
  });
});
