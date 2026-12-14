export function removeFeaturedDuplicateCards(featuredRoot: ParentNode, collectionRoot: ParentNode | null): number {
  if (!collectionRoot) return 0;
  const featuredIds = new Set(
    Array.from(featuredRoot.querySelectorAll<HTMLElement>('[data-property-id]'))
      .map(card => card.dataset.propertyId)
      .filter((id): id is string => Boolean(id)),
  );
  let removed = 0;
  collectionRoot.querySelectorAll<HTMLElement>('[data-property-id]').forEach(card => {
    if (card.dataset.propertyId && featuredIds.has(card.dataset.propertyId)) {
      card.remove();
      removed += 1;
    }
  });
  return removed;
}

export function uniqueHomepageIds(featuredIds: Iterable<string>, collectionIds: Iterable<string>): string[] {
  const featured = new Set(featuredIds);
  return [...new Set(collectionIds)].filter(id => !featured.has(id));
}

export type PropertyGridLayout = 'empty' | 'single' | 'pair' | 'standard';

export function propertyGridLayout(itemCount: number): PropertyGridLayout {
  if (itemCount <= 0) return 'empty';
  if (itemCount === 1) return 'single';
  if (itemCount === 2) return 'pair';
  return 'standard';
}

export function renderPropertyGrid<T>(
  root: HTMLElement,
  items: readonly T[],
  renderItem: (item: T, index: number) => string,
): void {
  root.dataset.cardCount = String(items.length);
  root.dataset.gridLayout = propertyGridLayout(items.length);
  root.innerHTML = items.map(renderItem).join('');
}

export function installFeaturedCarousel(root: HTMLElement, controls: HTMLElement): void {
  const cards = Array.from(root.querySelectorAll<HTMLElement>('.hp-card'));
  controls.replaceChildren();
  controls.hidden = cards.length < 2;
  if (cards.length < 2) return;

  const dots = cards.map((_, index) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'hp-carousel-dot';
    dot.setAttribute('aria-label', `Go to featured property ${index + 1} of ${cards.length}`);
    dot.addEventListener('click', () => scrollTo(index));
    controls.append(dot);
    return dot;
  });
  const previous = document.createElement('button');
  previous.type = 'button';
  previous.className = 'hp-carousel-arrow';
  previous.textContent = 'Previous';
  previous.setAttribute('aria-label', 'Previous featured property');
  previous.addEventListener('click', () => scrollTo((activeIndex - 1 + cards.length) % cards.length));
  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'hp-carousel-arrow';
  next.textContent = 'Next';
  next.setAttribute('aria-label', 'Next featured property');
  next.addEventListener('click', () => scrollTo((activeIndex + 1) % cards.length));
  controls.prepend(previous);
  controls.append(next);

  let activeIndex = 0;
  let scheduled = false;
  const updateActive = () => {
    scheduled = false;
    const rootLeft = root.getBoundingClientRect().left;
    activeIndex = cards.reduce((nearest, card, index) => {
      const currentDistance = Math.abs(cards[nearest].getBoundingClientRect().left - rootLeft);
      const nextDistance = Math.abs(card.getBoundingClientRect().left - rootLeft);
      return nextDistance < currentDistance ? index : nearest;
    }, 0);
    dots.forEach((dot, index) => {
      if (index === activeIndex) dot.setAttribute('aria-current', 'page');
      else dot.removeAttribute('aria-current');
    });
  };
  const scrollTo = (index: number) => {
    const card = cards[index];
    root.scrollTo({
      left: card.offsetLeft - root.offsetLeft,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };
  root.addEventListener('scroll', () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(updateActive);
  }, { passive: true });
  updateActive();
}
