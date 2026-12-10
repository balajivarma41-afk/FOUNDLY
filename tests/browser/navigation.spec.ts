import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page, baseURL }) => {
  const appOrigin = new URL(baseURL!).origin;
  await page.route('**/*', (route) => new URL(route.request().url()).origin === appOrigin
    ? route.continue()
    : route.abort());
});

test('account settings stays keyboard accessible and returns focus when dismissed', async ({ page }) => {
  await page.goto('/');
  const settings = page.getByRole('button', { name: /open profile, notifications, and settings/i });
  await settings.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close drawer' })).toBeFocused();

  await page.keyboard.press('Shift+Tab');
  await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close drawer' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(settings).toBeFocused();
});

test('the landing page links to the public gallery', async ({ page }) => {
  await page.goto('/');
  const navigation = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Browse Found', exact: true });
  await navigation.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Public Lost & Found Gallery');
});
