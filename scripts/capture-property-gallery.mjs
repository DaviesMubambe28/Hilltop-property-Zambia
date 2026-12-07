import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
const sizes = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1024', width: 1024, height: 900 },
  { name: '768', width: 768, height: 900 },
  { name: '390', width: 390, height: 844 },
  { name: '320', width: 320, height: 760 },
];

for (const size of sizes) {
  const page = await browser.newPage({ viewport: size });
  await page.goto('http://127.0.0.1:4173/property/demo-kabulonga-family-house?preview=demo', { waitUntil: 'networkidle' });
  await page.locator('.property-gallery-panel:not(:disabled)').waitFor();
  await page.screenshot({ path: `reports/visual-qa/property-gallery-${size.name}.png`, fullPage: true });
  const metrics = await page.evaluate(() => {
    const gallery = document.querySelector('.property-gallery');
    const track = gallery?.querySelector('.property-gallery-track');
    const panel = gallery?.querySelector('.property-gallery-panel');
    const image = gallery?.querySelector('img');
    return {
      viewport: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      layout: gallery?.getAttribute('data-gallery-layout'),
      gallery: gallery?.getBoundingClientRect().toJSON(),
      trackHeight: track?.getBoundingClientRect().height,
      trackCssHeight: track ? getComputedStyle(track).height : null,
      panelCss: panel ? { display: getComputedStyle(panel).display, height: getComputedStyle(panel).height, aspectRatio: getComputedStyle(panel).aspectRatio } : null,
      imageLoaded: image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
    };
  });
  await page.locator('[data-gallery-open]').click();
  await page.locator('#gallery-lightbox[open]').waitFor();
  if (size.name === '1440' || size.name === '390') {
    await page.screenshot({ path: `reports/visual-qa/property-gallery-lightbox-${size.name}.png` });
  }
  const viewer = await page.evaluate(() => ({
    counter: document.querySelector('.gallery-lightbox-counter')?.textContent,
    imageLoaded: document.querySelector('#gallery-lightbox-image')?.getAttribute('src')?.length > 0,
    stage: document.querySelector('.gallery-lightbox-stage')?.getBoundingClientRect().toJSON(),
    figure: document.querySelector('.gallery-lightbox-stage figure')?.getBoundingClientRect().toJSON(),
    image: document.querySelector('#gallery-lightbox-image')?.getBoundingClientRect().toJSON(),
    imageCss: (() => { const image = document.querySelector('#gallery-lightbox-image'); return image ? { width: getComputedStyle(image).width, height: getComputedStyle(image).height, maxHeight: getComputedStyle(image).maxHeight } : null; })(),
  }));
  await page.keyboard.press('Escape');
  const focusReturned = await page.locator('[data-gallery-open]').evaluate(element => element === document.activeElement);
  console.log(JSON.stringify({ size, metrics, viewer, focusReturned }));
  await page.close();
}

const interactionPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await interactionPage.goto('http://127.0.0.1:4173/property/demo-kabulonga-family-house?preview=demo', { waitUntil: 'networkidle' });
await interactionPage.locator('.property-gallery-panel:not(:disabled)').waitFor();
await interactionPage.evaluate(() => {
  const root = document.querySelector('.property-gallery');
  const track = root?.querySelector('[data-gallery-track]');
  const original = track?.querySelector('[data-gallery-panel]');
  if (!root || !track || !original) return;
  root.setAttribute('data-gallery-layout', 'accordion');
  root.setAttribute('data-gallery-total', '4');
  for (let index = 1; index < 4; index += 1) {
    const clone = original.cloneNode(true);
    clone.setAttribute('data-gallery-index', String(index));
    clone.setAttribute('aria-pressed', 'false');
    track.append(clone);
  }
});
await interactionPage.locator('[data-gallery-index="2"]').click();
const accordionActive = await interactionPage.locator('[data-gallery-index="2"]').getAttribute('aria-pressed');
await interactionPage.locator('[data-gallery-index="0"]').focus();
await interactionPage.keyboard.press('ArrowRight');
const keyboardActive = await interactionPage.locator('[data-gallery-index="1"]').getAttribute('aria-pressed');
console.log(JSON.stringify({ accordionActive, keyboardActive }));
await interactionPage.close();

const mobileInteractionPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
await mobileInteractionPage.goto('http://127.0.0.1:4173/property/demo-kabulonga-family-house?preview=demo', { waitUntil: 'networkidle' });
await mobileInteractionPage.locator('.property-gallery-panel:not(:disabled)').waitFor();
await mobileInteractionPage.evaluate(() => {
  const root = document.querySelector('.property-gallery');
  const track = root?.querySelector('[data-gallery-track]');
  const original = track?.querySelector('[data-gallery-panel]');
  if (!root || !track || !original) return;
  root.setAttribute('data-gallery-layout', 'accordion');
  root.setAttribute('data-gallery-total', '3');
  for (let index = 1; index < 3; index += 1) {
    const clone = original.cloneNode(true);
    clone.setAttribute('data-gallery-index', String(index));
    clone.setAttribute('aria-pressed', 'false');
    track.append(clone);
  }
  track.scrollTo({ left: track.clientWidth, behavior: 'instant' });
});
await mobileInteractionPage.waitForTimeout(150);
const mobileCarouselActive = await mobileInteractionPage.locator('.property-gallery').getAttribute('data-gallery-active');
console.log(JSON.stringify({ mobileCarouselActive }));
await mobileInteractionPage.close();
await browser.close();
