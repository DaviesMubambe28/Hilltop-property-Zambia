import { expect, test } from '@playwright/test';

test.describe('Public authentication navigation', () => {
  const publicPages = [
    '/',
    '/properties.html',
    '/about.html',
    '/contact.html',
    '/sell.html',
    '/resources.html',
    '/compare.html',
  ];

  test('desktop and mobile place customer sign-in in the footer', async ({ page }, testInfo) => {
    await page.goto('/');
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: 'Open menu' }).click();
      await expect(page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Sign in' })).toHaveCount(0);
    }
    await expect(page.locator('.hilltop-header [data-account-entry]')).toHaveCount(0);
    await expect(page.locator('.hilltop-footer [data-account-entry]')).toHaveText(/Sign in/);
  });

  for (const path of publicPages) {
    test(`provides account entry on ${path}`, async ({ page }, testInfo) => {
      await page.goto(path);
      if (testInfo.project.name === 'mobile') await page.getByRole('button', { name: 'Open menu' }).click();
      const entry = page.locator('a[data-account-entry]:visible');
      await expect(entry).toBeVisible();

      const href = await entry.getAttribute('href');
      const url = new URL(href!, page.url());
      expect(url.pathname).toBe('/sign-in.html');
      expect(url.searchParams.get('returnTo')).toBe('/account.html');
    });
  }

  test('direct reset access does not unlock password update', async ({ page }) => {
    await page.goto('/reset-password.html');
    await expect(page.locator('[data-auth-form]')).toBeHidden();
    await expect(page.locator('[role="status"]')).toContainText(/invalid|expired|account recovery|account services/i);
  });

  test('authentication navigation is meaningful without JavaScript', async ({ browser }, testInfo) => {
    const context = await browser.newContext({
      baseURL: String(testInfo.project.use.baseURL),
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await page.goto('/properties.html');
    const entry = page.locator('.hilltop-footer a[data-account-entry]');
    await expect(entry).toBeVisible();
    await expect(entry).toHaveAttribute('href', /^\/sign-in\.html(?:\?|$)/);
    await context.close();
  });

  test('desktop authentication pages load the official logo and slideshow progressively', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const path of ['/sign-in.html', '/sign-up.html']) {
      await page.goto(path);
      await expect(page.locator('.auth-official-brand img')).toBeVisible();
      await expect(page.locator('[data-auth-photo]').first()).toHaveCount(1);
      await expect(page.locator('.auth-photo-slide.is-active')).toHaveCount(1);
      await expect(page.locator('[data-auth-slide-indicators] .auth-slide-indicator')).toHaveCount(5);
      expect(await page.locator('.auth-photo-slide').count()).toBeLessThan(5);
    }
  });

  test('mobile authentication pages hide the slideshow and load no slideshow image', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let slideshowRequests = 0;
    await page.route('**/assets/hero*.webp', async (route) => {
      slideshowRequests++;
      await route.abort();
    });
    await page.goto('/sign-in.html');
    await expect(page.locator('.auth-editorial')).toBeHidden();
    await expect(page.locator('.auth-card')).toBeVisible();
    expect(slideshowRequests).toBe(0);
  });
});
