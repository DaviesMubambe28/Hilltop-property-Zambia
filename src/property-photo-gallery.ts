import { safeText } from './validation';

export interface PropertyGalleryPhoto {
  alt: string;
}

export type PropertyGalleryLayout = 'single' | 'pair' | 'accordion';

export function propertyGalleryLayout(total: number): PropertyGalleryLayout {
  if (total <= 1) return 'single';
  if (total === 2) return 'pair';
  return 'accordion';
}

export function propertyGalleryPreviewCount(total: number): number {
  return Math.min(Math.max(total, 0), 5);
}

export function propertyGalleryMarkup(photos: readonly PropertyGalleryPhoto[]): string {
  const visible = photos.slice(0, propertyGalleryPreviewCount(photos.length));
  if (!visible.length) return '';
  const layout = propertyGalleryLayout(photos.length);
  return `<div class="property-gallery" data-gallery-layout="${layout}" data-gallery-total="${photos.length}" data-gallery-active="0">
    <div class="property-gallery-track" data-gallery-track>
      ${visible.map((photo, index) => `<button type="button" class="property-gallery-panel" data-gallery-index="${index}" data-gallery-panel aria-pressed="${index === 0}" aria-label="Show photograph ${index + 1} of ${photos.length}: ${safeText(photo.alt)}" disabled><span class="gallery-slot-status" aria-hidden="true">Loading photograph…</span></button>`).join('')}
    </div>
    <div class="property-gallery-controls">
      <span class="property-gallery-counter" data-gallery-counter aria-live="polite">1 / ${photos.length}</span>
      <button type="button" class="property-gallery-open" data-gallery-open aria-label="View all photos (${photos.length} property photographs)">View all photos</button>
    </div>
  </div>`;
}

export function setPropertyGalleryActive(root: HTMLElement, index: number): void {
  const panels = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-gallery-panel]'));
  if (!panels.length) return;
  const next = Math.max(0, Math.min(index, panels.length - 1));
  root.dataset.galleryActive = String(next);
  panels.forEach((panel, panelIndex) => panel.setAttribute('aria-pressed', String(panelIndex === next)));
  const counter = root.querySelector<HTMLElement>('[data-gallery-counter]');
  if (counter) counter.textContent = `${next + 1} / ${root.dataset.galleryTotal ?? panels.length}`;
}

export function installPropertyGalleryInteractions(
  root: HTMLElement,
  openViewer: (index: number, trigger: HTMLElement) => void,
): () => void {
  const track = root.querySelector<HTMLElement>('[data-gallery-track]');
  let frame = 0;
  const mobile = () => matchMedia('(max-width: 767px)').matches;
  const onClick = (event: Event) => {
    const target = event.target as HTMLElement;
    const open = target.closest<HTMLElement>('[data-gallery-open]');
    if (open) {
      openViewer(Number(root.dataset.galleryActive ?? 0), open);
      return;
    }
    const panel = target.closest<HTMLButtonElement>('[data-gallery-panel]');
    if (!panel) return;
    const index = Number(panel.dataset.galleryIndex ?? 0);
    if (mobile()) openViewer(index, panel);
    else setPropertyGalleryActive(root, index);
  };
  const onKeydown = (event: KeyboardEvent) => {
    const panel = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-gallery-panel]');
    if (!panel || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const panels = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-gallery-panel]:not(:disabled)'));
    const current = panels.indexOf(panel);
    if (current < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? panels.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + panels.length) % panels.length;
    setPropertyGalleryActive(root, Number(panels[next].dataset.galleryIndex ?? next));
    panels[next].focus();
  };
  const onScroll = () => {
    if (!track || !mobile() || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const left = track.getBoundingClientRect().left;
      const panels = Array.from(track.querySelectorAll<HTMLElement>('[data-gallery-panel]'));
      const nearest = panels.reduce((best, panel, index) => Math.abs(panel.getBoundingClientRect().left - left) < Math.abs(panels[best].getBoundingClientRect().left - left) ? index : best, 0);
      setPropertyGalleryActive(root, nearest);
    });
  };
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeydown);
  track?.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKeydown);
    track?.removeEventListener('scroll', onScroll);
    if (frame) cancelAnimationFrame(frame);
  };
}
