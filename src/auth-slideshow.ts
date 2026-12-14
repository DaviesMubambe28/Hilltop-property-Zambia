const ROTATION_MS = 6800;

async function initializeSlideshow(stage: HTMLElement): Promise<void> {
  const editorial = stage.closest<HTMLElement>('.auth-editorial');
  if (!editorial) return;

  const controls = editorial.querySelector<HTMLElement>('.auth-slideshow-controls');
  const toggle = editorial.querySelector<HTMLButtonElement>('[data-auth-slideshow-toggle]');
  const indicators = editorial.querySelector<HTMLElement>('[data-auth-slide-indicators]');
  const desktop = window.matchMedia('(min-width: 801px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const sources = [...new Set(
    Array.from(stage.querySelectorAll<HTMLElement>('[data-auth-photo]'))
      .map((element) => element.dataset.src)
      .filter((source): source is string => Boolean(source)),
  )];

  const slides = new Map<number, HTMLImageElement>();
  const failed = new Set<number>();
  const pending = new Map<number, Promise<HTMLImageElement | null>>();
  let current = 0;
  let timer: number | undefined;
  let manuallyPaused = false;
  let pageActive = true;
  let advancing = false;

  function renderIndicators() {
    if (!indicators) return;
    indicators.replaceChildren();
    sources.forEach((_, index) => {
      const indicator = document.createElement('span');
      indicator.className = 'auth-slide-indicator';
      indicator.classList.toggle('is-active', index === current);
      indicators.append(indicator);
    });
  }

  function stop() {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  }

  function mayRotate() {
    return desktop.matches && !reducedMotion.matches && !manuallyPaused &&
      !document.hidden && pageActive && sources.length - failed.size > 1;
  }

  function syncPlayback() {
    stop();
    if (controls) controls.hidden = !desktop.matches || reducedMotion.matches || sources.length - failed.size < 2;
    if (toggle) {
      toggle.textContent = manuallyPaused ? 'Play' : 'Pause';
      toggle.setAttribute('aria-label', manuallyPaused ? 'Play slideshow' : 'Pause slideshow');
    }
    if (mayRotate() && slides.has(current)) {
      timer = window.setTimeout(() => { void advance(); }, ROTATION_MS);
    }
  }

  function prepare(index: number): Promise<HTMLImageElement | null> {
    const existing = slides.get(index);
    if (existing) return Promise.resolve(existing);
    if (failed.has(index) || !desktop.matches) return Promise.resolve(null);
    const loading = pending.get(index);
    if (loading) return loading;

    const task = (async () => {
      const image = new Image();
      image.alt = '';
      image.decoding = 'async';
      image.className = 'auth-photo-slide';
      image.src = sources[index];
      try {
        await image.decode();
        if (!desktop.matches) return null;
        stage.append(image);
        slides.set(index, image);
        return image;
      } catch {
        failed.add(index);
        return null;
      } finally {
        pending.delete(index);
      }
    })();
    pending.set(index, task);
    return task;
  }

  async function advance() {
    if (advancing || !mayRotate()) return;
    advancing = true;
    stop();
    try {
      for (let step = 1; step < sources.length; step++) {
        const next = (current + step) % sources.length;
        const image = await prepare(next);
        if (!image || !mayRotate()) continue;
        slides.get(current)?.classList.remove('is-active');
        current = next;
        image.classList.add('is-active');
        renderIndicators();
        const following = (current + 1) % sources.length;
        if (!failed.has(following) && following !== current) void prepare(following);
        break;
      }
    } finally {
      advancing = false;
      syncPlayback();
    }
  }

  async function start() {
    if (!desktop.matches || slides.has(0)) { syncPlayback(); return; }
    const first = await prepare(0);
    if (first) {
      first.classList.add('is-active');
      if (sources.length > 1 && !reducedMotion.matches) void prepare(1);
    } else {
      await advance();
    }
    renderIndicators();
    syncPlayback();
  }

  toggle?.addEventListener('click', () => {
    manuallyPaused = !manuallyPaused;
    syncPlayback();
  });
  desktop.addEventListener('change', () => { if (desktop.matches) void start(); else syncPlayback(); });
  reducedMotion.addEventListener('change', syncPlayback);
  document.addEventListener('visibilitychange', syncPlayback);
  window.addEventListener('pagehide', () => { pageActive = false; stop(); });
  window.addEventListener('pageshow', () => { pageActive = true; syncPlayback(); });
  await start();
}

document.querySelectorAll<HTMLElement>('[data-auth-slideshow]').forEach((stage) => {
  void initializeSlideshow(stage);
});
