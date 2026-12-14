// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialProfileForSpecies } from '../../../src/core/domain/petState.ts';
import { OffscreenBubbleHud, type OffscreenDinoTarget } from '../../../src/ui/offscreenBubbleHud.ts';
import { PhotoPlayroomModal } from '../../../src/ui/photoPlayroomModal.ts';
import { PwaInstallController } from '../../../src/ui/pwaController.ts';
import { StampCardModal } from '../../../src/ui/stampCardModal.ts';

describe('StampCardModal, PhotoPlayroomModal, OffscreenBubbleHud & PwaInstallController DOM tests', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('StampCardModal supports open/close/Escape, details view swap with scrollTop=0, WebXR guard, and dispose()', () => {
    const modal = new StampCardModal(container);
    const profile = createInitialProfileForSpecies('rex_baby');
    profile.hatched = true;

    modal.open(profile, null);
    expect(modal.getIsOpen()).toBe(true);
    expect(modal.root.classList.contains('hidden')).toBe(false);

    // WebXR dom-overlay isolation on modal root
    const xrEvt = new Event('beforexrselect', { bubbles: true, cancelable: true });
    modal.root.dispatchEvent(xrEvt);
    expect(xrEvt.defaultPrevented).toBe(true);

    // Toggle Dino Details swaps body in place and resets panel.scrollTop = 0
    const panel = modal.root.querySelector('.stamp-card-panel') as HTMLDivElement;
    const statsBtn = modal.root.querySelector('#stamp-card-stats-btn') as HTMLButtonElement;
    panel.scrollTop = 180;
    statsBtn.click();
    expect(modal.root.querySelector('.stamp-details-view')).not.toBeNull();
    expect(panel.scrollTop).toBe(0);
    expect(statsBtn.getAttribute('aria-pressed')).toBe('true');

    // Back button swaps back to stamp card overview and resets scrollTop
    panel.scrollTop = 120;
    const backBtn = modal.root.querySelector('[data-stamp-back-overview]') as HTMLButtonElement;
    backBtn.click();
    expect(modal.root.querySelector('.stamp-details-view')).toBeNull();
    expect(panel.scrollTop).toBe(0);

    // Escape closes modal
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(modal.getIsOpen()).toBe(false);

    // Re-open, then dispose removes root and Escape listener
    modal.open(profile, null);
    modal.dispose();
    expect(container.contains(modal.root)).toBe(false);
    expect(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))).not.toThrow();
  });

  it('PhotoPlayroomModal closes on Escape and backdrop click and detaches listeners on dispose()', () => {
    const onClose = vi.fn<() => void>();
    const modal = new PhotoPlayroomModal(container, {
      onPersistPhotoRoom: () => null,
      onSelectSavedPhotoRoom: () => ({ schemaVersion: 2, activeRoomId: null, rooms: [] }),
      onDeleteSavedPhotoRoom: () => ({ schemaVersion: 2, activeRoomId: null, rooms: [] }),
      onStartPhotoPlayroom: () => {},
      onClose,
    });

    modal.open({ schemaVersion: 2, activeRoomId: null, rooms: [] }, false);
    expect(modal.isOpen()).toBe(true);

    // Escape closes PhotoPlayroomModal (fixed via shared modalShell)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(modal.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Backdrop click closes PhotoPlayroomModal
    modal.open({ schemaVersion: 2, activeRoomId: null, rooms: [] }, false);
    const backdrop = container.querySelector('#photo-room-modal') as HTMLDivElement;
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(modal.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);

    modal.dispose();
    modal.dispose(); // idempotent
    expect(container.querySelector('#photo-room-modal')).toBeNull();

    // Escape after dispose does not invoke onClose again
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('OffscreenBubbleHud reuses pre-allocated targetMap across frames, handles tap callback, and cleans up on dispose()', () => {
    const onTap = vi.fn<(speciesId: string) => void>();
    const hud = new OffscreenBubbleHud(container, onTap);

    const targets: OffscreenDinoTarget[] = [
      {
        speciesId: 'rex_baby',
        worldX: 4,
        worldY: 0.2,
        worldZ: -1,
        hatched: true,
        nickname: 'Chompy',
        charmEmoji: null,
        hasGoldenDesire: true,
        lively: true,
        suppressed: false,
      },
    ];
    const tanHalfFovY = Math.tan(((52 * Math.PI) / 180) * 0.5);
    const cam = {
      pos: { x: 0, y: 1, z: 0 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
      tanHalfFovY,
      tanHalfFovX: tanHalfFovY * (16 / 9),
    };
    const viewport = { width: 800, height: 450, top: 20, bottom: 20, left: 20, right: 20 };

    // Confirm zero `new Map()` allocations inside update() by checking internal targetMap stability
    const mapBefore = (hud as unknown as { targetMap: Map<unknown, unknown> }).targetMap;
    hud.update(0.1, true, targets, cam, viewport);
    hud.update(0.1, true, targets, cam, viewport);
    const mapAfter = (hud as unknown as { targetMap: Map<unknown, unknown> }).targetMap;
    expect(mapAfter).toBe(mapBefore);

    const rexBubble = hud.root.querySelector('.ob-species-rex_baby') as HTMLButtonElement;
    expect(Number(rexBubble.style.opacity)).toBeGreaterThan(0);

    // WebXR dom-overlay guard
    const xrEvt = new Event('beforexrselect', { bubbles: true, cancelable: true });
    rexBubble.dispatchEvent(xrEvt);
    expect(xrEvt.defaultPrevented).toBe(true);

    // Clicking bubble invokes onTap callback
    rexBubble.click();
    expect(onTap).toHaveBeenCalledWith('rex_baby');

    hud.dispose();
    hud.dispose(); // idempotent
    expect(container.contains(hud.root)).toBe(false);
    // Clicking detached button after dispose does not fire callback
    rexBubble.click();
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('PwaInstallController captures beforeinstallprompt, handles update flow, and detaches listeners/timers on dispose()', async () => {
    vi.useFakeTimers();

    const addWindowSpy = vi.spyOn(window, 'addEventListener');
    const removeWindowSpy = vi.spyOn(window, 'removeEventListener');
    const addDocSpy = vi.spyOn(document, 'addEventListener');
    const removeDocSpy = vi.spyOn(document, 'removeEventListener');
    const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
    const clearTimeoutSpy = vi.spyOn(window, 'clearTimeout');

    // Mock matchMedia with add/removeEventListener so we can verify cleanup
    const mqlAdd = vi.fn<MediaQueryList['addEventListener']>();
    const mqlRemove = vi.fn<MediaQueryList['removeEventListener']>();
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: false,
      media: '(display-mode: standalone)',
      onchange: null,
      addEventListener: mqlAdd,
      removeEventListener: mqlRemove,
      addListener: vi.fn<MediaQueryList['addListener']>(),
      removeListener: vi.fn<MediaQueryList['removeListener']>(),
      dispatchEvent: vi.fn<MediaQueryList['dispatchEvent']>(() => true),
    });

    // Mock secure context + ?sw=1 + serviceWorker registration with waiting worker
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    window.history.replaceState({}, '', '?sw=1&pwaPreview=update');

    const postMessage = vi.fn<(msg: unknown) => void>();
    const fakeWaiting = { postMessage } as unknown as ServiceWorker;
    const regAdd = vi.fn<EventTarget['addEventListener']>();
    const regRemove = vi.fn<EventTarget['removeEventListener']>();
    const fakeReg = {
      waiting: fakeWaiting,
      installing: null,
      update: vi.fn<() => Promise<void>>(async () => {}),
      addEventListener: regAdd,
      removeEventListener: regRemove,
    } as unknown as ServiceWorkerRegistration;

    const swAdd = vi.fn<EventTarget['addEventListener']>();
    const swRemove = vi.fn<EventTarget['removeEventListener']>();
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: {} as ServiceWorker,
        register: vi.fn<() => Promise<ServiceWorkerRegistration>>(async () => fakeReg),
        addEventListener: swAdd,
        removeEventListener: swRemove,
      },
    });

    const ctrl = new PwaInstallController();
    const seenStates: Array<{ hasNativePrompt: boolean; updateAvailable: boolean }> = [];
    ctrl.subscribe((s) =>
      seenStates.push({ hasNativePrompt: s.hasNativePrompt, updateAvailable: s.updateAvailable }),
    );

    // Let SW register promise settle so polling interval & updatefound listener are registered
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getState().updateAvailable).toBe(true);

    // Dispatch beforeinstallprompt and verify prompt capture + triggerNativeInstall()
    const promptFn = vi.fn<() => Promise<void>>(async () => {});
    const bipEvent = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    bipEvent.prompt = promptFn;
    bipEvent.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });
    window.dispatchEvent(bipEvent);

    expect(bipEvent.defaultPrevented).toBe(true);
    expect(ctrl.getState().hasNativePrompt).toBe(true);

    const outcome = await ctrl.triggerNativeInstall();
    expect(outcome).toBe('accepted');
    expect(promptFn).toHaveBeenCalledTimes(1);
    expect(ctrl.getState().hasNativePrompt).toBe(false);

    // Trigger applyUpdate() -> sends SKIP_WAITING & arms reload fallback timeout
    ctrl.applyUpdate();
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(ctrl.getState().updateApplying).toBe(true);

    // Dispose detaches every global listener, SW listener, interval, and fallback timeout
    ctrl.dispose();
    ctrl.dispose(); // idempotent

    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(mqlRemove).toHaveBeenCalledTimes(mqlAdd.mock.calls.length);
    expect(swRemove).toHaveBeenCalledTimes(swAdd.mock.calls.length);
    expect(regRemove).toHaveBeenCalledTimes(regAdd.mock.calls.length);
    expect(removeDocSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    expect(removeWindowSpy).toHaveBeenCalledWith('beforeinstallprompt', expect.any(Function));
    expect(removeWindowSpy).toHaveBeenCalledWith('appinstalled', expect.any(Function));
    expect(removeWindowSpy).toHaveBeenCalledWith('online', expect.any(Function));
    expect(addWindowSpy).toHaveBeenCalled();
    expect(addDocSpy).toHaveBeenCalled();

    // Dispatching beforeinstallprompt after dispose must NOT notify old subscribers
    const countBefore = seenStates.length;
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true }));
    expect(seenStates.length).toBe(countBefore);

    window.history.replaceState({}, '', '/');
  });
});
