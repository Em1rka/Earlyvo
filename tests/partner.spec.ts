import { expect, test, type Page } from '@playwright/test';

const password = 'Partner-test-42';

async function register(page: Page, email: string) {
  await page.getByRole('link', { name: 'Зарегистрироваться' }).click();
  await page.getByLabel('Ваше имя').fill('Айда');
  await page.getByLabel('Электронная почта').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
}

test('opens the partner portal directly', async ({ page }) => {
  const response = await page.goto('/partner/');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Вход в кабинет', exact: true })).toBeVisible();
});

test('registers a partner, requires a venue and restores the workspace after sign-in', async ({ page }) => {
  await page.goto('/partner/#/bookings');
  await expect(page.getByRole('heading', { name: 'Вход в кабинет' })).toBeVisible();
  await register(page, 'aida@example.com');
  await expect(page.getByRole('heading', { name: 'Добавьте заведение' })).toBeVisible();
  await page.goto('/partner/#/slots');
  await expect(page.getByRole('heading', { name: 'Добавьте заведение' })).toBeVisible();
  await page.getByLabel('Название', { exact: true }).fill('Juniper Bistro');
  await page.getByLabel('Адрес', { exact: true }).fill('Бишкек, проспект Чуй');
  await page.getByLabel('Часы работы').fill('09:00–21:00');
  await page.getByLabel('Телефон', { exact: true }).fill('123');
  await page.getByLabel('Описание').fill('Кофе и завтраки.');
  await page.getByRole('button', { name: 'Сохранить и открыть кабинет' }).click();
  await expect(page.getByRole('alert')).toContainText('7–15 цифрами');
  await page.getByLabel('Телефон', { exact: true }).fill('+996 555 000 090');
  await page.getByRole('button', { name: 'Сохранить и открыть кабинет' }).click();
  await expect(page.getByRole('heading', { name: 'Обзор заведения' })).toBeVisible();
  await expect(page.locator('a[href="/"], a[href="https://earlyvo.org/"]')).toHaveCount(0);
  await expect(page.getByText('Подтверждённых визитов на ближайшие даты пока нет.')).toBeVisible();
  await page.reload();
  await page.getByRole('navigation').getByRole('link', { name: 'Заведение' }).click();
  await expect(page.getByLabel('Название', { exact: true })).toHaveValue('Juniper Bistro');
  await page.getByRole('button', { name: 'Выйти' }).click();
  await page.getByLabel('Электронная почта').fill('Aida@example.com');
  await page.getByLabel('Пароль', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Проверьте почту и пароль');
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Обзор заведения' })).toBeVisible();
  await page.getByRole('button', { name: 'Выйти' }).click();
  await register(page, 'aida@example.com');
  await expect(page.getByRole('alert')).toContainText('уже создан аккаунт');
  await page.getByLabel('Электронная почта').fill('other@example.com');
  await page.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page.getByRole('heading', { name: 'Добавьте заведение' })).toBeVisible();
  await expect(page.getByLabel('Название', { exact: true })).toHaveValue('');
  const saved = await page.evaluate(() => sessionStorage.getItem('earlyvo-partner-session'));
  expect(saved).not.toContain(password);
});

test('serves the partner entry at the subdomain root', async ({ page, baseURL }) => {
  const host = 'https://partner.earlyvo.org';
  await page.routeWebSocket(/wss:\/\/partner\.earlyvo\.org\//, (socket) => socket.close());
  await page.route(`${host}/**`, async (route) => {
    const url = new URL(route.request().url());
    const local = await page.request.get(`${baseURL}${url.pathname}${url.search}`);
    await route.fulfill({ response: local });
  });
  try {
    await page.goto(host);
    await expect(page.getByRole('heading', { name: 'Вход в кабинет', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.locator('a[href="/"], a[href="https://earlyvo.org/"]')).toHaveCount(0);
    await expect(page).toHaveURL(`${host}/`);
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('redirects a legacy partner link to the subdomain and keeps the section', async ({ page, baseURL }) => {
  await page.route('https://earlyvo.org/**', async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await page.request.get(`${baseURL}${url.pathname}${url.search}`) });
  });
  await page.route('https://partner.earlyvo.org/**', (route) => route.fulfill({ body: 'Partner portal' }));

  await page.goto('https://earlyvo.org/partner/?from=old#/overview');
  await expect(page).toHaveURL('https://partner.earlyvo.org/?from=old#/overview');
});
