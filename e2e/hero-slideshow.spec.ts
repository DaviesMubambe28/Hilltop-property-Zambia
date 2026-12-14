import { expect, test } from '@playwright/test';

test.describe('Homepage cinematic hero', () => {
  test('presents editorial images, the brand promise and working search controls', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('.ht-hero');
    await expect(hero.getByRole('heading', { level: 1, name: /Find your place in Zambia/i })).toBeVisible();
    await expect(hero.getByText('Your Comfort Is Our Priority.')).toBeVisible();
    await expect(hero.locator('picture img').first()).toHaveAttribute('fetchpriority', 'high');
    await expect(hero.locator('picture img').first()).toHaveJSProperty('complete', true);
    await expect(hero.locator('.hero-slide')).toHaveCount(3);
    await expect(hero.locator('.hero-slide.is-active')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Search properties' })).toBeVisible();
  });

  test('selects the responsive hero source for the active viewport', async ({ page }, testInfo) => {
    await page.goto('/');
    const currentSource = await page.locator('.ht-hero picture img').first().evaluate((image: HTMLImageElement) => image.currentSrc);
    if (testInfo.project.name === 'mobile') expect(currentSource).toContain('family-home-mobile.webp');
    else expect(currentSource).toContain('family-home.webp');
  });

  test('remains readable when reduced motion is requested', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const hero = page.locator('.ht-hero');
    await expect(hero).toBeVisible();
    await expect(hero.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(hero.locator('.hero-slide').first()).toHaveCSS('transition-duration', /^(0s|1e-05s)$/);
  });

  test('keeps the primary journey available when the editorial image cannot load', async ({ page }) => {
    await page.route('**/assets/hero/family-home*.webp', route => route.abort());
    await page.goto('/');
    await expect(page.locator('.ht-hero').getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'City or neighbourhood' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Search properties' })).toBeVisible();
  });
});
