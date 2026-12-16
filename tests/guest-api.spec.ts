import { expect, test } from '@playwright/test';

test('registers a guest with the API and restores their profile after reload', async ({ page, context }) => {
  const email = `guest-${crypto.randomUUID()}@example.com`;
  const password = 'Guest-api-test-42';
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/register');
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await page.getByLabel('Your name').fill('Guest Test');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  const registered = page.waitForResponse((response) => response.url().endsWith('/guests/auth/register'));
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  expect((await registered).status()).toBe(201);
  await expect(page.getByLabel('Email address')).toHaveValue(email);
  expect((await context.cookies()).find((cookie) => cookie.name === 'earlyvo_guest')?.httpOnly).toBe(true);
  await page.reload();
  await expect(page.getByLabel('Email address')).toHaveValue(email);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  expect((await page.request.get('/api/v1/guests/auth/me')).status()).toBe(401);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Email address')).toHaveValue(email);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  expect((await page.request.get('/api/v1/partners/auth/me')).status()).toBe(401);
});
