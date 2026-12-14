import { expect, test } from '@playwright/test';

test('catalogue photograph and chat launcher remain usable', async ({ page }) => {
  await page.goto('/properties.html');
  const banner = page.locator('.catalogue-hero');
  await expect(banner.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(banner.locator('p:not(.eyebrow)').first()).toBeVisible();
  await expect(banner).toHaveCSS('background-image', /url\(/);
  await expect(banner.getByRole('heading', { level: 1 })).toHaveCSS('color', 'rgb(255, 255, 255)');
  const imageLoaded = await banner.evaluate(async (el) => {
    const url = getComputedStyle(el).backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
    if (!url) return false;
    const img = new Image();
    img.src = url;
    try { await img.decode(); return img.naturalWidth > 0; } catch { return false; }
  });
  expect(imageLoaded).toBe(true);
  const launcher = page.getByRole('button', { name: 'Open Hilltop Property Assistant' });
  const whatsapp = page.getByRole('link', { name: 'Chat with Hilltop on WhatsApp' });
  if (await whatsapp.count()) {
    await expect(whatsapp).toBeVisible();
  }
  await expect(launcher.locator('svg[aria-hidden="true"]')).toBeVisible();
  await launcher.click();
  await expect(page.getByRole('dialog', { name: 'Hilltop Property Assistant' })).toBeVisible();
  await page.getByRole('button', { name: 'Close property assistant' }).click();
  await expect(launcher).toHaveAttribute('aria-expanded', 'false');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
