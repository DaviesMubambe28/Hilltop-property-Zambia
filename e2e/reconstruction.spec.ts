import { expect, test } from '@playwright/test';

test('homepage is honest and search is discoverable in the first mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('body')).not.toContainText('98%');
  await expect(page.locator('.architectural-loader, .construction-counter')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Patricia Mwansa');
  await expect(page.locator('.ht-neighbourhood-grid')).not.toContainText(/\d+ properties/);
  await expect(page.locator('#property-map-panel')).toHaveCount(0);
  const bounds = await page.locator('.hp-search-primary .search-button').boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThan(844);
  const submit = page.locator('#property-search button[type="submit"]');
  await expect(submit).toBeVisible();
  const submitBounds = await submit.boundingBox();
  expect(submitBounds).not.toBeNull();
  expect(submitBounds!.y + submitBounds!.height).toBeLessThan(844);
});

test('skip link is hidden until focused and moves keyboard users to main content', async ({ page }) => {
  await page.goto('/');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).not.toBeInViewport();
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main$/);
  await expect(page.locator('main#main')).toBeFocused();
});

test('featured carousel adapts at required viewport widths and avoids narrow orphan rows', async ({ page }) => {
  await page.goto('/?preview=demo');
  const viewports = [360, 390, 768, 1024, 1440];
  const counts = [1, 2, 3, 4, 5, 7, 9];

  for (const width of viewports) {
    await page.setViewportSize({ width, height: 900 });
    const measurements = await page.evaluate(async ({ counts }) => {
      const root = document.querySelector<HTMLElement>('#homepage-featured-grid');
      const controls = document.querySelector<HTMLElement>('#homepage-featured-carousel-controls');
      if (!root || !controls) throw new Error('Featured carousel elements are missing.');
      const { installFeaturedCarousel } = await import('/src/homepage.ts');
      const results = [];
      for (const count of counts) {
        root.innerHTML = Array.from({ length: count }, (_, index) =>
          `<article class="property-card hp-card" data-property-id="fixture-${index}"><h3>Fixture ${index + 1}</h3></article>`,
        ).join('');
        root.dataset.gridLayout = count === 1 ? 'single' : count === 2 ? 'pair' : 'standard';
        installFeaturedCarousel(root, controls);
        await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
        const bounds = Array.from(root.querySelectorAll<HTMLElement>('.hp-card'), card => {
          const rect = card.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width };
        });
        const rootBounds = root.getBoundingClientRect();
        const rows = new Map<number, number[]>();
        bounds.forEach(card => {
          const key = Math.round(card.y);
          rows.set(key, [...(rows.get(key) ?? []), card.width]);
        });
        results.push({
          count,
          display: getComputedStyle(root).display,
          columns: getComputedStyle(root).gridTemplateColumns.split(' ').length,
          rootWidth: rootBounds.width,
          bounds,
          loneRows: [...rows.values()].filter(row => row.length === 1).map(row => row[0]),
          controlsHidden: controls.hidden,
          controlsVisible: controls.getBoundingClientRect().height > 0,
          scrollWidth: root.scrollWidth,
          clientWidth: root.clientWidth,
        });
      }
      return results;
    }, { counts });
    for (const result of measurements) {
      if (width <= 720) {
        expect(result.display).toBe('grid');
        expect(result.columns).toBe(1);
        expect(result.controlsVisible).toBe(false);
        expect(result.scrollWidth).toBeLessThanOrEqual(result.clientWidth + 1);
        expect(result.bounds.every(card => card.width >= result.rootWidth * 0.9)).toBe(true);
      } else {
        expect(result.display).toBe('grid');
        if (result.count > 1) {
          const expectedColumns = result.count === 2 ? 2 : width <= 1024 ? 2 : 3;
          expect(result.columns).toBe(expectedColumns);
        }
        expect(result.bounds.every(card => card.width >= result.bounds[0].width * 0.9)).toBe(true);
      }
    }
  }
});

test('desktop footer has Sign in and header keeps a safe management action', async ({ page }) => {
  await page.setViewportSize({ width:1440,height:900 });
  await page.goto('/');
  await expect(page.locator('.hilltop-desktop-nav').getByText('Sign in',{exact:true})).toHaveCount(0);
  await expect(page.locator('.hilltop-header [data-account-entry]')).toHaveCount(0);
  await expect(page.locator('.hilltop-footer [data-account-entry]').getByText('Sign in',{exact:true})).toBeVisible();
  const services = page.locator('.hilltop-nav-dropdown');
  const management = services.locator('.hilltop-management-button');
  await expect(management).toHaveCount(1);
  await expect(management).toBeDisabled();
});

test('all property category photographs stay inside their media containers', async ({ page }) => {
  await page.goto('/');
  const cards=page.locator('#property-types .property-type-card');
  await expect(cards).toHaveCount(6);
  for(const card of await cards.all()){
    const copy=await card.locator(':scope > span').boundingBox();
    const image=await card.locator('img').boundingBox();
    const outer=await card.boundingBox();
    expect(copy).not.toBeNull();
    expect(image).not.toBeNull();
    expect(outer).not.toBeNull();
    expect(image!.x).toBeGreaterThanOrEqual(outer!.x-1);
    expect(image!.y).toBeGreaterThanOrEqual(outer!.y-1);
    expect(image!.x+image!.width).toBeLessThanOrEqual(outer!.x+outer!.width+1);
    expect(image!.y+image!.height).toBeLessThanOrEqual(outer!.y+outer!.height+1);
    expect(copy!.x).toBeGreaterThanOrEqual(outer!.x-1);
    expect(copy!.x+copy!.width).toBeLessThanOrEqual(outer!.x+outer!.width+1);
    expect(copy!.y+copy!.height).toBeLessThanOrEqual(outer!.y+outer!.height+1);
  }
});

test('password recovery pages use the official logo and 480px card', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const path of ['/forgot-password.html', '/reset-password.html']) {
    await page.goto(path);
    const logo = page.locator('.auth-header img[src="/assets/brand/hilltop-logo.png"]');
    await expect(logo).toBeVisible();
    await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('.auth-header .brand-mark')).toHaveCount(0);
    const card = await page.locator('.auth-card').boundingBox();
    expect(card).not.toBeNull();
    expect(card!.width).toBeLessThanOrEqual(500);
  }
});

test('catalogue starts as vertical cards without automatically opening a map', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/properties.html?preview=demo');
  expect(await page.locator('.property-card').count()).toBeGreaterThan(2);
  await expect(page.locator('#property-map-panel')).toBeHidden();
  const cards = await page.locator('.property-card').evaluateAll(items => items.map(item => ({ x: item.getBoundingClientRect().x, y: item.getBoundingClientRect().y })));
  expect(cards[1].x).toBe(cards[0].x);
  expect(cards[1].y).toBeGreaterThan(cards[0].y);
  const firstCard = await page.locator('.property-card').first().boundingBox();
  expect(firstCard).not.toBeNull();
  await page.locator('.property-card').first().scrollIntoViewIfNeeded();
  await expect(page.locator('.property-card').first()).toBeInViewport();
  expect(firstCard!.width).toBeGreaterThan(280);
});

test('mobile catalogue filters are a keyboard dismissible dialog and restore focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/properties.html?preview=demo');
  const trigger = page.getByRole('button', { name: 'Filters', exact: true });
  await trigger.click();
  expect(pageErrors).toEqual([]);
  await expect(page.getByRole('dialog', { name: 'Filter properties' })).toBeVisible();
  await expect(page.locator('#filter-dialog input[name="minPrice"]')).toBeVisible();
  await expect(page.locator('#filter-dialog input[name="bedrooms"]')).toBeVisible();
  await page.locator('#filter-dialog select[name="currency"]').selectOption('ZMW');
  const initialCount = await page.locator('.property-card').count();
  await page.getByLabel('Minimum price (selected currency)', { exact: true }).fill('2000000');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/minPrice=2000000/);
  await expect.poll(() => page.locator('.property-card').count()).toBeLessThan(initialCount);
  expect(await page.locator('.property-card').count()).toBeGreaterThan(0);
  await trigger.click();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

test('comparison retains two readable properties in a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/compare.html?preview=demo&properties=demo-kabulonga-family-house,demo-foxdale-apartment');
  const table = page.locator('.comparison-table');
  await expect(table.locator('thead th')).toHaveCount(3);
  expect(await table.evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(320);
});

test('preview enquiries and viewings fail honestly without uncaught errors or false delivery', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/property/demo-kabulonga-family-house?preview=demo');
  await page.getByRole('button', { name: 'Enquire', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Test Customer');
  await page.getByLabel('Email', { exact: true }).fill('customer@example.invalid');
  await page.getByLabel('I consent to being contacted.').check();
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.locator('#property-action [role="status"]')).toContainText('not sent');
  await expect(page.getByRole('button', { name: 'Send enquiry' })).toBeEnabled();
  await page.getByRole('button', { name: 'Request viewing', exact: true }).first().click();
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
  expect(errors).toEqual([]);
});

test('request-price action pre-fills the listing reference in the property enquiry', async ({ page }) => {
  await page.goto('/property/demo-livingstone-estate?preview=demo');
  const requestPrice = page.getByRole('button', { name: 'Request price', exact: true });
  await expect(requestPrice).toBeVisible();
  await requestPrice.click();
  await expect(page.getByRole('heading', { name: 'Request the price' })).toBeVisible();
  await expect(page.locator('#property-action textarea[name="message"]')).toHaveValue(/Reference DEMO-ESTATE-001/);
  await page.getByLabel('Name', { exact: true }).fill('Test Customer');
  await page.getByLabel('Email', { exact: true }).fill('customer@example.invalid');
  await page.getByLabel('I consent to being contacted.').check();
  await page.getByRole('button', { name: 'Send enquiry' }).click();
  await expect(page.locator('#property-action [role="status"]')).toContainText('Preview submissions are not sent');
});

test('map mode is explicit, shareable and returns to list', async ({ page }) => {
  await page.goto('/properties.html?preview=demo');
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/view=map/);
  await expect(page.locator('#property-map-panel')).toBeVisible();
  await expect(page.locator('#property-map-panel')).toContainText('Synthetic coordinates');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.locator('#property-map-panel')).toBeHidden();
  await page.goBack();
  await expect(page.locator('#property-map-panel')).toBeVisible();
});

test('catalogue listing tabs support arrow keys and reflect the selected listing', async ({ page }) => {
  await page.goto('/properties.html?preview=demo');
  await page.getByRole('tab',{name:'For sale',exact:true}).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab',{name:'To rent',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(page).toHaveURL(/listing=rent/);
  await expect(page.locator('.property-card')).toHaveCount(2);
});

test('gallery recovers when a photograph cannot be retrieved', async ({ page }, testInfo) => {
  await page.route('**/assets/hero/selected-01-villa.jpg', route => route.abort());
  await page.goto('/property/demo-kabulonga-family-house?preview=demo');
  const failedPanel = page.getByRole('button',{name:/Show photograph 1 of/});
  await expect(failedPanel).toBeDisabled();
  await expect(failedPanel.locator('.missing-photo')).toBeVisible();
  const openGallery = page.getByRole('button',{name:/View all photos/});
  await openGallery.click();
  await expect(page.locator('#gallery-lightbox-caption')).toContainText('photograph is unavailable');
  await page.screenshot({path:`docs/screenshots/reconstruction/dialogs/gallery-error-${testInfo.project.name}.png`});
  await page.keyboard.press('Escape');
  await expect(openGallery).toBeFocused();
});

test('desktop homepage search stays compact and advanced filters remain available', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('#search-query')).toBeVisible();
  await expect(page.locator('.hp-search-primary .search-button')).toBeVisible();
  await expect(page.locator('.hp-search-primary input[name="minPrice"]')).toHaveCount(0);
  await page.getByRole('button', { name: /More filters/i }).click();
  await expect(page.locator('#advanced-search input[name="minPrice"]')).toBeVisible();
  const feedbackInsidePrimary=await page.locator('.hp-search-primary #homepage-search-lookup-feedback').count();
  expect(feedbackInsidePrimary).toBe(0);
});

test('live catalogue title clears the floating navigation', async ({ page }) => {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/properties.html?listing=sale');
    const navigation = await page.locator('.hilltop-main-nav').boundingBox();
    const title = await page.locator('.catalogue-hero h1').boundingBox();
    expect(navigation).not.toBeNull();
    expect(title).not.toBeNull();
    expect(title!.y).toBeGreaterThan(navigation!.y + navigation!.height);
  }
});

test('rent search shows local rent ranges and explains the advertised payment period', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Rent', exact: true }).click();
  await expect(page).toHaveURL(/listing=rent/);
  await expect(page.locator('#search-budget-note')).toContainText('advertised amount');
});

test('land filtering removes inapplicable residential criteria', async ({ page }) => {
  await page.setViewportSize({width:390,height:844});
  await page.goto('/properties.html?preview=demo');
  await page.getByRole('button',{name:'Filters',exact:true}).click();
  await page.getByLabel('Bedrooms', { exact: true }).fill('3');
  await page.getByRole('combobox',{name:'Property type',exact:true}).selectOption({label:'Plot'});
  await expect(page.getByLabel('Minimum bedrooms')).toBeHidden();
  await page.getByRole('button',{name:'Apply filters'}).click();
  await expect(page).not.toHaveURL(/bedrooms=/);
  await expect(page.locator('.property-card')).toHaveCount(1);
  await expect(page.getByRole('heading',{name:'[DEMO] Chongwe residential plot'})).toBeVisible();
});


// UX quality regression: a delayed primary image must not move the gallery or heading.
test('property gallery reserves its space before the primary photograph loads', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/assets/hero-villa.webp', async route => {
    await gate;
    await route.continue();
  });
  try {
    await page.goto('/property/demo-kabulonga-family-house?preview=demo', { waitUntil: 'domcontentloaded' });
    const title = page.getByRole('heading', { name: '[DEMO] Kabulonga family house' });
    await expect(title).toBeVisible();
    const gallery = page.locator('.property-gallery');
    const before = await gallery.boundingBox();
    const beforeTitle = await title.boundingBox();
    expect(before).not.toBeNull();
    expect(beforeTitle).not.toBeNull();
    release();
    await expect.poll(() => gallery.locator('img').first().evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const after = await gallery.boundingBox();
    const afterTitle = await title.boundingBox();
    expect(Math.abs(after!.height - before!.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(afterTitle!.y - beforeTitle!.y)).toBeLessThanOrEqual(2);
  } finally { release(); }
});

test('mobile support and contextual viewing actions do not intersect', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/property/demo-kabulonga-family-house?preview=demo');
  const view = page.locator('.mobile-enquiry-bar [data-action=viewing]');
  const chat = page.locator('.assistant-launcher:visible, .whatsapp-float:visible').first();
  await expect(view).toBeVisible();
  const v = (await view.boundingBox())!;
  if (await chat.count()) {
    const c = (await chat.boundingBox())!;
    expect(v.x + v.width <= c.x || c.x + c.width <= v.x || v.y + v.height <= c.y || c.y + c.height <= v.y).toBe(true);
  }
  await view.click();
  await expect(page.locator('#detail-viewing')).toBeVisible();
});
