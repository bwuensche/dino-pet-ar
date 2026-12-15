/**
 * Pure-TS Play Session Mode State Model (`src/core/platform/sessionState.ts`).
 *
 * Canonical discriminated `PlaySessionMode` union and pure mode-query predicates
 * (zero Three.js/DOM/WebXR imports, Godot 4 portable).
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

export type TabletScanPhase = 'lock_floor' | 'scanning' | 'placing' | 'ready';
export type QuestScanPhase = 'scanning' | 'placing' | 'ready';

export type PlaySessionMode =
  | { readonly kind: 'menu_showcase' }
  | { readonly kind: 'desktop_3d'; readonly photoBackdrop: boolean }
  | {
      readonly kind: 'touch_3d';
      readonly photoBackdrop: boolean;
      readonly scanPhase: TabletScanPhase;
    }
  | { readonly kind: 'photo_playroom'; readonly placingNest: boolean }
  | { readonly kind: 'camera_ar'; readonly nestPlaced: boolean; readonly placingNest: boolean }
  | {
      readonly kind: 'xr_handheld';
      readonly scanPhase: TabletScanPhase;
      readonly nestPlaced: boolean;
      readonly hasDomOverlay: boolean;
    }
  | {
      readonly kind: 'xr_quest';
      readonly scanPhase: QuestScanPhase;
      readonly nestPlaced: boolean;
    };

export function isActivePlaySessionMode(mode: PlaySessionMode): boolean {
  return mode.kind !== 'menu_showcase';
}

export function isWebXrSessionMode(mode: PlaySessionMode): boolean {
  return mode.kind === 'xr_quest' || mode.kind === 'xr_handheld';
}

export function isLiveArSessionMode(mode: PlaySessionMode): boolean {
  return mode.kind === 'xr_quest' || mode.kind === 'xr_handheld' || mode.kind === 'camera_ar';
}

export function isDesktopInteractiveSessionMode(mode: PlaySessionMode): boolean {
  return mode.kind === 'desktop_3d' || mode.kind === 'touch_3d';
}

export function isHandheldOverlaySessionMode(mode: PlaySessionMode): boolean {
  switch (mode.kind) {
    case 'touch_3d':
    case 'photo_playroom':
    case 'camera_ar':
      return true;
    case 'xr_handheld':
      return mode.hasDomOverlay;
    case 'menu_showcase':
    case 'desktop_3d':
    case 'xr_quest':
      return false;
  }
}

/**
 * Returns `true` when the live mobile AR thermal cap (`1.5×` DPR, `512²` shadows) applies
 * (Android ARCore handheld WebXR & iOS Safari rear-camera AR).
 */
export function requiresMobileArThermalCap(mode: PlaySessionMode): boolean {
  return mode.kind === 'xr_handheld' || mode.kind === 'camera_ar';
}

export interface PixelRatioPolicyInput {
  readonly devicePixelRatio: number;
  readonly isHandheldDevice: boolean;
  readonly hardwareConcurrency?: number | null;
}

/**
 * Resolves the target WebGLRenderer pixel ratio across Desktop, Smartphones, and Tablets:
 * - Desktop: up to `2.0×` for sharp HiDPI displays
 * - Modern handhelds (6+ cores, iPhone/iPad/flagship Android): capped at `1.5×`
 * - Entry / 4-core handhelds (`hardwareConcurrency <= 4`): capped at `1.25×` (~60% fewer pixels than 2.0×)
 */
export function resolveTargetPixelRatio(input: PixelRatioPolicyInput): number {
  const dpr =
    Number.isFinite(input.devicePixelRatio) && input.devicePixelRatio > 0 ? input.devicePixelRatio : 1;
  if (!input.isHandheldDevice) {
    return Math.min(dpr, 2);
  }
  const cores = input.hardwareConcurrency;
  const handheldCap =
    typeof cores === 'number' && Number.isFinite(cores) && cores > 0 && cores <= 4 ? 1.25 : 1.5;
  return Math.min(dpr, handheldCap);
}

/**
 * Resolves `WebGLRenderer({ antialias })` at startup:
 * Disables costly 4x MSAA on HiDPI handheld devices (`DPR >= 1.75`) where alpha-composited
 * tile-memory MSAA resolves burn ~25-35% GPU bandwidth for negligible visual gain, while keeping
 * MSAA enabled on Desktop displays, 1x screens, and Meta Quest 3.
 */
export function resolveWebGlAntialias(input: {
  readonly devicePixelRatio: number;
  readonly isHandheldDevice: boolean;
}): boolean {
  if (!input.isHandheldDevice) return true;
  const dpr =
    Number.isFinite(input.devicePixelRatio) && input.devicePixelRatio > 0 ? input.devicePixelRatio : 1;
  return dpr < 1.75;
}

export interface XrFramebufferScaleInput {
  readonly devicePixelRatio: number;
  readonly isHandheldSession: boolean;
  readonly hardwareConcurrency?: number | null;
}

/**
 * Resolves `renderer.xr.setFramebufferScaleFactor()` (must be set BEFORE `renderer.xr.setSession()`).
 * In WebXR, `renderer.setPixelRatio()` is ignored by the XR `baseLayer`, so handheld ARCore sessions
 * MUST scale the XR framebuffer explicitly to avoid rendering at full native 2x–3x resolution.
 */
export function resolveXrFramebufferScaleFactor(input: XrFramebufferScaleInput): number {
  if (!input.isHandheldSession) return 1.0;
  const dpr =
    Number.isFinite(input.devicePixelRatio) && input.devicePixelRatio > 0 ? input.devicePixelRatio : 1;
  const targetDpr = resolveTargetPixelRatio({
    devicePixelRatio: dpr,
    isHandheldDevice: true,
    hardwareConcurrency: input.hardwareConcurrency,
  });
  return Math.max(0.5, Math.min(1.0, targetDpr / Math.max(1, dpr)));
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

export function usesPhotoRoomBackdrop(mode: PlaySessionMode): boolean {
  if (mode.kind === 'photo_playroom') return true;
  if (mode.kind === 'desktop_3d' || mode.kind === 'touch_3d') return mode.photoBackdrop;
  return false;
}

export function isLockingFloorForScanMode(mode: PlaySessionMode): boolean {
  return (mode.kind === 'xr_handheld' || mode.kind === 'touch_3d') && mode.scanPhase === 'lock_floor';
}

export function isTabletScanningRoomMode(mode: PlaySessionMode): boolean {
  return (mode.kind === 'xr_handheld' || mode.kind === 'touch_3d') && mode.scanPhase === 'scanning';
}

export function isQuestScanningRoomMode(mode: PlaySessionMode): boolean {
  return mode.kind === 'xr_quest' && mode.scanPhase === 'scanning';
}

export function isRoomScanActiveMode(mode: PlaySessionMode): boolean {
  return isLockingFloorForScanMode(mode) || isTabletScanningRoomMode(mode) || isQuestScanningRoomMode(mode);
}

export function isTabletPlacingNestMode(mode: PlaySessionMode): boolean {
  switch (mode.kind) {
    case 'xr_handheld':
    case 'touch_3d':
      return mode.scanPhase === 'lock_floor' || mode.scanPhase === 'placing';
    case 'camera_ar':
    case 'photo_playroom':
      return mode.placingNest;
    case 'menu_showcase':
    case 'desktop_3d':
    case 'xr_quest':
      return false;
  }
}

export function isArNestPlacedMode(mode: PlaySessionMode): boolean {
  switch (mode.kind) {
    case 'camera_ar':
    case 'xr_handheld':
    case 'xr_quest':
      return mode.nestPlaced;
    case 'photo_playroom':
      return true;
    case 'menu_showcase':
    case 'desktop_3d':
    case 'touch_3d':
      return false;
  }
}

/**
 * Single authoritative visibility rule for the Cozy Floor Nest & dinos (`LEARNINGS §1.2`):
 * - Always hides entities during Guided Room Scan (`lock_floor` / `scanning` on Quest,
 *   Android Handheld AR, or Touch 3D preview scan).
 * - Always hides unplaced AR entities (`!nestPlaced` in `xr_quest`, `xr_handheld`, `camera_ar`)
 *   so a dummy startup origin never floats/drifts before initial placement completes.
 * - Once `nestPlaced === true`, explicit re-placement (`Move Nest` -> `scanPhase: 'placing'`
 *   or `placingNest: true`) keeps the existing nest visible until the new spot is confirmed.
 */
export function shouldHideEntitiesUntilPlaced(mode: PlaySessionMode): boolean {
  if (isRoomScanActiveMode(mode)) return true;
  if (mode.kind === 'camera_ar' || mode.kind === 'xr_handheld' || mode.kind === 'xr_quest') {
    return !mode.nestPlaced;
  }
  return false;
}

/**
 * Zero-GC precautionary Cozy Break Timer: counts elapsed active play seconds and fires
 * once per session when the parent-configured threshold is reached.
 */
export class CozyBreakTimer {
  private elapsedSec = 0;
  private prompted = false;

  public reset(): void {
    this.elapsedSec = 0;
    this.prompted = false;
  }

  public getElapsedSec(): number {
    return this.elapsedSec;
  }

  public hasPrompted(): boolean {
    return this.prompted;
  }

  /**
   * Advances timer by `dt` seconds. Returns `true` on the exact frame the break reminder triggers.
   */
  public step(dt: number, inActivePlaySession: boolean, breakTimerMin: number): boolean {
    if (!inActivePlaySession) {
      this.elapsedSec = 0;
      this.prompted = false;
      return false;
    }
    if (breakTimerMin <= 0 || this.prompted) {
      return false;
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.elapsedSec += safeDt;
    if (this.elapsedSec >= breakTimerMin * 60) {
      this.prompted = true;
      return true;
    }
    return false;
  }
}
