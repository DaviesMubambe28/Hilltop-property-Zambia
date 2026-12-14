import { expect, test } from '@playwright/test';

test('autoplays when visible, pauses offscreen, and honors manual pause', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('#investment-showcase');
  const video = section.locator('video');
  const control = section.getByRole('button', { name: 'Pause investment video' });
  await section.scrollIntoViewIfNeeded();
  await expect.poll(() => video.evaluate(element => !element.paused && element.currentTime > 0)).toBe(true);
  await expect(video).toHaveJSProperty('muted', true);
  await expect(video).toHaveJSProperty('loop', true);
  await expect(video).toHaveJSProperty('playsInline', true);
  await control.focus();
  await page.keyboard.press('Enter');
  await expect(video).toHaveJSProperty('paused', true);
  await page.locator('footer.hilltop-footer').scrollIntoViewIfNeeded();
  await section.scrollIntoViewIfNeeded();
  await expect(video).toHaveJSProperty('paused', true);
  await section.getByRole('button', { name: 'Play investment video' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => video.evaluate(element => !element.paused && element.currentTime > 0)).toBe(true);
  await page.locator('footer.hilltop-footer').scrollIntoViewIfNeeded();
  await expect(video).toHaveJSProperty('paused', true);
  await section.scrollIntoViewIfNeeded();
  await expect.poll(() => video.evaluate(element => !element.paused && element.currentTime > 0)).toBe(true);
});

test('keeps the poster under reduced motion until manually started', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const section = page.locator('#investment-showcase');
  const video = section.locator('video');
  await section.scrollIntoViewIfNeeded();
  await expect(video).toHaveJSProperty('paused', true);
  await expect(section).not.toHaveClass(/is-video-ready/);
  await section.getByRole('button', { name: 'Play investment video' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => video.evaluate(element => !element.paused && element.currentTime > 0)).toBe(true);
});

test('uses the responsive source and retains the poster after a loading failure', async ({ page }, testInfo) => {
  await page.route('**/assets/investment/*.mp4', route => route.abort());
  await page.goto('/');
  const section = page.locator('#investment-showcase');
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator('.investment-showcase-playback')).toBeDisabled();
  await expect(section).not.toHaveClass(/is-video-ready/);
  const source = await section.locator('source[type="video/mp4"]').getAttribute('src');
  expect(source).toContain(testInfo.project.name === 'mobile' ? '-mobile.mp4' : 'zambia.mp4');
});

test('keeps the poster during a slow video response, then starts playback', async ({ page }) => {
  await page.route('**/assets/investment/*.mp4', async route => {
    await new Promise(resolve => setTimeout(resolve, 1200));
    await route.continue();
  });
  await page.goto('/');
  const section = page.locator('#investment-showcase');
  await section.scrollIntoViewIfNeeded();
  await expect(section).not.toHaveClass(/is-video-ready/);
  await expect.poll(() => section.locator('video').evaluate(
    element => !element.paused && element.currentTime > 0
  ), { timeout: 20000 }).toBe(true);
  await expect(section).toHaveClass(/is-video-ready/);
});

test('does not retry endlessly when the browser blocks autoplay', async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    Object.defineProperty(window, 'investmentPlayAttempts', { value: 0, writable: true });
    HTMLMediaElement.prototype.play = function () {
      if (this.classList.contains('investment-showcase-video')) {
        (window as Window & { investmentPlayAttempts: number }).investmentPlayAttempts++;
        return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
      }
      return play.call(this);
    };
  });
  await page.goto('/');
  const section = page.locator('#investment-showcase');
  await section.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(
    () => (window as Window & { investmentPlayAttempts: number }).investmentPlayAttempts
  )).toBe(1);
  await page.locator('footer.hilltop-footer').scrollIntoViewIfNeeded();
  await section.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  expect(await page.evaluate(
    () => (window as Window & { investmentPlayAttempts: number }).investmentPlayAttempts
  )).toBe(1);
  await expect(section).not.toHaveClass(/is-video-ready/);
});

test('swaps desktop and mobile sources when crossing the breakpoint', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const section = page.locator('#investment-showcase');
  const source = section.locator('source[type="video/mp4"]');
  await section.scrollIntoViewIfNeeded();
  await expect(source).toHaveAttribute('src', /hilltop-invest-in-zambia\.mp4$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await section.scrollIntoViewIfNeeded();
  await expect(source).toHaveAttribute('src', /hilltop-invest-in-zambia-mobile\.mp4$/);
  await expect.poll(() => section.locator('video').evaluate(element => !element.paused && element.currentTime > 0)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await section.scrollIntoViewIfNeeded();
  await expect(source).toHaveAttribute('src', /hilltop-invest-in-zambia\.mp4$/);
});
