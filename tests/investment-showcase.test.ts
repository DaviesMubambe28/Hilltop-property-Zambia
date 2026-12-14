import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvestmentVideoController } from '../src/investment-showcase';

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function setup(reduced = false) {
  const requests: ReturnType<typeof deferred>[] = [];
  const video = {
    paused: true, muted: false, loop: false, playsInline: false, preload: 'none',
    dataset: { videoMp4: '/desktop.mp4', videoMobileMp4: '/mobile.mp4' },
    play: vi.fn(() => {
      const request = deferred();
      requests.push(request);
      return request.promise;
    }),
    pause: vi.fn(function (this: { paused: boolean }) { this.paused = true; }),
    load: vi.fn(),
    append: vi.fn(),
    querySelectorAll: vi.fn(() => []),
  };
  const classes = { add: vi.fn(), remove: vi.fn() };
  const section = { classList: classes };
  const control = { textContent: '', disabled: false, setAttribute: vi.fn() };
  const controller = new InvestmentVideoController(
    section as unknown as HTMLElement, video as unknown as HTMLVideoElement,
    control as unknown as HTMLButtonElement,
    { matches: reduced } as MediaQueryList, { matches: false } as MediaQueryList,
  );
  return { controller, video, control, classes, requests };
}

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.stubGlobal('document', { hidden: false, createElement: () => ({ src: '', type: '', addEventListener: vi.fn() }) });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

describe('investment video playback coordination', () => {
  it('deduplicates overlapping play requests and treats a later pause as cancellation', async () => {
    const { controller, video, requests } = setup();
    controller.setVisible(true);
    controller.sync();
    expect(video.play).toHaveBeenCalledTimes(1);
    controller.setVisible(false);
    requests[0].reject(new DOMException('interrupted', 'AbortError'));
    await Promise.resolve();
    expect(console.warn).not.toHaveBeenCalled();
    expect(video.play).toHaveBeenCalledTimes(1);
    controller.setVisible(true);
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it('honors the latest decision after rapid exits and reentries', async () => {
    const { controller, video, requests } = setup();
    controller.setVisible(true);
    controller.setVisible(false);
    controller.setVisible(true);
    expect(video.play).toHaveBeenCalledTimes(1);
    requests[0].reject(new DOMException('interrupted', 'AbortError'));
    await Promise.resolve();
    expect(video.play).toHaveBeenCalledTimes(2);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('waits for an in-flight play request before pausing offscreen', async () => {
    const { controller, video, requests } = setup();
    controller.setVisible(true);
    controller.setVisible(false);
    expect(video.pause).not.toHaveBeenCalled();
    video.paused = false;
    requests[0].resolve();
    await Promise.resolve();
    expect(video.pause).toHaveBeenCalledTimes(1);
  });

  it('keeps manual pause authoritative across visibility changes', async () => {
    const { controller, video, requests } = setup();
    controller.setVisible(true);
    video.paused = false;
    requests[0].resolve();
    await Promise.resolve();
    controller.toggleManual();
    controller.setVisible(false);
    controller.setVisible(true);
    expect(video.play).toHaveBeenCalledTimes(1);
    controller.toggleManual();
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it('does not autoplay with reduced motion but permits manual play', () => {
    const { controller, video } = setup(true);
    controller.setVisible(true);
    expect(video.play).not.toHaveBeenCalled();
    controller.toggleManual();
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it('does not download or autoplay on a data-saving connection until manually started', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } });
    const { controller, video } = setup();
    controller.setVisible(true);
    expect(video.load).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
    controller.toggleManual();
    expect(video.play).toHaveBeenCalledTimes(1);
  });

  it('stops retrying after a genuine rejected play request', async () => {
    const { controller, video, requests } = setup();
    controller.setVisible(true);
    requests[0].reject(new DOMException('blocked', 'NotAllowedError'));
    await Promise.resolve();
    controller.sync();
    expect(video.play).toHaveBeenCalledTimes(1);
    expect(console.info).toHaveBeenCalledTimes(1);
  });

  it('pauses for a hidden tab and switches to the mobile source on resize', async () => {
    const { controller, video, requests } = setup();
    controller.setVisible(true);
    video.paused = false;
    requests[0].resolve();
    await Promise.resolve();
    controller.setHidden(true);
    expect(video.pause).toHaveBeenCalled();
    controller.setMobile(true);
    controller.setHidden(false);
    expect(video.load).toHaveBeenCalledTimes(3);
    expect(video.play).toHaveBeenCalledTimes(2);
  });

  it('shows the poster and stops playback after a media error', () => {
    const { controller, video, control, classes } = setup();
    controller.setVisible(true);
    controller.onError();
    expect(classes.remove).toHaveBeenCalledWith('is-video-ready');
    expect(control.disabled).toBe(true);
    controller.sync();
    expect(video.play).toHaveBeenCalledTimes(1);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});
