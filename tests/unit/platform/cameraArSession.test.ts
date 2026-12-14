// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraArSession, ShowcaseCameraPreview } from '../../../src/xr/sessions/cameraArSession.ts';
import { PhotoPlayroomModal } from '../../../src/ui/photoPlayroomModal.ts';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeTrack {
  stop: ReturnType<typeof vi.fn<() => void>>;
  addEventListener: ReturnType<typeof vi.fn<(ev: string, fn: () => void) => void>>;
  fireEnded: () => void;
}

interface FakeStream {
  stream: MediaStream;
  tracks: FakeTrack[];
}

function createFakeStream(): FakeStream {
  const endedListeners: Array<() => void> = [];
  const track: FakeTrack = {
    stop: vi.fn<() => void>(),
    addEventListener: vi.fn<(ev: string, fn: () => void) => void>((ev, fn) => {
      if (ev === 'ended') endedListeners.push(fn);
    }),
    fireEnded: () => {
      for (const fn of endedListeners.splice(0)) fn();
    },
  };
  const base = typeof MediaStream !== 'undefined' ? new MediaStream() : ({} as MediaStream);
  Object.defineProperty(base, 'getTracks', { value: () => [track] });
  Object.defineProperty(base, 'getVideoTracks', { value: () => [track] });
  return { stream: base, tracks: [track] };
}

describe('CameraArSession, ShowcaseCameraPreview & PhotoPlayroomModal camera lifecycle', () => {
  let container: HTMLDivElement;
  let origMediaDevices: MediaDevices | undefined;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    origMediaDevices = navigator.mediaDevices;
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    container.remove();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it('cancels CameraArSession cleanly during pending getUserMedia without leaking tracks or video elements', async () => {
    const gumDeferred = createDeferred<MediaStream>();
    const getUserMedia = vi.fn<() => Promise<MediaStream>>(() => gumDeferred.promise);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const session = new CameraArSession(container);
    const startPromise = session.start();
    expect(session.isStarting()).toBe(true);

    // User cancels / exits before getUserMedia resolves
    session.stop();
    expect(session.isStarting()).toBe(false);

    const fake = createFakeStream();
    gumDeferred.resolve(fake.stream);
    const res = await startPromise;

    expect(res.cancelled).toBe(true);
    expect(session.isActive()).toBe(false);
    expect(fake.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(container.querySelector('video')).toBeNull();
  });

  it('cancels CameraArSession cleanly during pending video.play() and detaches the mounted video', async () => {
    const fake = createFakeStream();
    const getUserMedia = vi.fn<() => Promise<MediaStream>>(async () => fake.stream);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const playDeferred = createDeferred<void>();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => playDeferred.promise);

    const session = new CameraArSession(container);
    const startPromise = session.start();

    // Wait for getUserMedia + motion permission microtasks so <video> is mounted and awaiting play()
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(container.querySelector('video.camera-ar-video')).not.toBeNull();

    // Cancel while video.play() is still pending
    session.dispose();
    playDeferred.resolve();
    const res = await startPromise;

    expect(res.cancelled).toBe(true);
    expect(session.isActive()).toBe(false);
    expect(session.getVideoElement()).toBeNull();
    expect(fake.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(container.querySelector('video')).toBeNull();
  });

  it('handles double-start() superseding on CameraArSession without leaking the superseded stream', async () => {
    const firstDeferred = createDeferred<MediaStream>();
    const secondDeferred = createDeferred<MediaStream>();
    let callIdx = 0;
    const getUserMedia = vi.fn<() => Promise<MediaStream>>(() => {
      callIdx += 1;
      return callIdx === 1 ? firstDeferred.promise : secondDeferred.promise;
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => {});

    const session = new CameraArSession(container);
    const firstStart = session.start();
    const secondStart = session.start();

    const stream1 = createFakeStream();
    const stream2 = createFakeStream();

    // Even if the superseded first stream resolves first, its tracks must be stopped immediately
    firstDeferred.resolve(stream1.stream);
    const res1 = await firstStart;
    expect(res1.cancelled).toBe(true);
    expect(stream1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(session.isActive()).toBe(false);

    // Second (winning) stream activates cleanly with iOS Safari playsinline attributes
    secondDeferred.resolve(stream2.stream);
    const res2 = await secondStart;
    expect(res2.cancelled).toBeUndefined();
    expect(session.isActive()).toBe(true);
    expect(stream2.tracks[0].stop).not.toHaveBeenCalled();

    const videos = container.querySelectorAll('video.camera-ar-video');
    expect(videos).toHaveLength(1);
    const video = videos[0] as HTMLVideoElement;
    expect(video.playsInline).toBe(true);
    expect(video.getAttribute('playsinline')).toBe('true');
    expect(video.getAttribute('webkit-playsinline')).toBe('true');
    expect(video.muted).toBe(true);
    expect(video.autoplay).toBe(true);

    session.stop();
    expect(stream2.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(container.querySelector('video')).toBeNull();
  });

  it('tears down ShowcaseCameraPreview cleanly on stop(), track ended, and pending video.play() cancel', async () => {
    const fake1 = createFakeStream();
    const fake2 = createFakeStream();
    let calls = 0;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn<() => Promise<MediaStream>>(async () =>
          ++calls === 1 ? fake1.stream : fake2.stream,
        ),
      },
    });

    // 1. Cancel during pending video.play()
    const playDeferred = createDeferred<void>();
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => playDeferred.promise);
    const onEnded = vi.fn<() => void>();
    const preview = new ShowcaseCameraPreview(container, onEnded);

    const p1 = preview.start({ userInitiated: true });
    await Promise.resolve();
    await Promise.resolve();
    preview.stop();
    playDeferred.resolve();
    expect(await p1).toBe(false);
    expect(fake1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(container.querySelector('video')).toBeNull();

    // 2. Active start followed by OS track 'ended' event triggers automatic teardown + onEnded
    playSpy.mockImplementation(async () => {});
    const started = await preview.start({ userInitiated: true });
    expect(started).toBe(true);
    expect(preview.isActive()).toBe(true);
    expect(container.querySelector('video.camera-ar-video.is-showcase')).not.toBeNull();

    fake2.tracks[0].fireEnded();
    expect(preview.isActive()).toBe(false);
    expect(fake2.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(container.querySelector('video')).toBeNull();
    expect(onEnded).toHaveBeenCalledTimes(1);

    preview.dispose();
  });

  it('guards PhotoPlayroomModal camera viewfinder against close() during pending video.play()', async () => {
    const fake = createFakeStream();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn<() => Promise<MediaStream>>(async () => fake.stream),
      },
    });
    const playDeferred = createDeferred<void>();
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => playDeferred.promise);

    const modal = new PhotoPlayroomModal(container, {
      onPersistPhotoRoom: () => null,
      onSelectSavedPhotoRoom: () => ({ schemaVersion: 2, activeRoomId: null, rooms: [] }),
      onDeleteSavedPhotoRoom: () => ({ schemaVersion: 2, activeRoomId: null, rooms: [] }),
      onStartPhotoPlayroom: () => {},
    });

    modal.open({ schemaVersion: 2, activeRoomId: null, rooms: [] }, true);
    // Let getUserMedia resolve so modal reaches await this.cameraVideo.play()
    await Promise.resolve();
    await Promise.resolve();

    // Close modal while video.play() is still pending
    modal.close();
    playDeferred.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(fake.tracks[0].stop).toHaveBeenCalled();
    const videoEl = container.querySelector('#photo-camera-video') as HTMLVideoElement;
    expect(videoEl.srcObject).toBeNull();

    modal.dispose();
  });
});
