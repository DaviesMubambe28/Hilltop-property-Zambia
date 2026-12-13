const clips = [
  '/assets/hero/hero-patio.mp4',
  '/assets/hero/hero-interior.mp4',
] as const;

const hero = document.querySelector<HTMLElement>('.homepage .ht-hero');
const photo = hero?.querySelector<HTMLElement>('.ht-hero-photo');
const control = hero?.querySelector<HTMLButtonElement>('.hero-cinematic-toggle');

if (hero && photo && control) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; addEventListener?: (type: string, callback: () => void) => void } }).connection;
  const fadeMs = 850;
  const videos: HTMLVideoElement[] = [];
  let active = 0;
  let inView = true;
  let manuallyPaused = false;
  let preferenceOverride = (() => {
    try { return window.localStorage.getItem('hilltop:hero-video-opt-in') === 'true'; }
    catch { return false; }
  })();
  let autoplayBlocked = false;
  let remoteFailed = false;
  const failedClips = new Set<number>();
  let transitioning = false;
  let transitionTimer: number | undefined;
  let playAttempt: Promise<void> | undefined;
  let playbackRevision = 0;
  let abortedAttempts = 0;

  const preferenceBlocksAutoplay = () => reducedMotion.matches || Boolean(connection?.saveData);
  const rememberPreferenceOverride = () => {
    preferenceOverride = true;
    try { window.localStorage.setItem('hilltop:hero-video-opt-in', 'true'); }
    catch { /* Continue playback when storage is unavailable. */ }
  };
  const eligible = () => (!preferenceBlocksAutoplay() || preferenceOverride) && !remoteFailed;
  const shouldPlay = () => eligible() && inView && !document.hidden && !manuallyPaused && !autoplayBlocked;

  const updateControl = () => {
    control.hidden = false;
    if (remoteFailed) {
      control.setAttribute('aria-label', 'Retry hero video');
      control.title = 'Retry hero video';
      const text = control.querySelector<HTMLElement>('.hero-cinematic-toggle-label');
      const icon = control.querySelector<HTMLElement>('[aria-hidden]');
      if (text) text.textContent = 'Retry hero video';
      if (icon) icon.textContent = '\u21bb';
      return;
    }
    if (preferenceBlocksAutoplay() && !preferenceOverride) {
      control.setAttribute('aria-label', 'Play hero video');
      control.title = 'Play hero video';
      const text = control.querySelector<HTMLElement>('.hero-cinematic-toggle-label');
      const icon = control.querySelector<HTMLElement>('[aria-hidden]');
      if (text) text.textContent = 'Play hero video';
      if (icon) icon.textContent = '\u25b6';
      return;
    }
    const paused = manuallyPaused || autoplayBlocked || Boolean(videos[active]?.paused);
    const label = paused ? 'Play hero video' : 'Pause hero video';
    control.setAttribute('aria-label', label);
    control.title = label;
    const text = control.querySelector<HTMLElement>('.hero-cinematic-toggle-label');
    const icon = control.querySelector<HTMLElement>('[aria-hidden]');
    if (text) text.textContent = label;
    if (icon) icon.textContent = paused ? '▶' : 'Ⅱ';
  };

  const fallback = () => {
    remoteFailed = true;
    playAttempt = undefined;
    window.clearTimeout(transitionTimer);
    videos.forEach(video => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    });
    videos.length = 0;
    hero.classList.remove('has-hero-cinematic', 'is-hero-video-playing');
    window.dispatchEvent(new Event('hilltop:hero-media-change'));
    updateControl();
  };

  const loadClip = (video: HTMLVideoElement, index: number) => {
    const available = clips.findIndex((_, offset) => !failedClips.has((index + offset) % clips.length));
    if (available < 0) { fallback(); return; }
    const clipIndex = (index + available) % clips.length;
    video.dataset.clipIndex = String(clipIndex);
    video.src = clips[clipIndex];
    video.load();
  };

  const handleVideoError = (event: Event) => {
    const video = event.currentTarget as HTMLVideoElement;
    if (remoteFailed || !videos.includes(video)) return;
    const index = Number(video.dataset.clipIndex);
    failedClips.add(index);
    if (failedClips.size === clips.length) {
      fallback();
      return;
    }
    if (videos[active] === video) playAttempt = undefined;
    loadClip(video, (index + 1) % clips.length);
  };

  const startActive = (video: HTMLVideoElement) => {
    if (playAttempt || !video.paused || !shouldPlay()) return;
    video.muted = true;
    const requestRevision = playbackRevision;
    const attempt = video.play();
    playAttempt = attempt;
    void attempt.then(() => {
      if (playAttempt === attempt) playAttempt = undefined;
      abortedAttempts = 0;
      if (!shouldPlay()) video.pause();
    }).catch((error: DOMException) => {
      if (playAttempt !== attempt) return;
      playAttempt = undefined;
      if (video !== videos[active] || remoteFailed || !video.paused || !eligible() || manuallyPaused) return;
      if (error.name === 'AbortError') {
        if (shouldPlay() && (requestRevision !== playbackRevision || abortedAttempts++ < 1)) {
          queueMicrotask(() => startActive(video));
        }
        return;
      }
      autoplayBlocked = true;
      hero.classList.remove('is-hero-video-playing');
      videos.forEach(item => item.classList.remove('is-visible'));
      updateControl();
    });
  };

  const transition = async () => {
    if (transitioning || !shouldPlay() || videos.length !== 2) return;
    const current = videos[active];
    const nextSlot = 1 - active;
    const next = videos[nextSlot];
    if (next.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    transitioning = true;
    next.muted = true;
    try {
      await next.play();
    } catch {
      transitioning = false;
      return;
    }
    if (!shouldPlay()) {
      next.pause();
      transitioning = false;
      return;
    }
    current.style.zIndex = '1';
    next.style.zIndex = '2';
    next.classList.add('is-visible');
    transitionTimer = window.setTimeout(() => {
      current.pause();
      current.classList.remove('is-visible');
      active = nextSlot;
      loadClip(current, (Number(next.dataset.clipIndex) + 1) % clips.length);
      transitioning = false;
      updateControl();
    }, fadeMs);
  };

  const createVideos = () => {
    if (videos.length) return;
    for (let slot = 0; slot < 2; slot++) {
      const video = document.createElement('video');
      video.className = 'hero-background-video';
      // Playback is requested by startActive only, after visibility is known.
      video.autoplay = false;
      video.muted = true;
      video.defaultMuted = true;
      video.setAttribute('muted', '');
      video.loop = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'auto';
      video.setAttribute('aria-hidden', 'true');
      video.tabIndex = -1;
      video.style.zIndex = String(slot + 1);
      video.addEventListener('playing', () => {
        if (videos[active] !== video || remoteFailed) return;
        if (!shouldPlay()) { video.pause(); return; }
        video.classList.add('is-visible');
        hero.classList.add('is-hero-video-playing');
        autoplayBlocked = false;
        updateControl();
      });
      video.addEventListener('canplay', () => {
        if (videos[active] === video) startActive(video);
      });
      video.addEventListener('timeupdate', () => {
        if (videos[active] !== video || !Number.isFinite(video.duration)) return;
        if (video.duration - video.currentTime <= 1.2) void transition();
      });
      video.addEventListener('error', handleVideoError);
      videos.push(video);
      photo.append(video);
      loadClip(video, slot);
    }
  };

  const sync = () => {
    playbackRevision++;
    const activeDesktop = eligible();
    hero.classList.toggle('has-hero-cinematic', activeDesktop);
    window.dispatchEvent(new Event('hilltop:hero-media-change'));
    if (!activeDesktop) {
      if (!playAttempt) videos.forEach(video => video.pause());
      hero.classList.remove('is-hero-video-playing');
      updateControl();
      return;
    }
    if (!shouldPlay()) {
      if (!playAttempt) videos.forEach(video => video.pause());
      updateControl();
      return;
    }
    createVideos();
    const film = videos[active];
    startActive(film);
    updateControl();
  };

  control.addEventListener('click', () => {
    if (remoteFailed) {
      remoteFailed = false;
      failedClips.clear();
      active = 0;
      autoplayBlocked = false;
      manuallyPaused = false;
      rememberPreferenceOverride();
      sync();
      return;
    }
    if (preferenceBlocksAutoplay() && !preferenceOverride) {
      rememberPreferenceOverride();
      sync();
      return;
    }
    if (autoplayBlocked) rememberPreferenceOverride();
    manuallyPaused = !manuallyPaused && !autoplayBlocked &&
      (playAttempt !== undefined || !videos[active]?.paused);
    autoplayBlocked = false;
    sync();
  });
  reducedMotion.addEventListener('change', sync);
  connection?.addEventListener?.('change', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pageshow', sync);
  window.addEventListener('pagehide', () => videos.forEach(video => video.pause()));
  const observer = new IntersectionObserver(entries => {
    inView = Boolean(entries[0]?.isIntersecting);
    sync();
  }, { threshold: 0 });
  observer.observe(hero);
  sync();
}
