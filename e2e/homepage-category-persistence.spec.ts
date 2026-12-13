import { expect, test } from '@playwright/test';

const cards = '.ht-category-mosaic-grid .ht-category-story';
const titles = ['HOMES', 'APARTMENTS', 'LAND & PLOTS', 'FARMS', 'COMMERCIAL', 'INVESTMENT PROPERTY'];

async function expectSixCategories(page: import('@playwright/test').Page) {
  const categoryCards = page.locator(cards);
  await expect(categoryCards).toHaveCount(6);
  for (let index = 0; index < titles.length; index++) {
    await expect(categoryCards.nth(index)).toBeVisible();
    await expect(categoryCards.nth(index).locator('small')).toHaveText(titles[index]);
    const href = await categoryCards.nth(index).getAttribute('href');
    expect(href).toMatch(/^\/properties\.html\?/);
  }
  const positions = await categoryCards.evaluateAll(elements => elements.map(element => {
    const rect = element.getBoundingClientRect();
    return `${Math.round(rect.x)}:${Math.round(rect.y)}`;
  }));
  expect(new Set(positions).size).toBe(6);
}

test('six category links survive loading, inventory changes, failure, refresh and return navigation', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/assets/categories/**', async route => {
    await new Promise(resolve => setTimeout(resolve, 200));
    await route.continue();
  });
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?preview=demo', { waitUntil: 'domcontentloaded' });
    await expectSixCategories(page);
    const columns = await page.locator('.ht-category-mosaic-grid').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(width === 320 ? 1 : width === 768 ? 2 : 3);
    await page.waitForLoadState('networkidle');
    await expectSixCategories(page);
    for (const slugs of [[], ['house', 'apartment'], ['house', 'apartment', 'plot', 'farm', 'office', 'estate']]) {
      await page.evaluate(async inventory => {
        const { applyCategoryInventoryCounts } = await import('/src/homepage-categories.ts');
        applyCategoryInventoryCounts(inventory, true);
      }, slugs);
      await expectSixCategories(page);
    }
    await page.reload({ waitUntil: 'networkidle' });
    await expectSixCategories(page);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload({ waitUntil: 'networkidle' });
  await expectSixCategories(page);
  await page.goto('/about.html');
  await page.goBack({ waitUntil: 'domcontentloaded' });
  await expectSixCategories(page);
});

test('live category links remain available with no Supabase configuration', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await expectSixCategories(page);
  const links = await page.locator(cards).evaluateAll(elements => elements.map(element => (element as HTMLAnchorElement).href));
  const expected = [
    ['sale', 'house'], ['rent', 'apartment'], ['all', 'plot'],
    ['all', 'farm'], ['all', 'office'], ['investment', null],
  ] as const;
  links.forEach((link, index) => {
    const params = new URL(link).searchParams;
    expect(params.get('listing')).toBe(expected[index][0]);
    expect(params.get('category')).toBe(expected[index][1]);
  });
  for (const link of links) {
    await page.goto(link);
    await expect(page.locator('body.catalogue-page')).toBeVisible();
    await expect(page.locator('#properties')).toBeVisible();
  }
});
