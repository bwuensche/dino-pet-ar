// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialProfileForSpecies, type PetProfile } from '../../../src/core/domain/petState.ts';
import type { SpeciesId } from '../../../src/core/domain/species.ts';
import { PlayroomHud, type PlayroomHudCallbacks } from '../../../src/ui/playroomHud.ts';

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeCallbacks(overrides: Partial<PlayroomHudCallbacks> = {}): PlayroomHudCallbacks {
  return {
    onSelectSpecies: vi.fn<PlayroomHudCallbacks['onSelectSpecies']>(async () => {}),
    onTogglePlaydate: vi.fn<PlayroomHudCallbacks['onTogglePlaydate']>(async () => true),
    onTogglePlaydateMember: vi.fn<NonNullable<PlayroomHudCallbacks['onTogglePlaydateMember']>>(
      async () => {},
    ),
    onInviteAllPlaydate: vi.fn<NonNullable<PlayroomHudCallbacks['onInviteAllPlaydate']>>(async () => {}),
    onSoloPlaydate: vi.fn<NonNullable<PlayroomHudCallbacks['onSoloPlaydate']>>(async () => {}),
    onTriggerPartyChorus: vi.fn<PlayroomHudCallbacks['onTriggerPartyChorus']>(),
    onTriggerBandJam: vi.fn<NonNullable<PlayroomHudCallbacks['onTriggerBandJam']>>(),
    onPicnicScatter: vi.fn<PlayroomHudCallbacks['onPicnicScatter']>(),
    onGatherPose: vi.fn<PlayroomHudCallbacks['onGatherPose']>(),
    onSelectTool: vi.fn<PlayroomHudCallbacks['onSelectTool']>(),
    onTriggerTrick: vi.fn<PlayroomHudCallbacks['onTriggerTrick']>(),
    onToggleWearable: vi.fn<PlayroomHudCallbacks['onToggleWearable']>(),
    onToggleCostumeSet: vi.fn<PlayroomHudCallbacks['onToggleCostumeSet']>(),
    onClearWearables: vi.fn<PlayroomHudCallbacks['onClearWearables']>(),
    onToggleHandPerch: vi.fn<NonNullable<PlayroomHudCallbacks['onToggleHandPerch']>>(() => true),
    onToggleScreenPerch: vi.fn<NonNullable<PlayroomHudCallbacks['onToggleScreenPerch']>>(() => true),
    onClapRecall: vi.fn<PlayroomHudCallbacks['onClapRecall']>(),
    onSpawnThermal: vi.fn<PlayroomHudCallbacks['onSpawnThermal']>(),
    onSpawnHoops: vi.fn<PlayroomHudCallbacks['onSpawnHoops']>(),
    onGroomPreen: vi.fn<PlayroomHudCallbacks['onGroomPreen']>(),
    onHighRoost: vi.fn<NonNullable<PlayroomHudCallbacks['onHighRoost']>>(),
    onWallCling: vi.fn<NonNullable<PlayroomHudCallbacks['onWallCling']>>(),
    onCommandTakeoff: vi.fn<PlayroomHudCallbacks['onCommandTakeoff']>(),
    onPlaySpar: vi.fn<PlayroomHudCallbacks['onPlaySpar']>(),
    onSpawnMelonBowling: vi.fn<PlayroomHudCallbacks['onSpawnMelonBowling']>(),
    onBrachioTablePeek: vi.fn<PlayroomHudCallbacks['onBrachioTablePeek']>(),
    onBrachioNeckHug: vi.fn<PlayroomHudCallbacks['onBrachioNeckHug']>(),
    onBrachioStompDance: vi.fn<PlayroomHudCallbacks['onBrachioStompDance']>(),
    onToggleNap: vi.fn<PlayroomHudCallbacks['onToggleNap']>(),
    onHappyHop: vi.fn<PlayroomHudCallbacks['onHappyHop']>(),
    onToggleCouchHop: vi.fn<NonNullable<PlayroomHudCallbacks['onToggleCouchHop']>>(),
    onToggleTableHide: vi.fn<PlayroomHudCallbacks['onToggleTableHide']>(),
    onToggleXylophone: vi.fn<PlayroomHudCallbacks['onToggleXylophone']>(),
    onToggleMute: vi.fn<PlayroomHudCallbacks['onToggleMute']>(() => true),
    onToggleRoomDebug: vi.fn<NonNullable<PlayroomHudCallbacks['onToggleRoomDebug']>>(() => true),
    onTogglePhotoBackdrop: vi.fn<NonNullable<PlayroomHudCallbacks['onTogglePhotoBackdrop']>>(() => true),
    onCycleTimeOfDay: vi.fn<NonNullable<PlayroomHudCallbacks['onCycleTimeOfDay']>>(),
    onCapturePhoto: vi.fn<NonNullable<PlayroomHudCallbacks['onCapturePhoto']>>(),
    onResetEgg: vi.fn<PlayroomHudCallbacks['onResetEgg']>(),
    onExit: vi.fn<PlayroomHudCallbacks['onExit']>(),
    onOpenStampCard: vi.fn<PlayroomHudCallbacks['onOpenStampCard']>(),
    onShowcaseGreet: vi.fn<NonNullable<PlayroomHudCallbacks['onShowcaseGreet']>>(),
    onStartMoveNest: vi.fn<NonNullable<PlayroomHudCallbacks['onStartMoveNest']>>(),
    onConfirmPlaceNest: vi.fn<NonNullable<PlayroomHudCallbacks['onConfirmPlaceNest']>>(),
    onFinishRoomScan: vi.fn<NonNullable<PlayroomHudCallbacks['onFinishRoomScan']>>(),
    onClearSavedRoom: vi.fn<NonNullable<PlayroomHudCallbacks['onClearSavedRoom']>>(),
    onEditPhotoRoom: vi.fn<NonNullable<PlayroomHudCallbacks['onEditPhotoRoom']>>(),
    onSnapCameraPlayroom: vi.fn<NonNullable<PlayroomHudCallbacks['onSnapCameraPlayroom']>>(),
    onUiPop: vi.fn<NonNullable<PlayroomHudCallbacks['onUiPop']>>(),
    onUiOpen: vi.fn<NonNullable<PlayroomHudCallbacks['onUiOpen']>>(),
    onUiMystery: vi.fn<NonNullable<PlayroomHudCallbacks['onUiMystery']>>(),
    ...overrides,
  };
}

function makeHatchedProfile(speciesId: SpeciesId = 'rex_baby'): PetProfile {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  return profile;
}

describe('PlayroomHud behavioral DOM tests', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    container.remove();
    vi.restoreAllMocks();
  });

  it('syncs desktop and handheld peer surfaces for mute, active species, active tool, and layout switching', async () => {
    const callbacks = makeCallbacks({
      onToggleMute: vi.fn<PlayroomHudCallbacks['onToggleMute']>(() => true),
      onSelectSpecies: vi.fn<PlayroomHudCallbacks['onSelectSpecies']>(async () => {}),
    });
    const hud = new PlayroomHud(container, 'rex_baby', callbacks);
    hud.show(true, 'desktop');

    const desktopRoot = container.querySelector('.desktop-hud') as HTMLDivElement;
    const handheldRoot = hud.getHandheldOverlayRoot();
    expect(desktopRoot.classList.contains('hidden')).toBe(false);
    expect(handheldRoot.classList.contains('hidden')).toBe(true);

    // Clicking mute in desktop syncs both desktop and handheld mute buttons
    const desktopMute = desktopRoot.querySelector('[data-hud-el="mute"]') as HTMLButtonElement;
    const handheldMute = handheldRoot.querySelector('[data-hud-el="mute"]') as HTMLButtonElement;
    desktopMute.click();
    expect(desktopMute.textContent).toBe('🔇');
    expect(handheldMute.textContent).toBe('🔇');
    expect(handheldMute.classList.contains('is-muted')).toBe(true);

    // Switching species on desktop syncs active species on both surfaces
    const pteroDesktopBtn = desktopRoot.querySelector('[data-hud-species="ptero_mini"]') as HTMLButtonElement;
    pteroDesktopBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(desktopRoot.dataset.species).toBe('ptero_mini');
    expect(handheldRoot.dataset.species).toBe('ptero_mini');

    // Selecting a tool via handheld sub-tray syncs active tool across both surfaces
    hud.setActiveLayout('handheld');
    expect(desktopRoot.classList.contains('hidden')).toBe(true);
    expect(handheldRoot.classList.contains('hidden')).toBe(false);

    const handheldPlaySlot = handheldRoot.querySelector('[data-hud-slot="play_toy"]') as HTMLButtonElement;
    handheldPlaySlot.click();
    const trayBall = handheldRoot.querySelector('[data-tray-tool="ball"]') as HTMLButtonElement;
    expect(trayBall).not.toBeNull();
    trayBall.click();
    expect(callbacks.onSelectTool).toHaveBeenCalledWith('ball');
    expect(hud.getActiveTool()).toBe('ball');
    expect(desktopRoot.querySelector('[data-hud-slot="play_toy"]')?.classList.contains('active')).toBe(true);

    hud.dispose();
  });

  it('isolates handheld WebXR dom-overlay controls against beforexrselect and pointerdown leaks', () => {
    const callbacks = makeCallbacks();
    const hud = new PlayroomHud(container, 'rex_baby', callbacks);
    hud.show(true, 'handheld');

    const handheldRoot = hud.getHandheldOverlayRoot();
    const parentPointerDown = vi.fn<() => void>();
    handheldRoot.addEventListener('pointerdown', parentPointerDown);

    // 1. Static handheld dock button
    const funBtn = handheldRoot.querySelector('[data-hud-el="fun-toggle"]') as HTMLButtonElement;
    const xrEvt = new Event('beforexrselect', { bubbles: true, cancelable: true });
    funBtn.dispatchEvent(xrEvt);
    expect(xrEvt.defaultPrevented).toBe(true);

    funBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(parentPointerDown).not.toHaveBeenCalled();

    // 2. Dynamically created tool sub-tray button
    const treatSlot = handheldRoot.querySelector('[data-hud-slot="treats"]') as HTMLButtonElement;
    treatSlot.click();
    const trayBtn = handheldRoot.querySelector('.tool-tray-btn') as HTMLButtonElement;
    expect(trayBtn).not.toBeNull();
    const trayXrEvt = new Event('beforexrselect', { bubbles: true, cancelable: true });
    trayBtn.dispatchEvent(trayXrEvt);
    expect(trayXrEvt.defaultPrevented).toBe(true);
    trayBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(parentPointerDown).not.toHaveBeenCalled();

    // 3. Dynamically created celebration toast action button
    const onToastAction = vi.fn<() => void>();
    hud.showCelebrationToast('Unlocked Hat!', 3000, {
      tone: 'celebration',
      actionLabel: '👑 Try On!',
      onAction: onToastAction,
    });
    const toastBtn = handheldRoot.querySelector('.toast-action-btn') as HTMLButtonElement;
    expect(toastBtn).not.toBeNull();
    const toastXrEvt = new Event('beforexrselect', { bubbles: true, cancelable: true });
    toastBtn.dispatchEvent(toastXrEvt);
    expect(toastXrEvt.defaultPrevented).toBe(true);
    toastBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(parentPointerDown).not.toHaveBeenCalled();

    toastBtn.click();
    expect(onToastAction).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it('computes clearWearablesBtn visibility from effective in-season outfit count (ignoring hidden winter items off-season)', () => {
    const callbacks = makeCallbacks();
    const hud = new PlayroomHud(container, 'rex_baby', callbacks);
    const desktopRoot = container.querySelector('.desktop-hud') as HTMLDivElement;
    const clearBtn = desktopRoot.querySelector('[data-hud-el="clear-wearables"]') as HTMLButtonElement;

    const profile = makeHatchedProfile('rex_baby');
    profile.unlockedWearables = ['santa_hat', 'santa_cloak', 'santa_beard', 'cozy_scarf', 'explorer_hat'];
    profile.equippedHat = 'santa_hat';
    profile.equippedNeck = 'santa_cloak';
    profile.equippedFace = 'santa_beard';

    // In winter, all 3 Santa pieces are active -> clear button is visible
    hud.setWinterMode(true);
    hud.syncProfileUnlocks(profile);
    expect(clearBtn.classList.contains('hidden')).toBe(false);

    // Off-season (Mar-Nov), all 3 Santa pieces are hidden -> effective equipped count is 0 -> clear button hidden
    hud.setWinterMode(false);
    hud.syncProfileUnlocks(profile);
    expect(clearBtn.classList.contains('hidden')).toBe(true);

    // Equip 1 non-winter + 2 winter -> off-season effective count is 1 -> still hidden (< 2)
    profile.equippedNeck = 'cozy_scarf';
    hud.syncProfileUnlocks(profile);
    expect(clearBtn.classList.contains('hidden')).toBe(true);

    // Equip 2 non-winter pieces -> off-season effective count is 2 -> clear button visible
    profile.equippedHat = 'explorer_hat';
    hud.syncProfileUnlocks(profile);
    expect(clearBtn.classList.contains('hidden')).toBe(false);

    clearBtn.click();
    expect(callbacks.onClearWearables).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it('requires a 2-tap confirmation on Reset Egg and auto-disarms after timeout', () => {
    const callbacks = makeCallbacks();
    const hud = new PlayroomHud(container, 'rex_baby', callbacks);
    hud.show(true, 'desktop');

    const desktopRoot = container.querySelector('.desktop-hud') as HTMLDivElement;
    const resetBtn = desktopRoot.querySelector('[data-hud-el="reset-egg"]') as HTMLButtonElement;

    // 1st click arms without triggering reset
    resetBtn.click();
    expect(callbacks.onResetEgg).not.toHaveBeenCalled();
    expect(resetBtn.classList.contains('armed')).toBe(true);
    expect(resetBtn.textContent).toContain('Confirm Reset');

    // Timeout disarms automatically
    vi.advanceTimersByTime(4300);
    expect(resetBtn.classList.contains('armed')).toBe(false);
    expect(callbacks.onResetEgg).not.toHaveBeenCalled();

    // Two clicks within window confirms reset
    resetBtn.click();
    resetBtn.click();
    expect(callbacks.onResetEgg).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it('switches Fun Drawer tabs and hides Room tab in Little Explorer mode', () => {
    const callbacks = makeCallbacks();
    const hud = new PlayroomHud(container, 'rex_baby', callbacks);
    hud.show(true, 'handheld');

    const handheldRoot = hud.getHandheldOverlayRoot();
    const funToggle = handheldRoot.querySelector('[data-hud-el="fun-toggle"]') as HTMLButtonElement;
    const funDrawer = handheldRoot.querySelector('[data-hud-el="fun-drawer"]') as HTMLDivElement;
    const dressupTab = handheldRoot.querySelector('[data-hud-fun-tab="dressup"]') as HTMLButtonElement;
    const roomTab = handheldRoot.querySelector('[data-hud-fun-tab="room"]') as HTMLButtonElement;
    const playPanel = handheldRoot.querySelector('[data-hud-fun-panel="play"]') as HTMLDivElement;
    const dressupPanel = handheldRoot.querySelector('[data-hud-fun-panel="dressup"]') as HTMLDivElement;
    const roomPanel = handheldRoot.querySelector('[data-hud-fun-panel="room"]') as HTMLDivElement;

    funToggle.click();
    expect(funDrawer.classList.contains('hidden')).toBe(false);
    expect(playPanel.classList.contains('hidden')).toBe(false);

    dressupTab.click();
    expect(dressupPanel.classList.contains('hidden')).toBe(false);
    expect(playPanel.classList.contains('hidden')).toBe(true);

    roomTab.click();
    expect(roomPanel.classList.contains('hidden')).toBe(false);

    // Enabling Little Explorer hides Room tab and falls back to Play panel
    hud.setLittleExplorerMode(true);
    expect(roomTab.classList.contains('hidden')).toBe(true);
    expect(playPanel.classList.contains('hidden')).toBe(false);
    expect(roomPanel.classList.contains('hidden')).toBe(true);

    hud.dispose();
  });

  it('cleans up DOM nodes, Escape key listeners, and guards late async callbacks on dispose()', async () => {
    const speciesDeferred = createDeferred<void>();
    const playdateDeferred = createDeferred<boolean>();
    const callbacks = makeCallbacks({
      onSelectSpecies: vi.fn<PlayroomHudCallbacks['onSelectSpecies']>(() => speciesDeferred.promise),
      onTogglePlaydate: vi.fn<PlayroomHudCallbacks['onTogglePlaydate']>(() => playdateDeferred.promise),
      onTogglePlaydateMember: undefined,
    });
    const hud = new PlayroomHud(container, 'rex_baby', callbacks);
    hud.show(true, 'desktop');

    const desktopRoot = container.querySelector('.desktop-hud') as HTMLDivElement;
    const funToggle = desktopRoot.querySelector('[data-hud-el="fun-toggle"]') as HTMLButtonElement;
    funToggle.click();

    // Kick off async species switch and playdate toggle, then dispose before they settle
    const pteroBtn = desktopRoot.querySelector('[data-hud-species="ptero_mini"]') as HTMLButtonElement;
    pteroBtn.click();
    const playdateBtn = desktopRoot.querySelector('[data-hud-el="playdate-btn"]') as HTMLButtonElement;
    playdateBtn.click();

    hud.dispose();
    // Idempotent second dispose
    hud.dispose();

    expect(container.querySelector('.desktop-hud')).toBeNull();
    expect(container.querySelector('#xr-dom-overlay')).toBeNull();

    // Settling pending promises after dispose must not throw or mutate state
    speciesDeferred.resolve(undefined);
    playdateDeferred.resolve(true);
    await Promise.resolve();
    await Promise.resolve();

    // Escape after dispose should be a harmless no-op
    expect(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))).not.toThrow();
  });
});
