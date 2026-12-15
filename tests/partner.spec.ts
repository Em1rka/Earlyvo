import { expect, test } from '@playwright/test';

test('opens the partner portal directly', async ({ page }) => {
  const response = await page.goto('/partner/');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Кабинет заведения', exact: true })).toBeVisible();
});
