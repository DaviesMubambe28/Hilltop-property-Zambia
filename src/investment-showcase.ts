export class InvestmentVideoController {
  private visible = false;
  private hidden = document.hidden;
  private reduced: boolean;
  private mobile: boolean;
  private manualPause = false;
  private manualPlay = false;
  private failed = false;
  private blocked = false;
  private attached = false;
  private sourceFailures = 0;
  private sourceSet = 0;
  private generation = 0;
  private pending: Promise<void> | null = null;
  private requestedMobile: boolean;
  private sourceSwitchQueued = false;

  constructor(
    private readonly section: HTMLElement,
    private readonly video: HTMLVideoElement,
    private readonly control: HTMLButtonElement,
    motion: MediaQueryList,
    mobile: MediaQueryList,
  ) {
    this.reduced = motion.matches;
    this.mobile = mobile.matches;
    this.requestedMobile = this.mobile;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    this.updateControl();
  }

  private get shouldPlay(): boolean {
    const saveData = typeof navigator !== 'undefined' &&
      Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    return this.visible && !this.hidden && !this.failed && !this.manualPause &&
      ((!this.reduced && !saveData) || this.manualPlay);
  }

  preload(): void {
    const saveData = typeof navigator !== 'undefined' &&
      Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
    if (this.attached || this.failed || ((this.reduced || saveData) && !this.manualPlay)) return;
    this.attached = true;
    const sourceSet = ++this.sourceSet;
    const data = this.video.dataset;
    const sources = [
      { url: (this.mobile && data.videoMobileWebm) || data.videoWebm, type: 'video/webm' },
      { url: (this.mobile && data.videoMobileMp4) || data.videoMp4, type: 'video/mp4' },
    ];
    this.video.preload = 'metadata';
    this.sourceFailures = 0;
    for (const { url, type } of sources) {
      if (!url) continue;
      const source = document.createElement('source');
      source.src = url;
      source.type = type;
      source.addEventListener('error', () => {
        if (sourceSet !== this.sourceSet) return;
        this.sourceFailures++;
        if (this.sourceFailures >= this.video.querySelectorAll('source').length) this.onError();
      }, { once: true });
      this.video.append(source);
    }
    this.video.load();
  }

  private updateControl(): void {
    const playing = this.shouldPlay && (!this.video.paused || this.pending !== null);
    this.control.textContent = playing ? 'Pause video' : 'Play video';
    this.control.setAttribute('aria-label', playing ? 'Pause investment video' : 'Play investment video');
    this.control.setAttribute('aria-pressed', String(playing));
    this.control.disabled = this.failed;
  }

  sync(): void {
    this.generation++;
    if (!this.shouldPlay) {
      // Let an in-flight play request settle before pausing. Calling pause here
      // rejects that request with AbortError and can strand a later reentry.
      if (!this.pending && !this.video.paused) this.video.pause();
      this.updateControl();
      return;
    }
    if (this.blocked && !this.manualPlay) return;
    this.preload();
    this.video.muted = true;
    if (this.pending || !this.video.paused) {
      this.updateControl();
      return;
    }
    const request = this.generation;
    try {
      const pending = this.video.play();
      this.pending = pending;
      this.updateControl();
      void pending.then(() => {
        this.pending = null;
        if (this.requestedMobile !== this.mobile) { this.setMobile(this.requestedMobile); return; }
        if (!this.shouldPlay) this.video.pause();
        this.updateControl();
        if (this.shouldPlay && this.video.paused) this.sync();
      }, (error: unknown) => {
        this.pending = null;
        if (this.requestedMobile !== this.mobile) { this.setMobile(this.requestedMobile); return; }
        if (request !== this.generation || !this.shouldPlay) {
          // A source change can cancel an obsolete request.
          this.updateControl();
          if (this.shouldPlay) this.sync();
          return;
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
          this.updateControl();
          return;
        }
        this.blocked = true; // Retry only after an explicit user action.
        this.section.classList.remove('is-video-ready');
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          console.info('[Hilltop investment video] Autoplay was blocked by the browser.', error);
        } else {
          console.warn('[Hilltop investment video] Playback could not start.', error);
        }
        this.updateControl();
      });
    } catch (error) {
      this.blocked = true;
      this.section.classList.remove('is-video-ready');
      console.warn('[Hilltop investment video] Playback could not start.', error);
      this.updateControl();
    }
  }

  setVisible(value: boolean): void { this.visible = value; this.sync(); }
  setHidden(value: boolean): void { this.hidden = value; this.sync(); }
  setReduced(value: boolean): void { this.reduced = value; this.sync(); }

  setMobile(value: boolean): void {
    this.requestedMobile = value;
    if (value === this.mobile) return;
    if (this.pending) {
      if (!this.sourceSwitchQueued) {
        this.sourceSwitchQueued = true;
        void this.pending.then(() => {
          this.sourceSwitchQueued = false;
          this.setMobile(this.requestedMobile);
        }, () => {
          this.sourceSwitchQueued = false;
          this.setMobile(this.requestedMobile);
        });
      }
      return;
    }
    this.mobile = value;
    this.generation++;
    this.sourceSet++;
    if (!this.video.paused) this.video.pause();
    this.video.querySelectorAll('source').forEach(source => source.remove());
    this.attached = false;
    this.section.classList.remove('is-video-ready');
    this.video.load();
    this.sync();
  }

  toggleManual(): void {
    if (this.shouldPlay && (!this.video.paused || this.pending)) {
      this.manualPause = true;
      this.manualPlay = false;
    } else {
      this.manualPause = false;
      this.manualPlay = true;
      this.blocked = false;
    }
    this.sync();
  }

  onPlaying(): void {
    if (!this.shouldPlay) { this.video.pause(); return; }
    this.section.classList.add('is-video-ready');
    this.updateControl();
  }

  onError(): void {
    if (this.failed) return;
    this.failed = true;
    this.generation++;
    this.video.pause();
    this.section.classList.remove('is-video-ready');
    const code = this.video.error?.code;
    const reason = code === 2 ? 'Network error' :
      code === 3 ? 'Decoding error' :
      code === 4 ? 'Unsupported media' : 'Media error';
    console.warn(`[Hilltop investment video] ${reason}; showing the Lusaka photograph.`, this.video.error);
    this.updateControl();
  }

  destroy(): void { this.generation++; this.video.pause(); }
}

const section = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('#investment-showcase');
const video = section?.querySelector<HTMLVideoElement>('.investment-showcase-video');
const control = section?.querySelector<HTMLButtonElement>('.investment-showcase-playback');
if (section && video && control) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = window.matchMedia('(max-width: 700px)');
  const controller = new InvestmentVideoController(section, video, control, motion, mobile);
  const listeners = new AbortController();
  const preloadObserver = new IntersectionObserver(entries => {
    if (entries[0]?.isIntersecting) {
      controller.preload();
      preloadObserver.disconnect();
    }
  }, { rootMargin: '300px 0px' });
  preloadObserver.observe(section);
  const visibilityObserver = new IntersectionObserver(entries => {
    const ratio = entries[0]?.intersectionRatio ?? 0;
    // Start at a quarter of the section and leave a margin before pausing.
    if (ratio >= 0.25) controller.setVisible(true);
    else if (ratio <= 0.05) controller.setVisible(false);
  }, { threshold: [0, 0.05, 0.25] });
  visibilityObserver.observe(section);
  control.addEventListener('click', () => controller.toggleManual(), { signal: listeners.signal });
  video.addEventListener('playing', () => controller.onPlaying(), { signal: listeners.signal });
  video.addEventListener('error', () => controller.onError(), { signal: listeners.signal });
  document.addEventListener('visibilitychange', () => controller.setHidden(document.hidden), { signal: listeners.signal });
  motion.addEventListener('change', () => controller.setReduced(motion.matches), { signal: listeners.signal });
  mobile.addEventListener('change', () => controller.setMobile(mobile.matches), { signal: listeners.signal });
  const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
  connection?.addEventListener('change', () => controller.sync(), { signal: listeners.signal });
  window.addEventListener('pagehide', () => {
    preloadObserver.disconnect();
    visibilityObserver.disconnect();
    listeners.abort();
    controller.destroy();
  }, { once: true });
}
