/** Property categories are navigation, so inventory may annotate but never hide them. */
export function applyCategoryInventoryCounts(
  slugs: readonly string[],
  demoPreview: boolean,
  root: ParentNode = document,
): void {
  root.querySelectorAll<HTMLElement>('#property-types [data-type-slugs]').forEach(card => {
    card.hidden = false;
    const copy = card.querySelector<HTMLElement>('.property-type-copy');
    if (!copy) return;
    const accepted = (card.dataset.typeSlugs ?? '').split(/\s+/).filter(Boolean);
    const count = slugs.filter(slug => accepted.includes(slug)).length;
    let countLabel = copy.querySelector<HTMLElement>('.property-type-count');
    if (!countLabel) {
      countLabel = document.createElement('p');
      countLabel.className = 'property-type-count';
      copy.append(countLabel);
    }
    countLabel.textContent = count === 0
      ? 'Coming soon'
      : `${count} ${demoPreview ? 'sample' : 'live'} listing${count === 1 ? '' : 's'}`;
    countLabel.classList.toggle('is-zero', count === 0);
  });
}
