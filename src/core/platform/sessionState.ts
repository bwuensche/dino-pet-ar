/**
 * Pure-TS Play Session Mode State Model (`src/core/platform/sessionState.ts`).
 *
 * Replaces loose multi-boolean session flags with a discriminated `PlaySessionMode` union
 * and pure mode-query / transition predicates (zero Three.js/DOM/WebXR imports, Godot 4 portable).
 */

export type PlayModeChoice = 'auto' | 'live_ar' | 'photo_room' | 'room_3d';

export interface XrCapabilityReport {
  isSecureContext: boolean;
  hasWebXr: boolean;
  arSupported: boolean;
  isHandheldLikely: boolean;
  isAppleMobile: boolean;
  cameraArSupported: boolean;
  reason: string;
}

export type PlaySessionMode =
  | { readonly kind: 'menu_showcase' }
  | { readonly kind: 'desktop_3d'; readonly photoBackdrop: boolean }
  | { readonly kind: 'touch_3d'; readonly photoBackdrop: boolean }
  | { readonly kind: 'photo_playroom' }
  | { readonly kind: 'camera_ar'; readonly nestPlaced: boolean }
  | {
      readonly kind: 'xr_handheld';
      readonly scanPhase: 'lock_floor' | 'scanning' | 'placing' | 'ready';
      readonly nestPlaced: boolean;
    }
  | {
      readonly kind: 'xr_quest';
      readonly scanPhase: 'scanning' | 'placing' | 'ready';
      readonly nestPlaced: boolean;
    };

export function isActivePlaySessionMode(mode: PlaySessionMode): boolean {
  return mode.kind !== 'menu_showcase';
}

export function isLiveArSessionMode(mode: PlaySessionMode): boolean {
  return mode.kind === 'xr_quest' || mode.kind === 'xr_handheld' || mode.kind === 'camera_ar';
}

/**
 * Returns `true` when the live mobile AR thermal cap (`1.5×` DPR, `512²` shadows) applies
 * (Android ARCore handheld WebXR & iOS Safari rear-camera AR).
 */
export function requiresMobileArThermalCap(mode: PlaySessionMode): boolean {
  return mode.kind === 'xr_handheld' || mode.kind === 'camera_ar';
}

/**
 * Explicit `🏠 3D Room` (`desktop_3d` / `touch_3d`) must NEVER be silently redirected to
 * `photo_playroom` even when a saved room photo exists (`LEARNINGS §1.3`).
 */
export function uses3DLivingRoomEnvironment(mode: PlaySessionMode): boolean {
  if (mode.kind === 'menu_showcase') return true;
  if (mode.kind === 'desktop_3d' || mode.kind === 'touch_3d') return !mode.photoBackdrop;
  return false;
}

/**
 * Returns `true` when the Cozy Floor Nest & dinos should remain hidden until initial AR
 * placement finishes (`LEARNINGS §1.2`).
 */
export function shouldHideEntitiesUntilPlaced(mode: PlaySessionMode): boolean {
  if (mode.kind === 'camera_ar' || mode.kind === 'xr_handheld' || mode.kind === 'xr_quest') {
    return !mode.nestPlaced;
  }
  return false;
}

/**
 * Derives a canonical `PlaySessionMode` snapshot from runtime session flags (bridge helper
 * while `SessionController` migrates callers incrementally off individual flags).
 */
export function derivePlaySessionMode(flags: {
  readonly menuShowcaseActive: boolean;
  readonly isArActive: boolean;
  readonly isHandheldAr: boolean;
  readonly isCameraArActive: boolean;
  readonly isPhotoPlayroomActive: boolean;
  readonly isTouchLivingRoom: boolean;
  readonly desktopPhotoBackdropActive: boolean;
  readonly arNestPlaced: boolean;
  readonly tabletLockingFloorForScan: boolean;
  readonly tabletScanningRoom: boolean;
  readonly tabletPlacingNest: boolean;
  readonly questScanningRoom: boolean;
}): PlaySessionMode {
  if (flags.menuShowcaseActive && !flags.isArActive) {
    return { kind: 'menu_showcase' };
  }
  if (flags.isArActive) {
    if (flags.isHandheldAr) {
      const scanPhase = flags.tabletLockingFloorForScan
        ? 'lock_floor'
        : flags.tabletScanningRoom
          ? 'scanning'
          : flags.tabletPlacingNest || !flags.arNestPlaced
            ? 'placing'
            : 'ready';
      return { kind: 'xr_handheld', scanPhase, nestPlaced: flags.arNestPlaced };
    }
    const scanPhase = flags.questScanningRoom ? 'scanning' : !flags.arNestPlaced ? 'placing' : 'ready';
    return { kind: 'xr_quest', scanPhase, nestPlaced: flags.arNestPlaced };
  }
  if (flags.isCameraArActive) {
    return { kind: 'camera_ar', nestPlaced: flags.arNestPlaced };
  }
  if (flags.isPhotoPlayroomActive) {
    return { kind: 'photo_playroom' };
  }
  if (flags.isTouchLivingRoom) {
    return { kind: 'touch_3d', photoBackdrop: flags.desktopPhotoBackdropActive };
  }
  return { kind: 'desktop_3d', photoBackdrop: flags.desktopPhotoBackdropActive };
}
