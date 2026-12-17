import { expect, test } from '@playwright/test';

test('switches the guest language and keeps preferences across a reload', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-12-16T10:00:00Z'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Popular cafés' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Language' }).selectOption('ru');
  await expect(page.getByRole('heading', { name: 'Популярные кафе' })).toBeVisible();
  await expect(page).toHaveTitle('Earlyvo — Бронируйте заранее, платите меньше.');

  await page.getByRole('combobox', { name: 'Язык' }).selectOption('ky');
  await page.goto('/#/explore');
  await page.getByRole('searchbox', { name: 'Кафе издөө' }).fill('Бишкектин батышы');
  await expect(page.getByRole('link', { name: 'Cedar Coffee кафесин көрүү' })).toBeVisible();
  await page.getByRole('link', { name: 'Cedar Coffee кафесин көрүү' }).click();
  await expect(page.getByText('Эрте ээлөө сунуштары')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Баруу күнү' }).locator('option:checked')).toHaveText('18-декабрь, жума');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ky');
  await page.reload();

  await expect(page.getByRole('combobox', { name: 'Тил' })).toHaveValue('ky');
  await page.getByRole('combobox', { name: 'Тил' }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'Early booking offers' })).toBeVisible();
});

test('localizes the partner portal and keeps the language across a reload', async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/partner/');
  await expect(page.getByRole('heading', { name: 'Вход в кабинет' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Язык' }).selectOption('en');
  await page.getByRole('link', { name: 'Register', exact: true }).click();
  await page.getByLabel('Your name').fill('Aida');
  await page.getByRole('combobox', { name: 'Language' }).selectOption('ky');
  await expect(page.getByRole('heading', { name: 'Өнөктөш катары катталуу' })).toBeVisible();
  await expect(page.getByLabel('Атыңыз')).toHaveValue('Aida');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Өнөктөш катары катталуу' })).toBeVisible();

  await page.getByLabel('Атыңыз').fill('Aida');
  await page.getByLabel('Электрондук почта').fill('locale-partner@example.com');
  await page.getByLabel('Сырсөз', { exact: true }).fill('Earlyvo-test-42');
  await page.getByRole('button', { name: 'Аккаунт түзүү' }).click();
  await page.getByLabel('Аталышы', { exact: true }).fill('Aida Café');
  await page.getByLabel('Дарек', { exact: true }).fill('Бишкек');
  await page.getByLabel('Иштөө сааттары').fill('09:00–21:00');
  await page.getByLabel('Телефон', { exact: true }).fill('+996 555 000 090');
  await page.getByLabel('Сүрөттөмө').fill('Кофе жана десерттер.');
  await page.getByRole('button', { name: 'Сактап, кабинетти ачуу' }).click();
  await expect(page.getByRole('heading', { name: 'Жай боюнча сереп' })).toBeVisible();

  const brand = await page.getByRole('link', { name: 'Earlyvo — Сереп' }).boundingBox();
  const language = await page.getByRole('combobox', { name: 'Тил' }).boundingBox();
  expect(brand && language && (brand.x + brand.width <= language.x || brand.y + brand.height <= language.y)).toBeTruthy();
});
