import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const viewports = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1024', width: 1024, height: 900 },
  { name: '768', width: 768, height: 900 },
  { name: '390', width: 390, height: 844 },
];

for (const viewport of viewports) {
  const page = await browser.newPage({ viewport });
  await page.goto('http://127.0.0.1:4173/?preview=demo', { waitUntil: 'networkidle' });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 600) {
    await page.evaluate(value => scrollTo(0, value), y);
    await page.waitForTimeout(45);
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `reports/visual-qa/home-layout-fix-${viewport.name}.png`, fullPage: true });

  const views = {};
  for (const view of ['featured', 'sale', 'rent', 'land']) {
    await page.locator(`[data-home-discovery-tab="${view}"]`).click();
    await page.waitForTimeout(250);
    await page.locator('#homepage-featured-grid:not([aria-busy="true"])').waitFor();
    views[view] = await page.evaluate(() => {
      const root = document.querySelector('#homepage-featured-grid');
      const container = root?.closest('.container');
      const cards = [...(root?.querySelectorAll('.hp-card') ?? [])];
      const rect = element => element?.getBoundingClientRect();
      return {
        layout: root?.dataset.gridLayout,
        grid: rect(root),
        container: rect(container),
        cards: cards.map(card => rect(card)),
      };
    });
  }
  if (viewport.width === 1440) {
    await page.locator('[data-home-discovery-tab="rent"]').click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: 'reports/visual-qa/home-layout-fix-1440-rent.png', fullPage: true });
  }
  const overflow = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    pageHeight: document.documentElement.scrollHeight,
  }));
  console.log(JSON.stringify({ viewport, overflow, views }));
  await page.close();
}

await browser.close();
