import { describe, expect, it } from 'vitest';
import { BAND_JAM_STEP_SEC, BAND_JAM_TOTAL_STEPS } from '../../../src/core/audio/bandJamMusic.ts';
import {
  BAND_BEAT_DEBOUNCE_MS,
  BAND_SOLO_DURATION_SEC,
  BandJamSequencer,
  type BandSequencerPose,
} from '../../../src/core/audio/bandJamSequencer.ts';
import { DESKTOP_SHORTCUTS, resolveDesktopShortcut } from '../../../src/core/input/desktopShortcuts.ts';
import {
  getQuickRingDwellSec,
  HELD_ITEM_TO_GIMMICK,
  HeldItemController,
  isConsumableTreatKind,
  XR_BUBBLE_WAND_FAST_INTERVAL_SEC,
  XR_BUBBLE_WAND_INITIAL_DELAY_SEC,
  XR_BUBBLE_WAND_SLOW_INTERVAL_SEC,
  XR_CARRY_TO_PINCH_MIN_ELAPSED_SEC,
  XR_DROP_REGRAB_COOLDOWN_SEC,
  XR_OCCLUSION_GRACE_SEC,
} from '../../../src/core/input/xrHeldItem.ts';
import {
  clearGrownUpPrefs,
  DEFAULT_GROWNUP_PREFS,
  GROWNUP_PREFS_KEY,
  loadGrownUpPrefs,
  persistGrownUpPrefs,
} from '../../../src/core/persistence/grownUpPrefsStore.ts';
import type { StorageLike } from '../../../src/core/persistence/saveStore.ts';
import {
  CozyBreakTimer,
  isActivePlaySessionMode,
  isArNestPlacedMode,
  isDesktopInteractiveSessionMode,
  isHandheldOverlaySessionMode,
  isLiveArSessionMode,
  isRoomScanActiveMode,
  isTabletPlacingNestMode,
  isWebXrSessionMode,
  requiresMobileArThermalCap,
  resolveTargetPixelRatio,
  resolveXrFramebufferScaleFactor,
  shouldHideEntitiesUntilPlaced,
  uses3DLivingRoomEnvironment,
  usesPhotoRoomBackdrop,
  type PlaySessionMode,
} from '../../../src/core/platform/sessionState.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('GrownUpPrefs & CozyBreakTimer (src/core/persistence/grownUpPrefsStore.ts)', () => {
  it('sanitizes out-of-range volume, invalid break intervals, and malformed JSON', () => {
    const storage = createMemoryStorage();
    expect(loadGrownUpPrefs(storage)).toEqual(DEFAULT_GROWNUP_PREFS);

    storage.setItem(GROWNUP_PREFS_KEY, '{bad json');
    expect(loadGrownUpPrefs(storage)).toEqual(DEFAULT_GROWNUP_PREFS);

    storage.setItem(
      GROWNUP_PREFS_KEY,
      JSON.stringify({
        volume01: 4.2,
        breakTimerMin: 99,
        littleExplorerMode: true,
        preferredPlayMode: 'photo_room',
      }),
    );
    expect(loadGrownUpPrefs(storage)).toEqual({
      volume01: 1,
      breakTimerMin: 0,
      littleExplorerMode: true,
      preferredPlayMode: 'photo_room',
    });

    persistGrownUpPrefs(storage, {
      volume01: 0.5,
      breakTimerMin: 15,
      littleExplorerMode: false,
      preferredPlayMode: 'room_3d',
    });
    expect(loadGrownUpPrefs(storage)).toEqual({
      volume01: 0.5,
      breakTimerMin: 15,
      littleExplorerMode: false,
      preferredPlayMode: 'room_3d',
    });

    clearGrownUpPrefs(storage);
    expect(loadGrownUpPrefs(storage)).toEqual(DEFAULT_GROWNUP_PREFS);
  });

  it('triggers CozyBreakTimer once per active play session, ignores NaN/negative dt, and resets when leaving play', () => {
    const timer = new CozyBreakTimer();
    expect(timer.step(Number.NaN, true, 10)).toBe(false);
    expect(timer.step(-5, true, 10)).toBe(false);
    expect(timer.getElapsedSec()).toBe(0);
    expect(timer.step(599, true, 10)).toBe(false);
    expect(timer.step(2, true, 10)).toBe(true);
    expect(timer.hasPrompted()).toBe(true);
    expect(timer.step(60, true, 10)).toBe(false);

    // Returning to menu resets the session timer cleanly
    expect(timer.step(0.016, false, 10)).toBe(false);
    expect(timer.getElapsedSec()).toBe(0);
    expect(timer.hasPrompted()).toBe(false);
  });
});

describe('BandJamSequencer (src/core/audio/bandJamSequencer.ts)', () => {
  const poses: BandSequencerPose[] = [
    { speciesId: 'rex_baby', arrived: true, x: 0, y: 0, z: 0 },
    { speciesId: 'trike_baby', arrived: true, x: 0.5, y: 0, z: 0 },
  ];

  it('advances 120 BPM steps, caps catch-up at 2 steps/frame, debounces beats & decays solo spotlight', () => {
    const seq = new BandJamSequencer();
    seq.start();
    expect(seq.isActive()).toBe(true);

    // Accepts first beat immediately even when nowMs < BAND_BEAT_DEBOUNCE_MS, then debounces at 140 ms
    expect(seq.triggerBeat(50, 'rex_baby')).toBe(true);
    expect(seq.getSoloSpecies()).toBe('rex_baby');
    expect(seq.triggerBeat(50 + BAND_BEAT_DEBOUNCE_MS - 10, 'trike_baby')).toBe(false);
    expect(seq.getSoloSpecies()).toBe('rex_baby');

    // Negative / non-finite dt is ignored without poisoning accumulator
    const badSteps: number[] = [];
    seq.step(Number.NaN, poses, (_p, _ev, stepIdx) => {
      badSteps.push(stepIdx);
    });
    seq.step(-1, poses, (_p, _ev, stepIdx) => {
      badSteps.push(stepIdx);
    });
    expect(badSteps).toEqual([]);

    // Large dt spike is capped to 2 steps/frame AND clears residual backlog so next tiny tick doesn't burst
    const seenSteps: number[] = [];
    seq.step(BAND_JAM_STEP_SEC * 10, poses, (_p, _ev, stepIdx) => {
      seenSteps.push(stepIdx);
    });
    expect(seq.getStepIndex()).toBe(2 % BAND_JAM_TOTAL_STEPS);
    expect(seenSteps.length).toBeGreaterThan(0);

    const followUpSteps: number[] = [];
    seq.step(0.01, poses, (_p, _ev, stepIdx) => {
      followUpSteps.push(stepIdx);
    });
    expect(followUpSteps).toEqual([]);

    // Solo spotlight expires cleanly after BAND_SOLO_DURATION_SEC
    seq.step(
      BAND_SOLO_DURATION_SEC + 0.1,
      [{ speciesId: 'rex_baby', arrived: false, x: 0, y: 0, z: 0 }],
      () => {
        // no-op
      },
    );
    expect(seq.getSoloSpecies()).toBeNull();

    // Stop reports wasActive once
    expect(seq.stop()).toBe(true);
    expect(seq.stop()).toBe(false);
  });
});

describe('HeldItemController & Quick Ring Dwell Rules (src/core/input/xrHeldItem.ts)', () => {
  it('enforces 280 ms hand-tracking occlusion grace before dropping and manages dropRegrabCooldown', () => {
    const ctrl = new HeldItemController();
    expect(ctrl.isHolding()).toBe(false);
    expect(ctrl.getCurrent()).toBeNull();
    expect(ctrl.canGrabFloorItem()).toBe(true);

    ctrl.pickup('berry', 'right', 'pinch');
    expect(ctrl.isHolding()).toBe(true);
    expect(ctrl.canGrabFloorItem()).toBe(false);
    expect(ctrl.isHoldingGimmick('treat')).toBe(true);

    // Non-finite / negative dt while occluded does not poison lostTrackTime
    const rNan = ctrl.step(Number.NaN, { tracked: false, pinching: true, pinchJustStarted: false, speed: 0 });
    expect(rNan.kind).toBe('none');
    expect(ctrl.getCurrent()?.lostTrackTime).toBe(0);

    // Partial occlusion (< 280 ms) stays held, and re-tracking resets lostTrackTime
    const rOccluded = ctrl.step(0.15, { tracked: false, pinching: true, pinchJustStarted: false, speed: 0 });
    expect(rOccluded.kind).toBe('none');
    expect(rOccluded).toBe(rNan); // zero-GC pre-allocated 'none' object reused
    expect(ctrl.getCurrent()?.lostTrackTime).toBeCloseTo(0.15, 5);

    const rTracked = ctrl.step(0.05, { tracked: true, pinching: true, pinchJustStarted: false, speed: 0.1 });
    expect(rTracked.kind).toBe('sync_pose');
    expect(ctrl.getCurrent()?.lostTrackTime).toBe(0);

    // Exceeding 280 ms grace drops the item, clears holding, and starts dropRegrabCooldown
    const rDrop = ctrl.step(XR_OCCLUSION_GRACE_SEC + 0.01, {
      tracked: false,
      pinching: true,
      pinchJustStarted: false,
      speed: 0,
    });
    expect(rDrop).toEqual({ kind: 'drop', itemKind: 'berry', side: 'right', mode: 'pinch' });
    expect(rDrop).toBe(rTracked); // zero-GC pre-allocated command object reused
    expect(ctrl.isHolding()).toBe(false);
    expect(ctrl.getCurrent()).toBeNull();
    expect(ctrl.canGrabFloorItem()).toBe(false);
    expect(ctrl.getDropRegrabCooldown()).toBeCloseTo(XR_DROP_REGRAB_COOLDOWN_SEC, 5);

    // Stepping while empty ticks down dropRegrabCooldown until floor grabs unlock
    ctrl.step(0.15, { tracked: true, pinching: false, pinchJustStarted: false, speed: 0 });
    expect(ctrl.canGrabFloorItem()).toBe(false);
    ctrl.step(XR_DROP_REGRAB_COOLDOWN_SEC, {
      tracked: true,
      pinching: false,
      pinchJustStarted: false,
      speed: 0,
    });
    expect(ctrl.canGrabFloorItem()).toBe(true);
  });

  it('handles quick-tap carry promotion, carry->pinch re-grab, and pinch release throws', () => {
    const ctrl = new HeldItemController();

    // 1. Brief slow pinch release (< 240 ms, < 0.55 m/s) promotes cleanly to 'carry'
    ctrl.pickup('ball', 'right', 'pinch');
    const promoted = ctrl.step(0.12, { tracked: true, pinching: false, pinchJustStarted: false, speed: 0.2 });
    expect(promoted).toEqual({ kind: 'promoted_to_carry', itemKind: 'ball', side: 'right', mode: 'carry' });
    expect(ctrl.getCurrent()?.mode).toBe('carry');

    // 2. Pinching again while carrying switches smoothly back to 'pinch' and clamps heldElapsed >= 0.28 s
    const switched = ctrl.step(0.02, { tracked: true, pinching: true, pinchJustStarted: true, speed: 0.1 });
    expect(switched).toEqual({
      kind: 'mode_switched_to_pinch',
      itemKind: 'ball',
      side: 'right',
      mode: 'pinch',
    });
    expect(ctrl.getCurrent()?.mode).toBe('pinch');
    expect(ctrl.getCurrent()?.heldElapsed).toBeGreaterThanOrEqual(XR_CARRY_TO_PINCH_MIN_ELAPSED_SEC);

    // 3. Releasing immediately after carry->pinch re-grab throws (does NOT bounce back to carry!)
    const thrown = ctrl.step(0.02, { tracked: true, pinching: false, pinchJustStarted: false, speed: 0.1 });
    expect(thrown).toEqual({ kind: 'release_throw', itemKind: 'ball', side: 'right', mode: 'pinch' });
    expect(ctrl.isHolding()).toBe(false);
    expect(ctrl.canGrabFloorItem()).toBe(false);

    // 4. Fast quick pinch release (>= 0.55 m/s) throws directly instead of promoting to carry
    ctrl.pickup('ball', 'left', 'pinch');
    const fastRelease = ctrl.step(0.1, {
      tracked: true,
      pinching: false,
      pinchJustStarted: false,
      speed: 0.9,
    });
    expect(fastRelease).toEqual({ kind: 'release_throw', itemKind: 'ball', side: 'left', mode: 'pinch' });
    expect(ctrl.isHolding()).toBe(false);
  });

  it('distinguishes carry-flick launch thresholds across ball, fish/snowball/amber, and non-flickable treats', () => {
    const ctrl = new HeldItemController();

    // Ball requires heldElapsed > 0.35 s and speed > 1.55 m/s
    ctrl.pickup('ball', 'right', 'carry');
    expect(ctrl.step(0.2, { tracked: true, pinching: false, pinchJustStarted: false, speed: 2.0 }).kind).toBe(
      'sync_pose',
    );
    expect(
      ctrl.step(0.25, { tracked: true, pinching: false, pinchJustStarted: false, speed: 1.45 }).kind,
    ).toBe('sync_pose');
    expect(ctrl.step(0.05, { tracked: true, pinching: false, pinchJustStarted: false, speed: 1.65 })).toEqual(
      { kind: 'flick_launch', itemKind: 'ball', side: 'right', mode: 'carry' },
    );
    expect(ctrl.isHolding()).toBe(false);
    expect(ctrl.canGrabFloorItem()).toBe(false);

    // Fish / snowball / amber use the lower 1.35 m/s flick threshold
    ctrl.pickup('fish', 'right', 'carry');
    ctrl.step(0.4, { tracked: true, pinching: false, pinchJustStarted: false, speed: 0.2 });
    expect(ctrl.step(0.05, { tracked: true, pinching: false, pinchJustStarted: false, speed: 1.45 })).toEqual(
      { kind: 'flick_launch', itemKind: 'fish', side: 'right', mode: 'carry' },
    );

    // Non-flickable carried items (e.g. berry, tug_rope) stay in carry pose even on fast hand waves
    ctrl.pickup('berry', 'right', 'carry');
    ctrl.step(0.4, { tracked: true, pinching: false, pinchJustStarted: false, speed: 0.2 });
    expect(
      ctrl.step(0.05, { tracked: true, pinching: false, pinchJustStarted: false, speed: 2.2 }).kind,
    ).toBe('sync_pose');
    expect(ctrl.isHolding()).toBe(true);
  });

  it('drives bubble wand streaming cadence, stops cleanly without cooldown, and guards clearIfMatchesGimmick', () => {
    const ctrl = new HeldItemController();
    ctrl.pickup('bubbles', 'right', 'pinch');

    // Before initial 0.14 s delay expires -> no emission yet
    expect(ctrl.step(0.08, { tracked: true, pinching: true, pinchJustStarted: false, speed: 0.3 }).kind).toBe(
      'none',
    );

    // Moving hand after delay emits bubbles and schedules slow 0.20 s cadence (speed <= 0.45 m/s)
    expect(
      ctrl.step(XR_BUBBLE_WAND_INITIAL_DELAY_SEC, {
        tracked: true,
        pinching: true,
        pinchJustStarted: false,
        speed: 0.3,
      }),
    ).toEqual({ kind: 'emit_bubbles', itemKind: 'bubbles', side: 'right', mode: 'pinch' });
    expect(ctrl.getCurrent()?.bubbleEmitTimer).toBeCloseTo(XR_BUBBLE_WAND_SLOW_INTERVAL_SEC, 5);

    // Fast wave (> 0.45 m/s) switches to fast 0.10 s cadence
    expect(
      ctrl.step(XR_BUBBLE_WAND_SLOW_INTERVAL_SEC, {
        tracked: true,
        pinching: true,
        pinchJustStarted: false,
        speed: 0.7,
      }).kind,
    ).toBe('emit_bubbles');
    expect(ctrl.getCurrent()?.bubbleEmitTimer).toBeCloseTo(XR_BUBBLE_WAND_FAST_INTERVAL_SEC, 5);

    // Unpinching ends bubble wand cleanly without triggering dropRegrabCooldown
    expect(
      ctrl.step(0.05, { tracked: true, pinching: false, pinchJustStarted: false, speed: 0.1 }).kind,
    ).toBe('none');
    expect(ctrl.isHolding()).toBe(false);
    expect(ctrl.canGrabFloorItem()).toBe(true);

    // Tambourine stays held even when occluded/unpinched, and clearIfMatchesGimmick only clears matching gimmick
    ctrl.pickup('tambourine', 'right', 'carry');
    expect(ctrl.step(1.0, { tracked: false, pinching: false, pinchJustStarted: false, speed: 0 }).kind).toBe(
      'sync_pose',
    );
    expect(ctrl.clearIfMatchesGimmick('fetch_ball')).toBe(false);
    expect(ctrl.isHolding()).toBe(true);
    expect(ctrl.clearIfMatchesGimmick('band_jam')).toBe(true);
    expect(ctrl.isHolding()).toBe(false);

    expect(getQuickRingDwellSec('species')).toBe(0.38);
    expect(getQuickRingDwellSec('ball')).toBe(0.16);
    expect(Object.keys(HELD_ITEM_TO_GIMMICK)).toHaveLength(14);
    expect(isConsumableTreatKind('berry')).toBe(true);
    expect(isConsumableTreatKind('tug_rope')).toBe(false);
  });
});

describe('Desktop Shortcuts & PlaySessionMode (desktopShortcuts.ts, sessionState.ts)', () => {
  it('resolves every uppercase & lowercase shortcut key uniquely', () => {
    const keys = new Set<string>();
    for (const spec of DESKTOP_SHORTCUTS) {
      expect(keys.has(spec.key)).toBe(false);
      keys.add(spec.key);
      expect(resolveDesktopShortcut(spec.key)).toEqual(spec.action);
      expect(resolveDesktopShortcut(spec.key.toLowerCase())).toEqual(spec.action);
    }
    expect(resolveDesktopShortcut('Escape')).toBeNull();
  });

  it('enforces canonical PlaySessionMode predicates, thermal caps, 3D room non-hijack, and unified AR placement/scan visibility', () => {
    const menu: PlaySessionMode = { kind: 'menu_showcase' };
    expect(isActivePlaySessionMode(menu)).toBe(false);
    expect(isLiveArSessionMode(menu)).toBe(false);
    expect(isWebXrSessionMode(menu)).toBe(false);
    expect(isHandheldOverlaySessionMode(menu)).toBe(false);
    expect(uses3DLivingRoomEnvironment(menu)).toBe(true);
    expect(shouldHideEntitiesUntilPlaced(menu)).toBe(false);

    const desktop3d: PlaySessionMode = { kind: 'desktop_3d', photoBackdrop: false };
    expect(isActivePlaySessionMode(desktop3d)).toBe(true);
    expect(isDesktopInteractiveSessionMode(desktop3d)).toBe(true);
    expect(isHandheldOverlaySessionMode(desktop3d)).toBe(false);
    expect(uses3DLivingRoomEnvironment(desktop3d)).toBe(true);
    expect(usesPhotoRoomBackdrop(desktop3d)).toBe(false);
    expect(requiresMobileArThermalCap(desktop3d)).toBe(false);
    expect(shouldHideEntitiesUntilPlaced(desktop3d)).toBe(false);

    const desktopPhoto: PlaySessionMode = { kind: 'desktop_3d', photoBackdrop: true };
    expect(uses3DLivingRoomEnvironment(desktopPhoto)).toBe(false);
    expect(usesPhotoRoomBackdrop(desktopPhoto)).toBe(true);

    // Touch 3D preview scan hides entities during lock_floor / scanning, stays visible when ready/placing
    const touchScanLock: PlaySessionMode = {
      kind: 'touch_3d',
      photoBackdrop: false,
      scanPhase: 'lock_floor',
    };
    expect(isDesktopInteractiveSessionMode(touchScanLock)).toBe(true);
    expect(isHandheldOverlaySessionMode(touchScanLock)).toBe(true);
    expect(isRoomScanActiveMode(touchScanLock)).toBe(true);
    expect(isTabletPlacingNestMode(touchScanLock)).toBe(true);
    expect(shouldHideEntitiesUntilPlaced(touchScanLock)).toBe(true);

    const touchReady: PlaySessionMode = { kind: 'touch_3d', photoBackdrop: false, scanPhase: 'ready' };
    expect(shouldHideEntitiesUntilPlaced(touchReady)).toBe(false);

    // Photo Playroom stays visible even while moving nest
    const photoMoving: PlaySessionMode = { kind: 'photo_playroom', placingNest: true };
    expect(isHandheldOverlaySessionMode(photoMoving)).toBe(true);
    expect(usesPhotoRoomBackdrop(photoMoving)).toBe(true);
    expect(isTabletPlacingNestMode(photoMoving)).toBe(true);
    expect(isArNestPlacedMode(photoMoving)).toBe(true);
    expect(shouldHideEntitiesUntilPlaced(photoMoving)).toBe(false);

    // iOS Camera AR hides before first placement, keeps already-placed nest visible during Move Nest
    const camStartup: PlaySessionMode = { kind: 'camera_ar', nestPlaced: false, placingNest: true };
    expect(isLiveArSessionMode(camStartup)).toBe(true);
    expect(isWebXrSessionMode(camStartup)).toBe(false);
    expect(requiresMobileArThermalCap(camStartup)).toBe(true);
    expect(shouldHideEntitiesUntilPlaced(camStartup)).toBe(true);

    const camMoveNest: PlaySessionMode = { kind: 'camera_ar', nestPlaced: true, placingNest: true };
    expect(isTabletPlacingNestMode(camMoveNest)).toBe(true);
    expect(shouldHideEntitiesUntilPlaced(camMoveNest)).toBe(false);

    // Android Handheld AR: lock_floor & scanning hide (even if placed), startup placing hides, Move Nest keeps visible
    const handheldLock: PlaySessionMode = {
      kind: 'xr_handheld',
      scanPhase: 'lock_floor',
      nestPlaced: false,
      hasDomOverlay: true,
    };
    expect(isLiveArSessionMode(handheldLock)).toBe(true);
    expect(isWebXrSessionMode(handheldLock)).toBe(true);
    expect(isHandheldOverlaySessionMode(handheldLock)).toBe(true);
    expect(requiresMobileArThermalCap(handheldLock)).toBe(true);
    expect(shouldHideEntitiesUntilPlaced(handheldLock)).toBe(true);

    const handheldRescan: PlaySessionMode = {
      kind: 'xr_handheld',
      scanPhase: 'scanning',
      nestPlaced: true,
      hasDomOverlay: true,
    };
    expect(shouldHideEntitiesUntilPlaced(handheldRescan)).toBe(true);

    const handheldMovePlaced: PlaySessionMode = {
      kind: 'xr_handheld',
      scanPhase: 'placing',
      nestPlaced: true,
      hasDomOverlay: false,
    };
    expect(isHandheldOverlaySessionMode(handheldMovePlaced)).toBe(false);
    expect(shouldHideEntitiesUntilPlaced(handheldMovePlaced)).toBe(false);

    // Meta Quest 3: awaiting initial placement or scanning hides; ready shows; no mobile thermal cap
    const questAwaiting: PlaySessionMode = { kind: 'xr_quest', scanPhase: 'placing', nestPlaced: false };
    expect(requiresMobileArThermalCap(questAwaiting)).toBe(false);
    expect(shouldHideEntitiesUntilPlaced(questAwaiting)).toBe(true);

    const questScanning: PlaySessionMode = { kind: 'xr_quest', scanPhase: 'scanning', nestPlaced: true };
    expect(shouldHideEntitiesUntilPlaced(questScanning)).toBe(true);

    const questReady: PlaySessionMode = { kind: 'xr_quest', scanPhase: 'ready', nestPlaced: true };
    expect(shouldHideEntitiesUntilPlaced(questReady)).toBe(false);
  });

  it('caps handheld DPR & WebXR framebuffer scale factor while preserving Desktop 2x & Quest 1.0x', () => {
    expect(
      resolveTargetPixelRatio({ devicePixelRatio: 2, isHandheldDevice: false, hardwareConcurrency: 4 }),
    ).toBe(2);
    expect(
      resolveTargetPixelRatio({ devicePixelRatio: 3, isHandheldDevice: false, hardwareConcurrency: 10 }),
    ).toBe(2);
    expect(
      resolveTargetPixelRatio({ devicePixelRatio: 2, isHandheldDevice: true, hardwareConcurrency: 4 }),
    ).toBe(1.25);
    expect(
      resolveTargetPixelRatio({ devicePixelRatio: 3, isHandheldDevice: true, hardwareConcurrency: 6 }),
    ).toBe(1.5);
    expect(
      resolveXrFramebufferScaleFactor({
        devicePixelRatio: 2,
        isHandheldSession: false,
        hardwareConcurrency: 8,
      }),
    ).toBe(1.0);
    expect(
      resolveXrFramebufferScaleFactor({
        devicePixelRatio: 2,
        isHandheldSession: true,
        hardwareConcurrency: 4,
      }),
    ).toBeCloseTo(0.625, 5);
    expect(
      resolveXrFramebufferScaleFactor({
        devicePixelRatio: 3,
        isHandheldSession: true,
        hardwareConcurrency: 8,
      }),
    ).toBeCloseTo(0.5, 5);
  });
});
