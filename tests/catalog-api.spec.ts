import { expect, test } from '@playwright/test';

test('publishes a venue, menu and offer from the partner UI to a signed-out guest', async ({ page, browser }) => {
  const id = crypto.randomUUID();
  const name = `Test Café ${id}`;
  await page.goto('/partner/#/register');
  await page.getByLabel('Ваше имя').fill('Партнёр');
  await page.getByLabel('Электронная почта').fill(`catalog-${id}@example.com`);
  await page.getByLabel('Пароль', { exact: true }).fill('Catalog-api-test-49');
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await page.getByLabel('Название', { exact: true }).fill(name);
  await page.getByLabel('Адрес').fill('Chuy Avenue 20');
  await page.getByLabel('Часы работы').fill('09:00–21:00');
  await page.getByLabel('Телефон').fill('+996 555 123 456');
  await page.getByLabel('Описание').fill('Coffee and lunch');
  await page.getByRole('button', { name: 'Сохранить и открыть кабинет' }).click();
  await page.getByRole('link', { name: 'Меню', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить' }).click();
  await page.getByLabel('Название позиции').fill('Flat white');
  await page.getByLabel('Категория').fill('Coffee');
  await page.getByLabel('Цена, сом').fill('180');
  await page.getByRole('button', { name: 'Сохранить позицию' }).click();
  await expect(page.getByText('Позиция сохранена.')).toBeVisible();
  await page.getByRole('button', { name: 'Изменить: Flat white' }).click();
  let releaseSave!: () => void;
  const pausedSave = new Promise<void>((resolve) => { releaseSave = resolve; });
  await page.route('**/api/v1/partners/venue', async (route) => {
    await pausedSave;
    await route.continue();
  }, { times: 1 });
  await page.getByRole('button', { name: 'Сохранить позицию' }).click();
  await page.getByRole('button', { name: 'Добавить' }).click();
  await page.getByLabel('Название позиции').fill('New draft');
  releaseSave();
  await expect(page.getByText('Позиция сохранена.')).toBeVisible();
  await expect(page.getByLabel('Название позиции')).toHaveValue('New draft');
  await page.getByRole('link', { name: 'Слоты', exact: true }).click();
  await page.getByRole('button', { name: 'Создать слот' }).click();
  await page.getByLabel('Дата', { exact: true }).fill(new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  await page.getByLabel('Условия скидки').fill('Food menu only');
  await page.getByLabel('Опубликовать слот').check();
  await page.getByRole('button', { name: 'Сохранить слот' }).click();
  await expect(page.getByText('Слот сохранён.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Приём открыт')).toBeVisible();

  const guest = await browser.newPage({ reducedMotion: 'reduce' });
  try {
    await guest.goto(new URL('/#/explore', page.url()).href);
    await guest.getByRole('searchbox', { name: 'Search cafés' }).fill(id);
    await guest.getByRole('link', { name: `View ${name}` }).click();
    await expect(guest.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(guest.getByText('Chuy Avenue 20')).toBeVisible();
    await expect(guest.getByText('Flat white')).toBeVisible();
    await expect(guest.getByText('180 som')).toBeVisible();
    await expect(guest.getByText('17:00 · 20% off')).toBeVisible();
    await expect(guest.getByText('Food menu only')).toBeVisible();
    await page.getByRole('button', { name: /Закрыть слот/ }).click();
    await expect(page.getByText(/Слот закрыт\./)).toBeVisible();
    await guest.reload();
    await expect(guest.getByText('No open offers right now.')).toBeVisible();
  } finally {
    await guest.close();
  }
});
