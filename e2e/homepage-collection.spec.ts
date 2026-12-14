import { expect, test } from '@playwright/test';

test('collection tabs preserve relevant demo inventory and browse destinations', async ({ page }) => {
  await page.goto('/?preview=demo');
  const grid = page.locator('#homepage-featured-grid');
  const more = page.locator('#homepage-view-more');
  const expected = [
    ['featured', '/properties.html?preview=demo'],
    ['sale', '/properties.html?listing=sale&preview=demo'],
    ['rent', '/properties.html?listing=rent&preview=demo'],
    ['land', '/properties.html?category=land-farms&listing=all&preview=demo'],
  ];
  for (const [view, href] of expected) {
    await page.locator(`[data-home-discovery-tab="${view}"]`).click();
    await expect(grid).not.toHaveAttribute('aria-busy', 'true');
    await expect(more).toHaveAttribute('href', href);
    const ids = await grid.locator('[data-property-id]').evaluateAll(cards => cards.map(card => (card as HTMLElement).dataset.propertyId));
    expect(ids.length).toBeLessThanOrEqual(9);
    expect(new Set(ids).size).toBe(ids.length);
    if (view === 'featured') await expect(grid.locator('.hp-reference-featured')).toHaveCount(ids.length);
    if (view === 'sale') await expect(grid.locator('.hp-reference-status')).toHaveText(Array(ids.length).fill('For sale'));
    if (view === 'rent') await expect(grid.locator('.hp-reference-status')).toHaveText(Array(ids.length).fill('To rent'));
    if (view === 'land') {
      const slugs = await grid.locator('.hp-card-media').evaluateAll(cards => cards.map(card => (card as HTMLElement).dataset.propertyTypeSlug));
      expect(slugs.every(slug => ['plot', 'land', 'vacant-land', 'farm', 'estate'].includes(slug ?? ''))).toBe(true);
    }
  }
  await page.locator('[data-home-discovery-tab="sale"]').click();
  await page.locator('[data-home-discovery-tab="rent"]').click();
  await page.locator('[data-home-discovery-tab="land"]').click();
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-home-discovery-tab="land"]')).toHaveAttribute('aria-selected', 'true');
  await more.click();
  await expect(page).toHaveURL(/category=land-farms/);
  await expect(page.locator('#properties .property-grid')).not.toHaveAttribute('aria-busy', 'true');
});

test('nine-card grid and actions stay usable at target viewports', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile', 'Viewport sweep runs in desktop project.');
  await page.goto('/?preview=demo');
  const grid = page.locator('#homepage-featured-grid');
  await expect(grid).not.toHaveAttribute('aria-busy', 'true');
  await page.evaluate(async () => {
    const { demoProperties } = await import('/src/demo-catalogue.ts');
    const { renderPropertyGrid } = await import('/src/homepage.ts');
    const { renderPropertyCard } = await import('/src/property-presentation.ts');
    const root = document.querySelector<HTMLElement>('#homepage-featured-grid')!;
    const source = demoProperties.find(property => property.property_type?.slug === 'house')!;
    const fixtures = Array.from({ length: 9 }, (_, index) => ({
      ...source, id: `visual-fixture-${index}`, slug: source.slug,
      title: `[TEST] Property layout ${index + 1}`,
    }));
    renderPropertyGrid(root, fixtures, (item, index) => renderPropertyCard(item, true, true, true, false, index === 0));
  });
  for (const [width, height, columns] of [
    [1920, 1080, 3], [1440, 900, 3], [1366, 768, 3],
    [1024, 768, 2], [768, 1024, 2], [390, 844, 1], [375, 812, 1],
  ]) {
    await page.setViewportSize({ width, height });
    const geometry = await grid.evaluate(root => {
      const cards = Array.from(root.querySelectorAll<HTMLElement>('.hp-card'));
      const firstRowY = cards[0].getBoundingClientRect().top;
      return {
        columns: cards.filter(card => Math.abs(card.getBoundingClientRect().top - firstRowY) < 2).length,
        imageRatios: cards.map(card => { const media = card.querySelector<HTMLElement>('.hp-card-media')!; const rect = media.getBoundingClientRect(); return Number((rect.width / rect.height).toFixed(3)); }),
        unique: new Set(cards.map(card => card.dataset.propertyId)).size,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        buttonColor: getComputedStyle(cards[0].querySelector<HTMLElement>('.property-link')!).color,
      };
    });
    expect(geometry.columns, `${width}px columns`).toBe(columns);
    expect(geometry.imageRatios.every(ratio => Math.abs(ratio - 1.5) < .03), `${width}px images: ${geometry.imageRatios.join(', ')}`).toBe(true);
    expect(geometry.unique).toBe(9);
    expect(geometry.overflow, `${width}px overflow`).toBe(false);
    expect(geometry.buttonColor).toBe('rgb(255, 255, 255)');
    if (width < 761) {
      const tabsVisible = await page.locator('.ht-discovery-tabs [role="tab"]').evaluateAll(tabs =>
        tabs.every(tab => { const rect = tab.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth; }));
      expect(tabsVisible, `${width}px tabs visible`).toBe(true);
    }
  }
});
