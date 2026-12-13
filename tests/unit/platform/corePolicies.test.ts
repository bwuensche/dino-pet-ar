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
  isConsumableTreatKind,
  shouldFlickLaunchCarryItem,
  shouldPromoteQuickTapToCarry,
  stepHeldItemTracking,
  XR_OCCLUSION_GRACE_SEC,
  type HeldItemState,
} from '../../../src/core/input/xrHeldItem.ts';
import {
  clearGrownUpPrefs,
  CozyBreakTimer,
  DEFAULT_GROWNUP_PREFS,
  GROWNUP_PREFS_KEY,
  loadGrownUpPrefs,
  persistGrownUpPrefs,
} from '../../../src/core/persistence/grownUpPrefsStore.ts';
import type { StorageLike } from '../../../src/core/persistence/saveStore.ts';
import {
  derivePlaySessionMode,
  isActivePlaySessionMode,
  isLiveArSessionMode,
  requiresMobileArThermalCap,
  shouldHideEntitiesUntilPlaced,
  uses3DLivingRoomEnvironment,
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

describe('Quest 3 Held-Item & Quick Ring Dwell Rules (src/core/input/xrHeldItem.ts)', () => {
  it('enforces 280 ms hand-tracking occlusion grace before dropping', () => {
    const item: HeldItemState = {
      kind: 'berry',
      side: 'right',
      mode: 'pinch',
      heldElapsed: 0.5,
      lostTrackTime: 0,
    };
    expect(stepHeldItemTracking(item, Number.NaN, false)).toBe('occluded');
    expect(item.lostTrackTime).toBe(0);
    expect(stepHeldItemTracking(item, 0.15, false)).toBe('occluded');
    expect(stepHeldItemTracking(item, 0.05, true)).toBe('tracked');
    expect(item.lostTrackTime).toBe(0);
    expect(stepHeldItemTracking(item, XR_OCCLUSION_GRACE_SEC + 0.01, false)).toBe('drop');
  });

  it('promotes quick slow pinch-taps to carry mode and distinguishes carry flick thresholds', () => {
    const quickTap: HeldItemState = {
      kind: 'ball',
      side: 'right',
      mode: 'pinch',
      heldElapsed: 0.12,
      lostTrackTime: 0,
    };
    expect(shouldPromoteQuickTapToCarry(quickTap, 0.2)).toBe(true);
    expect(shouldPromoteQuickTapToCarry(quickTap, 0.9)).toBe(false);

    const carriedBall: HeldItemState = { ...quickTap, mode: 'carry', heldElapsed: 0.5 };
    expect(shouldFlickLaunchCarryItem(carriedBall, 1.45)).toBe(false);
    expect(shouldFlickLaunchCarryItem(carriedBall, 1.65)).toBe(true);

    const carriedFish: HeldItemState = { ...carriedBall, kind: 'fish' };
    expect(shouldFlickLaunchCarryItem(carriedFish, 1.45)).toBe(true);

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

  it('derives session modes cleanly and enforces thermal caps + unplaced AR hiding + 3D room non-hijack', () => {
    const base = {
      menuShowcaseActive: false,
      isArActive: false,
      isHandheldAr: false,
      isCameraArActive: false,
      isPhotoPlayroomActive: false,
      isTouchLivingRoom: false,
      desktopPhotoBackdropActive: false,
      arNestPlaced: false,
      tabletLockingFloorForScan: false,
      tabletScanningRoom: false,
      tabletPlacingNest: false,
      questScanningRoom: false,
    };

    const menu = derivePlaySessionMode({ ...base, menuShowcaseActive: true });
    expect(menu.kind).toBe('menu_showcase');
    expect(isActivePlaySessionMode(menu)).toBe(false);

    const desktop3d = derivePlaySessionMode(base);
    expect(desktop3d).toEqual({ kind: 'desktop_3d', photoBackdrop: false });
    expect(uses3DLivingRoomEnvironment(desktop3d)).toBe(true);
    expect(requiresMobileArThermalCap(desktop3d)).toBe(false);

    const handheld = derivePlaySessionMode({
      ...base,
      isArActive: true,
      isHandheldAr: true,
      tabletLockingFloorForScan: true,
    });
    expect(handheld).toEqual({ kind: 'xr_handheld', scanPhase: 'lock_floor', nestPlaced: false });
    expect(isLiveArSessionMode(handheld)).toBe(true);
    expect(requiresMobileArThermalCap(handheld)).toBe(true);
    expect(shouldHideEntitiesUntilPlaced(handheld)).toBe(true);

    const questReady = derivePlaySessionMode({ ...base, isArActive: true, arNestPlaced: true });
    expect(questReady).toEqual({ kind: 'xr_quest', scanPhase: 'ready', nestPlaced: true });
    expect(requiresMobileArThermalCap(questReady)).toBe(false);
    expect(shouldHideEntitiesUntilPlaced(questReady)).toBe(false);
  });
});
