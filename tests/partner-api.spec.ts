import { expect, test } from '@playwright/test';

test('uses the shared API for partner signup, session recovery and login', async ({ page, context }) => {
  const email = `partner-${crypto.randomUUID()}@example.com`;
  const password = 'Partner-api-test-41';
  const health = await page.request.get('/api/health');
  expect(health.ok()).toBe(true);

  await page.goto('/partner/#/register');
  await page.getByLabel('Ваше имя').fill('Партнёр EarlyVo');
  await page.getByLabel('Электронная почта').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  const registered = page.waitForResponse((response) => response.url().endsWith('/auth/register') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  expect((await registered).status()).toBe(201);
  await expect(page.getByRole('heading', { name: 'Добавьте заведение' })).toBeVisible();
  expect((await context.cookies()).find((cookie) => cookie.name === 'earlyvo_partner')?.httpOnly).toBe(true);
  const stored = await page.evaluate(() => sessionStorage.getItem('earlyvo-partner-workspaces'));
  expect(stored).not.toContain(password);
  expect(stored).not.toContain('verifier');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Добавьте заведение' })).toBeVisible();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await expect(page.getByRole('heading', { name: 'Вход в кабинет' })).toBeVisible();
  expect((await page.request.get('/api/v1/partners/auth/me')).status()).toBe(401);

  await page.getByLabel('Электронная почта').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Проверьте почту и пароль');
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Добавьте заведение' })).toBeVisible();
  expect(await (await page.request.get('/api/v1/partners/auth/me')).json()).toMatchObject({ email, name: 'Партнёр EarlyVo' });
});
