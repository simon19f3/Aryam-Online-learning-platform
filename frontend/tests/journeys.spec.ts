import { test, expect } from '@playwright/test';

test('registration, recovery and privacy information', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Create an account').click();
  await expect(page.getByText(/Minors need/)).toBeVisible();
  await page.getByText('Back to sign in').click();
  await page.getByText('Forgot password?').click();
  await expect(page.getByRole('button', { name: 'Send link' })).toBeVisible();
});
test('administrator classroom grid, group and schedule', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(process.env.ADMIN_EMAIL!);
  await page.getByPlaceholder('Enter your password').fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Piano', { exact: true })).toBeVisible();
  for (const [width, cols] of [
    [1280, 3],
    [820, 2],
    [390, 1],
  ]) {
    await page.setViewportSize({ width, height: 850 });
    expect(
      await page
        .locator('.cards')
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
    ).toBe(cols);
    expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await page.getByRole('button', { name: 'New group' }).click();
  const name = 'Flute ' + Date.now();
  await page.getByLabel('Group name').fill(name);
  await page.getByRole('dialog').getByLabel('Category').fill('Woodwinds');
  await page.getByLabel('Introduction').fill('Playing the flute');
  await page.getByLabel('Description').fill('Breathing exercises');
  await page.getByRole('button', { name: 'Save' }).click();
  await page
    .locator('article')
    .filter({ hasText: name })
    .getByText('Schedule', { exact: true })
    .click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('article').filter({ hasText: name }).getByText('Manage').click();
  await expect(page.getByText(name + ' lesson')).toBeVisible();
});
