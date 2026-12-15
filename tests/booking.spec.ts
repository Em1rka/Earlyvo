import { expect, test, type Page } from '@playwright/test';

async function register(page: Page, name = 'Demo Guest', email = 'guest@example.com') {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Earlyvo-Test-42');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
}

test('shows the splash once and places navigation for the selected device', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.locator('.splash')).toContainText('Book early, pay less.');
  await expect(page.locator('.splash')).toHaveCount(0);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const touch = testInfo.project.name !== 'desktop';
  await expect(nav.getByRole('link', { name: touch ? 'Search' : 'Explore', exact: true })).toBeVisible();
  const bookingsLink = nav.getByRole('link', { name: touch ? 'Bookings' : 'My bookings', exact: true });
  await expect(bookingsLink).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Profile', exact: true })).toBeVisible();
  await expect(nav).toHaveCSS('position', touch ? 'fixed' : 'static');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.splash')).toHaveCount(0);
  await page.goto('/#/register');
  await register(page);
  await expect(bookingsLink).toBeVisible();
  if (testInfo.project.name === 'tablet') {
    await expect(nav.getByRole('link')).toHaveCount(4);
    const target = await bookingsLink.boundingBox();
    expect(target?.width).toBeGreaterThan(page.viewportSize()!.width * .23);
    expect(target?.height).toBeGreaterThanOrEqual(64);
  }
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(bookingsLink).toHaveCount(0);
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'My bookings' })).toHaveCount(0);
});

test('shows featured cafés on Home and opens each footer information page', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Popular cafés' })).toBeVisible();
  await expect(page.locator('.venue-card')).toHaveCount(6);
  await page.getByRole('link', { name: 'See all cafés' }).click();
  await expect(page.locator('.venue-card')).toHaveCount(9);
  await page.getByRole('searchbox', { name: 'Search cafés' }).fill('Garden');
  await expect(page.getByRole('link', { name: 'View The Garden' })).toBeVisible();
  await expect(page.locator('.venue-card')).toHaveCount(1);
  for (const name of ['Privacy policy', 'Terms of use', 'Help']) {
    await page.getByRole('contentinfo').getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByText('This page is being prepared for the Earlyvo launch.')).toBeVisible();
  }
  if (testInfo.project.name === 'mobile') {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto('/#/explore');
    await expect(page.locator('.venue-card')).toHaveCount(9);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  }
});

test('browses as a guest, registers with the selected slot and cancels a booking', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Book early,\s*pay less\./);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.getByRole('link', { name: 'Explore cafés', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search cafés' });
  await search.fill('unknown');
  await expect(page.getByRole('status')).toContainText('No cafés found');
  await search.fill('');
  await page.getByRole('button', { name: 'Desserts' }).click();
  await expect(page.getByRole('link', { name: 'View Juniper Coffee' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'View Crumb & Cream' })).toBeVisible();
  await page.getByRole('button', { name: 'All cafés' }).click();
  await search.fill('Juniper');
  await page.getByRole('link', { name: 'View Juniper Coffee' }).click();
  await page.getByLabel('Visit date').selectOption({ index: 1 });
  const date = await page.getByLabel('Visit date').inputValue();
  await page.getByRole('button', { name: /10:30 15% off 2 tables left/ }).click();
  await page.getByRole('link', { name: 'Book a table' }).click();
  await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible();
  await expect(page.getByText('Continue to your table at Juniper Coffee at 10:30.')).toBeVisible();
  await expect(page.getByLabel('Number of guests')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Create an account', exact: true }).click();
  await register(page);
  await expect(page).toHaveURL(new RegExp(`/book/juniper/10:30/${date}$`));
  await expect(page.getByRole('heading', { name: 'Book a table' })).toBeVisible();
  await expect(page.locator('.dates .choice').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '10:30 15% off' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Number of guests').selectOption('3');
  await page.getByLabel('Your name').fill('Demo Guest');
  await page.getByLabel('Phone number').fill('123');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('alert')).toContainText('7 to 15 digits');
  await page.getByLabel('Phone number').fill('+996 555 000 000');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('heading', { name: 'Booking confirmed!' })).toBeVisible();
  await expect(page.getByText('3 guests', { exact: true })).toBeVisible();
  await expect(page.getByText('15% off', { exact: true })).toBeVisible();
  await expect(page.getByText(/Pay at the venue/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Booking confirmed!' })).toBeVisible();
  const stored = await page.evaluate(() => sessionStorage.getItem('earlyvo-demo-bookings'));
  expect(stored).not.toContain('Demo Guest');
  expect(stored).not.toContain('+996 555 000 000');
  await page.getByRole('link', { name: 'View my bookings' }).click();
  await expect(page.getByRole('region', { name: 'Booking calendar' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await expect(page.getByText(/^Cancelled ·/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
  await page.goto('/#/cafe/juniper');
  await page.getByLabel('Visit date').selectOption(date);
  await expect(page.getByRole('button', { name: /10:30 15% off 2 tables left/ })).toBeVisible();
});

test('moves between past and upcoming visits and opens their details in the calendar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T12:00:00Z'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/register');
  await register(page);
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('earlyvo-demo-bookings', JSON.stringify([
    { id: 'OLD-1', accountEmail: 'guest@example.com', venueId: 'juniper', date: '2026-12-06', time: '09:30', guests: 2, discount: 20, status: 'confirmed' },
    { id: 'OLD-2', accountEmail: 'guest@example.com', venueId: 'sierra', date: '2026-12-06', time: '11:00', guests: 3, discount: 5, status: 'cancelled' },
  ])));
  await page.reload();
  await page.goto('/#/cafe/garden');
  await page.getByLabel('Visit date').selectOption('2027-01-03');
  await page.getByRole('link', { name: 'Book a table' }).click();
  await expect(page.getByLabel('Choose another date')).toHaveValue('2027-01-03');
  await page.getByLabel('Phone number').fill('+996 555 000 000');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await page.getByRole('link', { name: 'View my bookings' }).click();
  const calendar = page.getByRole('region', { name: 'Booking calendar' });
  const detail = page.getByRole('article');
  const calendarUrl = page.url();
  await expect(calendar.getByRole('heading', { name: 'January 2027' })).toBeVisible();
  await calendar.getByRole('button', { name: /January 3, 2027, 1 booking/ }).click();
  await expect(detail).toContainText('The Garden');
  await expect(detail).toContainText('32 Aaly Tokombaev Street');
  await expect(detail).toContainText('09:30');
  await expect(detail).toContainText('30% off');
  await expect(detail).toContainText('Booked on Dec 20, 2026');
  await calendar.getByRole('button', { name: 'Previous month' }).click();
  await expect(calendar.getByRole('heading', { name: 'December 2026' })).toBeVisible();
  await calendar.getByRole('button', { name: /December 6, 2026, 2 bookings/ }).click();
  await expect(detail).toContainText('Juniper Coffee');
  await expect(detail.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
  await page.getByRole('button', { name: '11:00 · Sierra Coffee' }).click();
  await expect(detail).toContainText('Sierra Coffee');
  await expect(detail).toContainText('Cancelled');
  await expect(page).toHaveURL(calendarUrl);
  await calendar.getByRole('button', { name: 'Next month' }).click();
  await expect(detail).toContainText('The Garden');
});

test('saves personal details and reuses them in the booking form', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/register');
  await register(page);
  await expect(page.getByRole('heading', { name: 'Payment methods' })).toBeVisible();
  await expect(page.getByText(/No saved payment methods/)).toBeVisible();
  await expect(page.getByLabel('Email address')).toHaveValue('guest@example.com');
  await expect(page.getByLabel('Email address')).not.toBeEditable();
  await expect(page.getByLabel('First name')).toHaveValue('Demo');
  await expect(page.getByLabel('Last name')).toHaveValue('Guest');
  await page.getByLabel('First name').fill('Aida');
  await page.getByLabel('Last name').fill('Demo');
  await page.getByLabel('Phone number').fill('abc1234567');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('alert')).toContainText('7 to 15 digits');
  await page.getByLabel('Phone number').fill('+996 555 000 099');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toHaveText('Profile saved.');
  await page.reload();
  await expect(page.getByLabel('First name')).toHaveValue('Aida');
  await expect(page.getByLabel('Last name')).toHaveValue('Demo');
  await expect(page.getByLabel('Phone number')).toHaveValue('+996 555 000 099');
  await page.goto('/#/book/juniper/09:30');
  await expect(page.getByLabel('Your name')).toHaveValue('Aida Demo');
  await expect(page.getByLabel('Phone number')).toHaveValue('+996 555 000 099');
});

test('checks demo sign-in, protects bookings and prevents a repeat booking', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const bookUrl = '/#/book/juniper/09:30';
  await page.goto('/#/register');
  await register(page);
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
  await page.goto(bookUrl);
  await page.getByLabel('Your name').fill('Demo Guest');
  await page.getByLabel('Phone number').fill('+996 555 000 000');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('heading', { name: 'Booking confirmed!' })).toBeVisible();
  const confirmationUrl = page.url();
  await page.goto('/#/cafe/juniper');
  await expect(page.getByRole('button', { name: /09:30 20% off 2 tables left/ })).toBeVisible();
  const profileLink = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Profile', exact: true });
  await profileLink.click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.goto(confirmationUrl);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Create an account', exact: true }).click();
  await register(page, 'Other Guest', 'other@example.com');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await profileLink.click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email address').fill('guest@example.com');
  await page.getByLabel('Password', { exact: true }).fill('incorrect-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('email or password is incorrect');
  await page.getByLabel('Password', { exact: true }).fill('Earlyvo-Test-42');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
  const stored = await page.evaluate(() => sessionStorage.getItem('earlyvo-demo-accounts'));
  expect(stored).not.toContain('Earlyvo-Test-42');
  await page.goto(bookUrl);
  await page.getByLabel('Your name').fill('Demo Guest');
  await page.getByLabel('Phone number').fill('+996 555 000 000');
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('alert')).toContainText('You already booked this time');
  await page.getByRole('button', { name: '11:00 10% off' }).click();
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('heading', { name: 'Booking confirmed!' })).toBeVisible();
  await page.goto('/#/cafe/juniper');
  await expect(page.getByRole('button', { name: /11:00 10% off Sold out/ })).toBeDisabled();
  await page.goto('/#/book/juniper/11:00');
  await expect(page.getByRole('button', { name: 'Confirm booking' })).toBeDisabled();
});
