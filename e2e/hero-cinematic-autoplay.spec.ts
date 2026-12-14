import { expect, test } from '@playwright/test';

test('hero video autoplays muted and inline with a hidden control', async ({ page }) => {
  await page.goto('/');
  const hero = page.locator('.ht-hero');
  const video = hero.locator('.hero-background-video.is-visible');
  await expect.poll(() => video.evaluate(element => !element.paused && element.currentTime > 0)).toBe(true);
  await expect(video).toHaveJSProperty('muted', true);
  await expect(video).toHaveJSProperty('playsInline', true);
  await expect(video).toHaveAttribute('src', /assets\/hero\/hero-patio\.mp4/);
  const control = hero.locator('.hero-cinematic-toggle');
  await expect(control).toHaveCSS('clip-path', 'inset(50%)');
  await control.focus();
  await page.keyboard.press('Enter');
  await expect(video).toHaveJSProperty('paused', true);
  await page.keyboard.press('Enter');
  await expect.poll(() => hero.locator('.hero-background-video[data-clip-index="1"].is-visible').evaluate(
    element => !element.paused
  ), { timeout: 15000 }).toBe(true);
});
