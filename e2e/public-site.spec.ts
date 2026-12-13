import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';

test('dedicated public journeys load and expose working forms', async ({ page }) => {
  await page.goto('/properties.html?listing=rent');
  await expect(page.getByRole('heading', { level: 1, name: /Properties to rent in Zambia/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'To rent', exact: true })).toHaveAttribute('aria-selected', 'true');
  const banner = page.locator('.catalogue-hero');
  await expect(banner.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(banner.locator('.container > p:not(.eyebrow):not(.catalogue-hero-disclosure)')).toBeVisible();
  await expect(banner.locator('.catalogue-hero-disclosure')).toContainText('Not a current listing');
  await expect(banner).toHaveCSS('background-image', /selected-02-apartments\.jpg/);

  await page.goto('/sell.html');
  await expect(page.getByRole('heading', { name: 'Move forward with a considered valuation.' })).toBeVisible();
  await expect(page.locator('form[data-public-enquiry="valuation"]')).toBeVisible();

  await page.goto('/contact.html');
  await expect(page.getByRole('heading', { name: 'Local advice. Clear next steps.' })).toBeVisible();
  await expect(page.locator('form[data-public-enquiry="general"]')).toBeVisible();
});

test('homepage category cards and hero preserve responsive layout', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find your place in Zambia.');
  const categoryRegion = page.getByRole('region', { name: 'A property journey shaped around you.' });
  const cards = categoryRegion.locator('a.property-type-card');
  await expect(cards).toHaveCount(6);
  await categoryRegion.scrollIntoViewIfNeeded();
  await expect.poll(() => cards.locator('img').evaluateAll(images => images.every(image => {
    const photo = image as HTMLImageElement;
    return photo.complete && photo.naturalWidth > 0 && photo.naturalHeight > 0;
  }))).toBe(true);
  if (testInfo.project.name === 'desktop') {
    const positions = await cards.evaluateAll((elements) => elements.map((element) => {
      const box = element.getBoundingClientRect();
      return { x: Math.round(box.x), y: Math.round(box.y) };
    }));
    expect(new Set(positions.map((position) => position?.x)).size).toBeGreaterThan(1);
  } else {
    const boxes = await cards.evaluateAll((elements) => elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    }));
    expect(boxes.every(box => box.width >= 120 && box.height >= 220)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});

test('capture final correction screenshots', async ({ page }, testInfo) => {
  const output = `docs/screenshots/final-corrections/${testInfo.project.name}`;
  mkdirSync(output, { recursive: true });

  await page.goto('/');
  await page.screenshot({
    path: `${output}/${testInfo.project.name === 'mobile' ? 'header-mobile' : 'header-desktop'}.png`,
    fullPage: false,
  });
  if (testInfo.project.name === 'mobile') {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.screenshot({ path: `${output}/header-mobile-open.png`, fullPage: false });
  }
  await page.goto('/');
  await page.locator('.ht-hero').screenshot({ path: `${output}/hero.png` });
  await page.locator('#property-types').screenshot({ path: `${output}/property-categories.png` });

  await page.goto('/contact.html');
  await page.locator('form[data-public-enquiry="general"]').screenshot({ path: `${output}/contact-form.png` });
  await page.goto('/sell.html');
  await page.locator('form[data-public-enquiry="valuation"]').screenshot({ path: `${output}/valuation-form.png` });
});

test('about and comparison journeys provide clear recovery paths', async ({ page }) => {
  await page.goto('/about.html');
  await expect(page.getByRole('heading', { name: /Real estate.*Built around you/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Explore properties/ })).toHaveAttribute('href', '/properties.html');

  await page.goto('/compare.html');
  await expect(page.getByRole('heading', { name: 'Comparison is temporarily unavailable.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Browse properties' })).toHaveAttribute('href', '/properties.html');
});

test('major public pages have no horizontal overflow or broken internal destinations', async ({ page, request }) => {
  const paths = ['/', '/properties.html', '/sell.html', '/about.html', '/contact.html', '/compare.html', '/property/example-listing'];
  const destinations = new Set<string>();
  for (const path of paths) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${path} should not overflow horizontally`).toBeLessThanOrEqual(1);
    const hrefs = await page.locator('a[href]').evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    hrefs.filter((href) => href.startsWith('/') && !href.startsWith('//')).forEach((href) => destinations.add(href.split('#')[0]));
  }
  for (const destination of destinations) {
    const response = await request.get(destination);
    expect(response.status(), `${destination} should resolve`).toBeLessThan(400);
  }
});

test('customer and staff portals fail safely without deployment credentials', async ({ page }) => {
  await page.goto('/account.html');
  await expect(page.getByRole('heading', { name: 'Account services are not connected.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);

  await page.goto('/admin.html');
  await expect(page.getByRole('heading', { name: 'Connect the staff workspace.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
});

test('public site remains usable without deployment credentials', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Find your place');
  await expect(page.getByText('Properties are temporarily unavailable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry properties' })).toBeVisible();
  await expect(page.locator('main')).toBeVisible();
  expect(errors).toEqual([]);
});

test('dedicated authentication pages fail safely without credentials', async ({ page }) => {
  for (const [path,heading] of [['/sign-in.html','Welcome back.'],['/sign-up.html','Create your account.'],['/forgot-password.html','Reset your password.'],['/reset-password.html','Choose a new password.'],['/sign-out.html','Sign out?']] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading',{name:heading})).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Account services are not connected');
  }
});

test('public support widgets are accessible and configuration-aware', async ({ page }) => {
  await page.goto('/properties.html');
  const launcher=page.getByRole('button',{name:'Open Hilltop Property Assistant'});
  const whatsapp=page.getByRole('link',{name:'Chat with Hilltop on WhatsApp'});
  if (await whatsapp.count()) {
    await expect(whatsapp).toBeVisible();
    await expect(whatsapp).toHaveAttribute('href', /^https:\/\/wa\.me\/\d+/);
  }
  await expect(launcher.locator('svg[aria-hidden="true"]')).toBeVisible();
  await launcher.click();
  await expect(page.getByRole('dialog',{name:'Hilltop Property Assistant'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Find a rental'})).toHaveAttribute('href','/properties.html?listing=rent');
  await page.getByRole('button',{name:'Close property assistant'}).click();
  await expect(launcher).toBeFocused();
});

test('mobile navigation is keyboard and touch operable', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', 'mobile navigation only');
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Open menu' });
  await menu.click();
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Buy', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeHidden();
});

test('calculator produces a repayment estimate', async ({ page }) => {
  await page.goto('/');
  await page.locator('#property-tools [data-tool="mortgage"]').click();
  await page.getByRole('button', { name: 'Calculate estimate' }).click();
  await expect(page.locator('#calculator-result')).toContainText('Monthly repayment');
});

test('financial tools use distinct inputs and calculations', async ({ page }) => {
  await page.goto('/');
  await page.locator('#property-tools [data-tool="rental"]').click();
  await page.getByLabel('Purchase price (K)').fill('1200000');
  await page.getByLabel('Monthly rental income (K)').fill('12000');
  await page.getByLabel('Annual expenses (K)').fill('24000');
  await page.getByRole('button', { name: 'Calculate estimate' }).click();
  await expect(page.locator('#calculator-result')).toContainText('Gross yield: 12.00%');
  await expect(page.locator('#calculator-result')).toContainText('Net yield: 10.00%');
});

test('calculator rejects a deposit greater than the property price', async ({ page }) => {
  await page.goto('/');
  await page.locator('#property-tools [data-tool="mortgage"]').click();
  await page.locator('#property-price').fill('100000');
  await page.locator('#deposit').fill('100001');
  await page.getByRole('button', { name: 'Calculate estimate' }).click();
  await expect(page.locator('#calculator-result')).toContainText('Deposit must be less than the property price');
});

test('property alerts are not offered when live search persistence is unavailable', async ({ page }) => {
  await page.goto('/properties.html');
  const saveSearch=page.getByRole('button',{name:'Save search & enable alerts'});
  await expect(page.getByRole('heading', { name: 'Property search is temporarily unavailable' })).toBeVisible();
  await expect(saveSearch).toBeHidden();
  await expect(page.locator('#search-alert-dialog')).toHaveCount(0);
});

test('advanced search state is shareable and restored by browser navigation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('region', { name: 'Find a property' }).getByRole('tab', { name: 'Rent', exact: true }).click();
  await expect(page).toHaveURL(/listing=rent/);
  await page.getByLabel('City or neighbourhood').fill('family home');
  const homepageAdvanced = page.locator('button[aria-controls="advanced-search"]');
  const homepageAdvancedPanel = page.locator('#advanced-search');
  if (await homepageAdvancedPanel.isHidden()) await homepageAdvanced.click();
  await expect(homepageAdvancedPanel).toBeVisible();
  await page.locator('#search-bedrooms').selectOption('3');
  await page.getByLabel('Minimum price (ZMW)', { exact: true }).fill('2500');
  await page.getByLabel('Solar').check();
  const applyHomepageFilters = page.getByRole('button', { name: /Apply & find properties/ });
  if (await applyHomepageFilters.isVisible()) await applyHomepageFilters.click();
  else await page.getByRole('button', { name: 'Search properties' }).click();
  await expect(page).toHaveURL(/listing=rent/);
  await expect(page).toHaveURL(/q=family\+home/);
  await expect(page).toHaveURL(/amenities=solar/);
  await expect(page).toHaveURL(/minPrice=2500/);
  await expect(page).toHaveURL(/currency=ZMW/);

  const advanced = page.getByRole('button', { name: 'Filters', exact: true });
  if (await advanced.isVisible() && await page.locator('#advanced-search').isHidden()) await advanced.click();
  const resetFilters = page.getByRole('button', { name: 'Reset filters' });
  if (await resetFilters.isVisible()) {
    await resetFilters.click();
    await page.getByRole('button', { name: 'Apply filters' }).click();
  } else {
    await page.getByRole('button', { name: 'Clear filters' }).click();
  }
  await expect(page).not.toHaveURL(/q=family/);
  expect(await page.locator('input[name="amenity"][value="solar"]').evaluateAll(fields => fields.every(field => !(field as HTMLInputElement).checked))).toBe(true);
  await expect(page.getByLabel('Minimum price (selected currency)', { exact: true })).toHaveValue('');
  await page.goBack();
  await expect(page.getByLabel('Keywords')).toHaveValue('family home');
  await expect(page.locator('#primary-bedrooms')).toHaveValue('3');
  await expect(page.getByLabel('Minimum price (selected currency)', { exact: true })).toHaveValue('2500');
  await expect(page.locator('input[name="amenity"][value="solar"]').first()).toBeChecked();
});

test('friendly property URLs load the dedicated property page', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/property/example-listing');
  await expect(page.getByRole('heading', { name: 'Property service unavailable' })).toBeVisible();
  await expect(page).toHaveURL(/\/property\/example-listing/);
  expect(errors).toEqual([]);
});

test('development property preview provides an accessible gallery and conversion actions', async ({ page }, testInfo) => {
  await page.goto('/property/demo-kabulonga-family-house?preview=demo');
  await expect(page.locator('.demo-notice')).toContainText('not public inventory');
  await expect(page.getByRole('heading', { name: '[DEMO] Kabulonga family house' })).toBeVisible();

  const gallery = page.locator('.property-gallery');
  const total = Number(await gallery.getAttribute('data-gallery-total'));
  expect(total).toBeGreaterThan(0);
  const galleryOpen = page.getByRole('button', { name: /View all photos/ });
  await galleryOpen.click();
  const lightbox = page.getByRole('dialog', { name: 'Property image gallery' });
  await expect(lightbox).toBeVisible();
  await expect(page.locator('#gallery-lightbox-caption')).toContainText(`Image 1 of ${total}`);
  if (total > 1) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#gallery-lightbox-caption')).toContainText(`Image 2 of ${total}`);
  }
  await page.getByRole('button', { name: 'Close image gallery' }).click();
  await expect(lightbox).toBeHidden();
  await expect(galleryOpen).toBeFocused();

  if (testInfo.project.name === 'mobile') {
    await expect(page.getByRole('button', { name: 'Request viewing' }).last()).toBeVisible();
    await expect(page.locator('.mobile-enquiry-bar a').first()).toHaveAttribute('href', /^(?:tel:|\/contact\.html)/);
  }
});

test('development catalogue supports populated filtering and comparison without claiming persistence', async ({ page }) => {
  await page.goto('/properties.html?preview=demo&listing=sale');
  await expect(page.locator('#catalogue-summary')).toContainText('3 demonstration properties');
  await expect(page.locator('.property-card')).toHaveCount(3);

  const keywords = page.getByLabel('Keywords');
  if (await keywords.isHidden()) await page.getByRole('button', { name: 'Filters', exact: true }).click();
  await keywords.fill('Kabulonga');
  const applyFilters = page.getByRole('button', { name: 'Apply filters' });
  if (await applyFilters.isVisible()) await applyFilters.click();
  else await page.getByRole('button', { name: 'Find properties' }).click();
  await expect(page).toHaveURL(/preview=demo/);
  await expect(page.locator('.property-card')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: '[DEMO] Kabulonga family house' })).toBeVisible();

  await page.getByRole('button', { name: 'Remove Keywords: Kabulonga' }).click();
  await expect(page.locator('.property-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Compare', exact: true }).nth(0).click();
  await page.getByRole('button', { name: 'Compare', exact: true }).nth(1).click();
  const comparison = page.getByRole('link', { name: /Compare selected properties \(2\/4\)/ });
  await expect(comparison).toHaveAttribute('href', /preview=demo/);
  await comparison.click();
  await expect(page.locator('.demo-notice')).toContainText('synthetic properties');
  await expect(page.locator('.comparison-table thead th')).toHaveCount(3);
});

test('comparison page fails safely without deployment credentials', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/compare.html?properties=one,two');
  await expect(page.getByRole('heading', { name: 'Comparison is temporarily unavailable.' })).toBeVisible();
  expect(errors).toEqual([]);
});
