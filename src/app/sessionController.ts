/**
 * Cross-Device Session, Mode State Machine, Lighting & Spatial Scan Controller (`src/app/sessionController.ts`).
 *
 * Deep module owning:
 *  - Canonical `PlaySessionMode` state (`src/core/platform/sessionState.ts`) updated strictly on transitions
 *    (zero per-frame allocations!)
 *  - All 10 play-mode entry/exit transitions across Meta Quest 3 WebXR, Android ARCore Handheld AR,
 *    iPhone/iPad Camera AR, Photo Playroom, Touch 3D Living Room, Desktop Preview & 3D Entry Showcase
 *  - Live 3D Showcase framing, auto-greet emotes & 3-mode backdrop matching (3D Room / Photo / Camera)
 *  - Adaptive lighting presets (Living Room Time-of-Day, Photo Playroom, live Camera/WebXR AR fallback)
 *  - Quest 3 & Android Guided Room Scan, Nest Anchor syncing, reticle placement & saved room library
 *  - Viewport resize & orientation change listeners (`attach()` / `dispose()`).
 */

import * as THREE from 'three';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import { resolveShowcaseBackdropMode } from '../core/hud/kidMenu.ts';
import { DEFAULT_AR_FALLBACK_LIGHTING } from '../core/spatial/lightEstimation.ts';
import {
  getLivingRoomAtmosphere,
  ROOM_TIME_OF_DAY_META,
  ROOM_TIME_OF_DAY_ORDER,
} from '../core/gameplay/livingRoom.ts';
import { resolveQuestAutoNestPosition } from '../core/spatial/nestAnchorPolicy.ts';
import type { DinoClipName } from '../core/brain/petBrain.ts';
import { getPetScale } from '../core/domain/petState.ts';
import { getEffectiveOutfit, getWearableShowcaseHatExtraM } from '../core/domain/wearables.ts';
import { type PhotoRoomCalibration } from '../core/spatial/photoRoomScanner.ts';
import {
  clearPhotoRoom,
  deleteSavedPhotoRoom,
  getActivePhotoRoom,
  loadPhotoRoomLibrary,
  setActivePhotoRoomId,
  upsertPhotoRoom,
  type SavedPhotoRoom,
  type SavedPhotoRoomLibrary,
} from '../core/persistence/photoRoomStore.ts';
import { clampToPlayArea, getNestFrontEntryPoint } from '../core/navigation/roomGraph.ts';
import {
  clearSavedRoomScan,
  hasSavedRoomContent,
  loadSavedRoomScan,
  saveSavedRoomScan,
  type SavedRoomScan,
} from '../core/persistence/roomScanStore.ts';
import {
  isActivePlaySessionMode,
  isArNestPlacedMode,
  isDesktopInteractiveSessionMode,
  isHandheldOverlaySessionMode,
  isLiveArSessionMode,
  isLockingFloorForScanMode,
  isQuestScanningRoomMode,
  isTabletPlacingNestMode,
  isTabletScanningRoomMode,
  isWebXrSessionMode,
  requiresMobileArThermalCap,
  resolveTargetPixelRatio,
  resolveXrFramebufferScaleFactor,
  shouldHideEntitiesUntilPlaced,
  uses3DLivingRoomEnvironment,
  usesPhotoRoomBackdrop,
  type PlaySessionMode,
} from '../core/platform/sessionState.ts';
import {
  computeShowcaseCameraFrame,
  isShowcasePortraitStacked,
  type ShowcaseStageRect,
} from '../core/hud/showcaseCamera.ts';
import type { SpeciesId } from '../core/domain/species.ts';
import { computeForwardFloorSpot } from '../core/input/tabletGestures.ts';
import type { RoomScanPanel3D } from '../render/xrUi/roomScanPanel3D.ts';
import type { EntryScreen } from '../ui/entryScreen.ts';
import { captureAndScanVideoFrameAsync } from '../ui/photoCapture.ts';
import type { PhotoPlayroomModal } from '../ui/photoPlayroomModal.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import { ShowcaseCameraPreview } from '../xr/sessions/cameraArSession.ts';
import { isHandheldArSession, requestArSession } from '../xr/sessions/xrSession.ts';
import type {
  ArHardwarePort,
  CompanionPoolPort,
  LivingRoomPort,
  PlayroomActionsPort,
  RenderContextPort,
  SessionPort,
  ShowcaseFrameState,
  WorldSubsystemsPort,
  XrInteractionsPort,
} from './playroomRuntime.ts';

export type { ShowcaseFrameState };

const SHOWCASE_GREET_EMOTES: Record<SpeciesId, readonly { clip: DinoClipName; dur: number }[]> = {
  rex_baby: [
    { clip: 'happy_hop', dur: 1.05 },
    { clip: 'trick_rawr', dur: 1.35 },
    { clip: 'happy_dance', dur: 1.55 },
    { clip: 'curious_tilt', dur: 1.25 },
  ],
  ptero_mini: [
    { clip: 'happy_hop', dur: 1.05 },
    { clip: 'fly_flap', dur: 1.45 },
    { clip: 'trick_rawr', dur: 1.35 },
    { clip: 'curious_tilt', dur: 1.25 },
  ],
  trike_baby: [
    { clip: 'spar_boop', dur: 1.15 },
    { clip: 'happy_hop', dur: 1.05 },
    { clip: 'spar_paw', dur: 1.25 },
    { clip: 'trick_rawr', dur: 1.35 },
  ],
  brachio_baby: [
    { clip: 'neck_stretch', dur: 1.5 },
    { clip: 'stomp_dance', dur: 1.45 },
    { clip: 'ring_catch', dur: 1.3 },
    { clip: 'curious_tilt', dur: 1.25 },
  ],
};

const SHOWCASE_GREET_SPARKLES: Record<SpeciesId, number[]> = {
  rex_baby: [0x45b7aa, 0xffe37d, 0xffffff],
  ptero_mini: [0xf4c97a, 0xffe37d, 0xffffff],
  trike_baby: [0xd86e46, 0xf0c975, 0xffffff],
  brachio_baby: [0x6da6f2, 0xa78bfa, 0xffe37d, 0xffffff],
};

export interface SessionControllerHost {
  readonly render: RenderContextPort;
  readonly world: Pick<
    WorldSubsystemsPort,
    'roomWorld' | 'eggNest' | 'particles' | 'audio' | 'nestPos' | 'isWinterSeasonActive'
  >;
  readonly livingRoom: Pick<LivingRoomPort, 'livingRoomController'>;
  readonly ar: Pick<
    ArHardwarePort,
    | 'lightingRig'
    | 'quickRing'
    | 'roomScanPanel3D'
    | 'cameraAr'
    | 'photoPlayroom'
    | 'xrLightEstimator'
    | 'guides'
  >;
  readonly pool: Pick<
    CompanionPoolPort,
    | 'roster'
    | 'brain'
    | 'actor'
    | 'activeSlots'
    | 'activeMembers'
    | 'isPlaydateActive'
    | 'getGimmickCtx'
    | 'syncActiveCompanions'
    | 'syncPlaydateUi'
    | 'syncCalendarNow'
  >;
  readonly gimmicks: GimmickCoordinator;
  readonly actions: Pick<PlayroomActionsPort, 'showBondToast' | 'updateHintForState' | 'updateTabletHint'>;
  readonly xr: Pick<XrInteractionsPort, 'clearHeldItem'>;
  readonly entryScreen: EntryScreen;
  readonly hud: PlayroomHud;
  readonly photoPlayroomModal: PhotoPlayroomModal;
}

export interface SessionControllerOptions {
  readonly getShowcaseStageRect: () => ShowcaseStageRect | null;
  readonly onPhotoPreferredInMenu?: () => void;
  readonly closeOverlaysForModeExit?: () => void;
  /** Optional seams for headless Vitest testing (defaults to real WebXR helpers). */
  readonly requestXrSession?: (domOverlayRoot: HTMLElement) => Promise<XRSession>;
  readonly detectHandheldXrSession?: (session: XRSession) => boolean;
  readonly createShowcaseCamera?: (
    container: HTMLElement,
    onFallback: () => void,
  ) => Pick<ShowcaseCameraPreview, 'start' | 'stop' | 'isActive' | 'markPermissionGranted'>;
  readonly nowMs?: () => number;
}

export class SessionController implements SessionPort {
  // Single authoritative session mode (updated strictly on transitions — zero per-frame allocation!)
  private mode: PlaySessionMode = { kind: 'menu_showcase' };

  // Private XR, scan & showcase bookkeeping
  private activeXrSession: XRSession | null = null;
  private xrSessionStartCount = 0;
  private questFloorSnapped = false;
  private questFallbackAutoLoaded = false;
  private questSessionElapsed = 0;
  private questPanelPokeLockUntilMs = 0;
  private tabletScreenPerchOffered = false;
  private savedRoomAppliedInSession = false;
  private lockedScanNestYaw = 0;
  private lastXrFbWidth = 0;
  private lastXrFbHeight = 0;
  private xrOrientationMismatch = false;
  private canPreviewShowcaseCamera = false;
  private isHandheldDevice = false;

  // Private showcase animation state
  private showcaseEmoteClip: DinoClipName = 'idle';
  private showcaseEmoteTimer = 0;
  private showcaseClipNonce = 1;
  private showcaseEmoteCursor = 0;
  private showcaseAutoEmoteTimer = 3.8;
  private showcaseHoverPhase = 0;
  private lastMenuPortraitMode = false;
  private showcaseReframeRaf = 0;

  // Private saved room / photo library state
  private savedRoomScan: SavedRoomScan | null;
  private photoRoomLibrary: SavedPhotoRoomLibrary;
  private savedPhotoRoom: SavedPhotoRoom | null;

  private readonly showcaseCamera: Pick<
    ShowcaseCameraPreview,
    'start' | 'stop' | 'isActive' | 'markPermissionGranted'
  >;

  private resizeAttached = false;

  // Zero-GC reusable scratch containers
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchReticle = new THREE.Vector3();
  private readonly scratchAnchorPos = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchCamFwd = new THREE.Vector3();
  private readonly scratchCamRight = new THREE.Vector3();
  private readonly scratchCamUp = new THREE.Vector3();
  private readonly scratchScanPanelSummary: Parameters<RoomScanPanel3D['update']>[3] = {
    mode: 'quest_native',
    obstacleCount: 0,
    hopSurfaceCount: 0,
    roostCount: 0,
    isQuestNative: true,
    canSaveFallback: false,
  };
  private readonly spatialExcludePool = [
    { x: 0, z: 0, radius: 0.42 },
    { x: 0, z: 0, radius: 0.42 },
    { x: 0, z: 0, radius: 0.42 },
  ];
  private readonly spatialExcludeScratch: Array<{ x: number; z: number; radius: number }> = [];

  constructor(
    private readonly host: SessionControllerHost,
    private readonly opts: SessionControllerOptions,
  ) {
    this.savedRoomScan = loadSavedRoomScan(host.render.storage);
    this.photoRoomLibrary = loadPhotoRoomLibrary(host.render.storage);
    this.savedPhotoRoom = getActivePhotoRoom(this.photoRoomLibrary);

    const onCameraFallback = () => {
      if (this.mode.kind === 'menu_showcase') {
        this.applyLivingRoomShowcaseBackdrop();
      }
    };
    this.showcaseCamera = opts.createShowcaseCamera
      ? opts.createShowcaseCamera(host.render.container, onCameraFallback)
      : new ShowcaseCameraPreview(host.render.container, onCameraFallback);
  }

  private getNowMs(): number {
    return this.opts.nowMs ? this.opts.nowMs() : performance.now();
  }

  public setHandheldDevice(isHandheld: boolean): void {
    this.isHandheldDevice = isHandheld;
  }

  private applyViewportPixelRatio(forceHandheld = false): void {
    if (typeof window === 'undefined') return;
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : null;
    const dpr = resolveTargetPixelRatio({
      devicePixelRatio: window.devicePixelRatio,
      isHandheldDevice: forceHandheld || this.isHandheldDevice,
      hardwareConcurrency: cores,
    });
    this.host.render.renderer.setPixelRatio(dpr);
  }

  // ---- Narrow Session State Queries ----

  public getMode(): PlaySessionMode {
    return this.mode;
  }

  public isActivePlay(): boolean {
    return isActivePlaySessionMode(this.mode);
  }

  public isMenuShowcaseActive(): boolean {
    return this.mode.kind === 'menu_showcase';
  }

  public isWebXrActive(): boolean {
    return isWebXrSessionMode(this.mode);
  }

  public isLiveAr(): boolean {
    return isLiveArSessionMode(this.mode);
  }

  public isQuestXrActive(): boolean {
    return this.mode.kind === 'xr_quest';
  }

  public isHandheldXrActive(): boolean {
    return this.mode.kind === 'xr_handheld';
  }

  public isDesktopInteractive(): boolean {
    return isDesktopInteractiveSessionMode(this.mode);
  }

  public isHandheldOverlayActive(): boolean {
    return isHandheldOverlaySessionMode(this.mode);
  }

  public hasInteractive2dHud(): boolean {
    return isDesktopInteractiveSessionMode(this.mode) || isHandheldOverlaySessionMode(this.mode);
  }

  public isTouchLivingRoom(): boolean {
    return this.mode.kind === 'touch_3d';
  }

  public isCameraArActive(): boolean {
    return this.mode.kind === 'camera_ar';
  }

  public isPhotoPlayroomActive(): boolean {
    return this.mode.kind === 'photo_playroom';
  }

  public uses3DLivingRoom(): boolean {
    return uses3DLivingRoomEnvironment(this.mode);
  }

  public usesPhotoBackdrop(): boolean {
    return usesPhotoRoomBackdrop(this.mode);
  }

  public isDesktopPhotoBackdropActive(): boolean {
    return (this.mode.kind === 'desktop_3d' || this.mode.kind === 'touch_3d') && this.mode.photoBackdrop;
  }

  public requiresThermalCap(): boolean {
    return requiresMobileArThermalCap(this.mode);
  }

  public shouldHideEntitiesForPlacement(): boolean {
    return shouldHideEntitiesUntilPlaced(this.mode);
  }

  public isLockingFloorForScan(): boolean {
    return isLockingFloorForScanMode(this.mode);
  }

  public isTabletScanningRoom(): boolean {
    return isTabletScanningRoomMode(this.mode);
  }

  public isQuestScanningRoom(): boolean {
    return isQuestScanningRoomMode(this.mode);
  }

  public isTabletPlacingNest(): boolean {
    return isTabletPlacingNestMode(this.mode);
  }

  public isArNestPlaced(): boolean {
    return isArNestPlacedMode(this.mode);
  }

  public isScreenPerchOffered(): boolean {
    return this.tabletScreenPerchOffered;
  }

  public canOfferScreenPerch(): boolean {
    return !this.isTabletScanningRoom() && !this.isTabletPlacingNest();
  }

  public hasXrOrientationMismatch(): boolean {
    return this.xrOrientationMismatch;
  }

  public hasActiveXrSession(): boolean {
    return this.activeXrSession !== null;
  }

  public hasUnappliedSavedRoom(): boolean {
    return Boolean(this.savedRoomScan) && !this.savedRoomAppliedInSession;
  }

  public getSavedRoomScan(): SavedRoomScan | null {
    return this.savedRoomScan;
  }

  public getSavedPhotoRoom(): SavedPhotoRoom | null {
    return this.savedPhotoRoom;
  }

  public getPhotoRoomLibrary(): SavedPhotoRoomLibrary {
    return this.photoRoomLibrary;
  }

  public getQuestPanelPokeLockUntilMs(): number {
    return this.questPanelPokeLockUntilMs;
  }

  public setCanPreviewShowcaseCamera(enabled: boolean): void {
    this.canPreviewShowcaseCamera = enabled;
  }

  public handleShowcaseSpeciesChanged(): void {
    this.showcaseEmoteCursor = 0;
    this.frameMenuShowcaseCamera();
    this.scheduleShowcaseCameraReframe();
    this.triggerMenuShowcaseGreet(true);
  }

  public attach(): void {
    if (this.resizeAttached) return;
    this.resizeAttached = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.handleViewportResize);
      window.screen?.orientation?.addEventListener?.('change', this.handleViewportResize);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  public dispose(): void {
    if (this.resizeAttached) {
      this.resizeAttached = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', this.handleViewportResize);
        window.screen?.orientation?.removeEventListener?.('change', this.handleViewportResize);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      }
    }
    if (this.showcaseReframeRaf !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.showcaseReframeRaf);
      this.showcaseReframeRaf = 0;
    }
    this.showcaseCamera.stop();
  }

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible') {
      this.host.pool.syncCalendarNow(new Date());
      if (this.mode.kind === 'menu_showcase') {
        this.syncMenuShowcaseBackdrop({ userInitiated: false });
      }
    } else if (this.showcaseCamera.isActive()) {
      this.stopShowcaseCameraPreview(true);
    }
  };

  // ---- Camera & Spatial Helpers ----

  public getActiveTabletCamera(): THREE.PerspectiveCamera {
    if (this.isWebXrActive()) {
      const xrCam = this.host.render.renderer.xr.getCamera() as THREE.ArrayCamera;
      const subCam =
        xrCam.cameras && xrCam.cameras.length > 0
          ? xrCam.cameras[0]
          : (xrCam as unknown as THREE.PerspectiveCamera);
      subCam.projectionMatrixInverse.copy(subCam.projectionMatrix).invert();
      return subCam;
    }
    return this.host.render.camera;
  }

  public getActiveCameraBasis(
    outPos: THREE.Vector3,
    outFwd: THREE.Vector3,
    outRight: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void {
    const cam = this.getActiveTabletCamera();
    cam.getWorldPosition(outPos);
    cam.getWorldDirection(outFwd);
    outUp.set(0, 1, 0).applyQuaternion(cam.quaternion).normalize();
    outRight.crossVectors(outFwd, outUp).normalize();
    if (outRight.lengthSq() < 1e-4) outRight.set(1, 0, 0);
  }

  public fillSpatialExcludes(
    skipSpeciesId?: SpeciesId,
  ): Array<{ x: number; z: number; radius: number }> | undefined {
    const activeMembers = this.host.pool.activeMembers;
    this.spatialExcludeScratch.length = 0;
    let poolIdx = 0;
    for (let i = 0; i < activeMembers.length && poolIdx < this.spatialExcludePool.length; i++) {
      const m = activeMembers[i];
      if (skipSpeciesId && m.speciesId === skipSpeciesId) continue;
      if (!m.brain.isHatchedAndReady()) continue;
      const slot = this.spatialExcludePool[poolIdx++];
      slot.x = m.brain.x;
      slot.z = m.brain.z;
      slot.radius = 0.42;
      this.spatialExcludeScratch.push(slot);
    }
    return this.spatialExcludeScratch.length > 0 ? this.spatialExcludeScratch : undefined;
  }

  private positionCompanionsAtNest(spreadRadius = 0.58, resetUnhatchedToNest = false): void {
    const { host } = this;
    const { nestPos, roomWorld } = host.world;
    const activeSlots = host.pool.activeSlots;
    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      s.brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
      if (activeSlots.length > 1) {
        const ang = (i / activeSlots.length) * Math.PI * 2 + 0.35;
        const p = clampToPlayArea(
          roomWorld.playArea,
          nestPos.x + Math.cos(ang) * spreadRadius,
          nestPos.z + Math.sin(ang) * spreadRadius,
        );
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (s.brain.profile.hatched) {
        const p = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
        s.brain.x = p.x;
        s.brain.z = p.z;
      } else if (resetUnhatchedToNest) {
        s.brain.x = nestPos.x;
        s.brain.z = nestPos.z;
      }
      if (resetUnhatchedToNest) {
        s.brain.y = nestPos.y;
      }
    }
  }

  // ---- Lighting & Living Room Atmosphere ----

  public applyPhotoRoomLighting(cal: PhotoRoomCalibration): void {
    const est = cal.lighting;
    this.host.ar.lightingRig.setQualityTier('high');
    this.host.ar.lightingRig.setTargetLighting(est, true);
    this.host.world.roomWorld.setShadowCatcherStyle(est.shadowTintHex, est.shadowStrength);
  }

  public restoreDefaultLighting(arFallback = false, immediate = true): void {
    const preset = arFallback
      ? DEFAULT_AR_FALLBACK_LIGHTING
      : getLivingRoomAtmosphere(
          this.host.livingRoom.livingRoomController.timeOfDay,
          this.host.livingRoom.livingRoomController.lampOn,
          this.host.world.isWinterSeasonActive(),
        ).lighting;
    this.host.ar.lightingRig.setTargetLighting(preset, immediate);
    this.host.world.roomWorld.setShadowCatcherStyle(preset.shadowTintHex, preset.shadowStrength);
  }

  public is3DLivingRoomVisible(): boolean {
    return this.host.world.roomWorld.mockRoomGroup.visible && uses3DLivingRoomEnvironment(this.mode);
  }

  public setTabletPlacingNest(placing: boolean): void {
    const m = this.mode;
    if (m.kind === 'xr_handheld') {
      this.mode = { ...m, scanPhase: placing ? 'placing' : 'ready' };
    } else if (m.kind === 'touch_3d') {
      this.mode = { ...m, scanPhase: placing ? 'placing' : 'ready' };
    } else if (m.kind === 'camera_ar') {
      this.mode = { ...m, placingNest: placing };
    } else if (m.kind === 'photo_playroom') {
      this.mode = { ...m, placingNest: placing };
    }
  }

  public syncScreenPerchOffer(offered: boolean): void {
    this.tabletScreenPerchOffered = offered;
    this.host.hud.setScreenPerchActive(offered);
  }

  public syncLivingRoomHudState(): void {
    const is3dRoomVisible = this.is3DLivingRoomVisible();
    const meta = ROOM_TIME_OF_DAY_META[this.host.livingRoom.livingRoomController.timeOfDay];
    this.host.hud.setTimeOfDayState(is3dRoomVisible, meta.emoji, meta.label);
  }

  public cycleRoomTimeOfDay(): void {
    if (!this.is3DLivingRoomVisible()) return;
    const next = this.host.livingRoom.livingRoomController.cycleTimeOfDay();
    const meta = ROOM_TIME_OF_DAY_META[next];
    this.host.world.audio.world.playRoomClockChime(ROOM_TIME_OF_DAY_ORDER.indexOf(next));
    this.restoreDefaultLighting(false, false);
    this.syncLivingRoomHudState();
    this.host.actions.showBondToast(meta.toastText, 2400, { tone: 'info', iconText: meta.toastIconText });
  }

  // ---- Showcase Camera, Emotes & Backdrop ----

  public frameMenuShowcaseCamera(): void {
    const { host } = this;
    const pool = host.pool;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const isPortrait = isShowcasePortraitStacked(vw, vh);
    this.lastMenuPortraitMode = isPortrait;
    host.render.controls.enabled = true;

    const effectiveHat = getEffectiveOutfit(pool.brain.profile, host.world.isWinterSeasonActive()).hat;
    const stageRect = this.opts.getShowcaseStageRect();
    if (isPortrait && stageRect) {
      host.render.container.style.setProperty('--showcase-stage-h', `${Math.round(stageRect.height + 40)}px`);
    } else {
      host.render.container.style.removeProperty('--showcase-stage-h');
    }
    const frame = computeShowcaseCameraFrame({
      viewportW: vw,
      viewportH: vh,
      isPortraitStacked: isPortrait,
      speciesId: pool.roster.activeSpeciesId,
      petScale: getPetScale(pool.brain.profile),
      floorY: host.world.nestPos.y,
      stageRect,
      hatExtraHeightM: getWearableShowcaseHatExtraM(effectiveHat),
    });

    host.render.camera.fov = frame.fovDeg;
    host.render.camera.aspect = vw / Math.max(1, vh);
    host.render.camera.setViewOffset(
      frame.viewOffset.fullWidth,
      frame.viewOffset.fullHeight,
      frame.viewOffset.offsetX,
      frame.viewOffset.offsetY,
      frame.viewOffset.width,
      frame.viewOffset.height,
    );
    host.render.controls.target.set(frame.targetX, frame.targetY, frame.targetZ);
    host.render.camera.position.set(frame.camX, frame.camY, frame.camZ);
    host.world.eggNest.setPosition(frame.nestOffsetX, host.world.nestPos.y, frame.nestOffsetZ);
    host.render.controls.update();
  }

  public scheduleShowcaseCameraReframe(): void {
    if (this.mode.kind !== 'menu_showcase' || typeof window === 'undefined') return;
    if (this.showcaseReframeRaf !== 0) return;
    this.showcaseReframeRaf = window.requestAnimationFrame(() => {
      this.showcaseReframeRaf = 0;
      if (this.mode.kind === 'menu_showcase') {
        this.frameMenuShowcaseCamera();
      }
    });
  }

  private exitMenuShowcase(nextMode: PlaySessionMode, restoreDesktopCamera: boolean): void {
    const { host } = this;
    const { nestPos, roomWorld } = host.world;
    const pool = host.pool;
    this.showcaseCamera.stop();
    this.mode = nextMode;
    this.showcaseEmoteTimer = 0;
    this.showcaseEmoteClip = 'idle';
    if (this.showcaseReframeRaf !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.showcaseReframeRaf);
      this.showcaseReframeRaf = 0;
    }
    host.render.camera.clearViewOffset();
    host.world.eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    roomWorld.syncNestZone(nestPos.x, nestPos.z, pool.brain.profile.bondLevel, true);
    if (
      restoreDesktopCamera &&
      pool.brain.profile.hatched &&
      pool.brain.state !== 'SLEEPING' &&
      Math.hypot(pool.brain.x - nestPos.x, pool.brain.z - nestPos.z) < 0.38
    ) {
      const front = getNestFrontEntryPoint(roomWorld.playArea, roomWorld.playArea.nestZone, 0.1);
      pool.brain.x = front.x;
      pool.brain.z = front.z;
    }
    if (restoreDesktopCamera) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      host.render.camera.fov = 52;
      host.render.camera.aspect = vw / Math.max(1, vh);
      host.render.camera.position.set(0.0, 0.92, 1.56);
      host.render.camera.updateProjectionMatrix();
      host.render.controls.target.set(0, 0.24, 0);
      host.render.controls.update();
    }
    void pool.syncActiveCompanions();
  }

  public triggerMenuShowcaseGreet(withSound: boolean): void {
    if (this.mode.kind !== 'menu_showcase') return;
    const { host, scratchPos } = this;
    const pool = host.pool;

    const sid = pool.roster.activeSpeciesId;
    const emotes = SHOWCASE_GREET_EMOTES[sid];

    const pick = emotes[this.showcaseEmoteCursor % emotes.length];
    this.showcaseEmoteCursor += 1;
    this.showcaseEmoteClip = pick.clip;
    this.showcaseEmoteTimer = pick.dur;
    this.showcaseClipNonce += 1;
    this.showcaseAutoEmoteTimer = 4.6;
    pool.actor.triggerMoodCheer();

    if (withSound) {
      if (pick.clip === 'trick_rawr') {
        host.world.audio.vocals.playTinyRawr();
      } else if (pick.clip === 'happy_dance') {
        host.world.audio.band.playDanceBeat();
      } else if (pick.clip === 'curious_tilt') {
        host.world.audio.vocals.playCuriousTilt();
      } else if (pick.clip === 'spar_boop') {
        host.world.audio.gimmicks.playSparBoop();
      } else if (pick.clip === 'spar_paw') {
        host.world.audio.gimmicks.playSparPawScrape();
      } else if (pick.clip === 'stomp_dance') {
        host.world.audio.gimmicks.playBrachioStompBeat(1);
      } else if (pick.clip === 'neck_stretch' || pick.clip === 'ring_catch') {
        host.world.audio.gimmicks.playBrachioPeekOrPuff(false);
      } else if (pick.clip === 'fly_flap') {
        host.world.audio.gimmicks.playWingFlap(0.9);
        host.world.audio.vocals.playChirp(0.95);
      } else {
        host.world.audio.vocals.playChirp(0.95);
      }
    }

    pool.actor.getHeadWorldPosition(scratchPos);
    scratchPos.y += 0.04;
    host.world.particles.burstHearts(scratchPos, 5);
    host.world.particles.burstSparkles(scratchPos, SHOWCASE_GREET_SPARKLES[sid], 16);
  }

  public applyLivingRoomShowcaseBackdrop(): void {
    this.restoreDefaultLighting(false);
    this.host.render.scene.background = this.host.render.desktopBg;
    this.host.world.roomWorld.mockRoomGroup.visible = true;
    this.host.world.roomWorld.setShadowCatcherEnabled(false);
  }

  public applyCameraShowcaseBackdrop(): void {
    this.host.render.scene.background = null;
    this.host.world.roomWorld.mockRoomGroup.visible = false;
    this.host.world.roomWorld.setShadowCatcherEnabled(true);
    this.host.world.roomWorld.syncShadowCatcherCenter(0, 0, 0);
    this.restoreDefaultLighting(true);
  }

  public stopShowcaseCameraPreview(restoreLivingRoom = false): void {
    this.showcaseCamera.stop();
    if (restoreLivingRoom && this.mode.kind === 'menu_showcase') {
      this.applyLivingRoomShowcaseBackdrop();
    }
  }

  private getDesiredShowcaseBackdrop() {
    return resolveShowcaseBackdropMode(
      this.host.entryScreen.getResolvedPrimaryMode(),
      Boolean(this.savedPhotoRoom),
      this.canPreviewShowcaseCamera,
    );
  }

  public syncMenuShowcaseBackdrop(opts?: { userInitiated?: boolean }): void {
    if (this.mode.kind !== 'menu_showcase') return;
    const { host } = this;
    const desired = this.getDesiredShowcaseBackdrop();

    if (desired === 'photo' && this.savedPhotoRoom) {
      this.showcaseCamera.stop();
      host.ar.photoPlayroom.showShowcaseBackdrop(this.savedPhotoRoom.imageDataUrl);
      host.render.scene.background = null;
      host.world.roomWorld.mockRoomGroup.visible = false;
      host.world.roomWorld.setShadowCatcherEnabled(true);
      host.world.roomWorld.syncShadowCatcherCenter(0, 0, 0);
      this.applyPhotoRoomLighting(this.savedPhotoRoom.calibration);
      return;
    }

    host.ar.photoPlayroom.stop();

    if (
      desired === 'camera' &&
      !host.photoPlayroomModal.isOpen() &&
      !host.ar.cameraAr.isStarting() &&
      !host.ar.cameraAr.isActive() &&
      this.xrSessionStartCount === 0
    ) {
      if (this.showcaseCamera.isActive()) {
        this.applyCameraShowcaseBackdrop();
        return;
      }
      this.applyLivingRoomShowcaseBackdrop();
      void this.showcaseCamera.start({ userInitiated: Boolean(opts?.userInitiated) }).then((started) => {
        if (!started) return;
        if (
          this.mode.kind !== 'menu_showcase' ||
          host.photoPlayroomModal.isOpen() ||
          host.ar.cameraAr.isStarting() ||
          host.ar.cameraAr.isActive() ||
          this.xrSessionStartCount > 0 ||
          this.getDesiredShowcaseBackdrop() !== 'camera'
        ) {
          this.showcaseCamera.stop();
          return;
        }
        this.applyCameraShowcaseBackdrop();
      });
      return;
    }

    this.showcaseCamera.stop();
    this.applyLivingRoomShowcaseBackdrop();
  }

  public syncPhotoRoomLibraryState(nextLib: SavedPhotoRoomLibrary): void {
    this.photoRoomLibrary = nextLib;
    this.savedPhotoRoom = getActivePhotoRoom(nextLib);
    this.host.entryScreen.syncSavedPhotoRoom(this.savedPhotoRoom, nextLib.rooms.length);
    if (!this.savedPhotoRoom) {
      this.host.hud.setPhotoBackdropState(false, false);
    }
  }

  public persistPhotoRoomFromModal(
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    options?: { roomId?: string | null; name?: string },
  ) {
    const persisted = upsertPhotoRoom(this.host.render.storage, imageDataUrl, calibration, options);
    if (persisted) {
      this.syncPhotoRoomLibraryState(persisted.library);
      if (this.mode.kind === 'menu_showcase') {
        this.opts.onPhotoPreferredInMenu?.();
        this.syncMenuShowcaseBackdrop({ userInitiated: false });
      } else if (this.usesPhotoBackdrop()) {
        this.applyPhotoRoomLighting(persisted.saved.calibration);
      }
    }
    return persisted;
  }

  public selectSavedPhotoRoomFromModal(roomId: string): SavedPhotoRoomLibrary {
    const nextLib = setActivePhotoRoomId(this.host.render.storage, roomId);
    this.syncPhotoRoomLibraryState(nextLib);
    if (this.mode.kind === 'menu_showcase') {
      this.opts.onPhotoPreferredInMenu?.();
      this.syncMenuShowcaseBackdrop({ userInitiated: false });
    }
    return nextLib;
  }

  public deleteSavedPhotoRoomFromModal(roomId: string): SavedPhotoRoomLibrary {
    const nextLib = deleteSavedPhotoRoom(this.host.render.storage, roomId);
    this.syncPhotoRoomLibraryState(nextLib);
    if (!this.savedPhotoRoom) {
      if (this.mode.kind === 'photo_playroom') {
        this.stopPhotoPlayroomSession();
      } else if (this.isDesktopPhotoBackdropActive()) {
        this.applyDesktopRoomBackdrop(false);
      } else if (this.mode.kind === 'menu_showcase') {
        this.syncMenuShowcaseBackdrop();
      }
    } else if (this.mode.kind === 'menu_showcase') {
      this.syncMenuShowcaseBackdrop();
    }
    return nextLib;
  }

  public startOrApplyPhotoRoomFromModal(
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    options?: { roomId?: string | null; name?: string },
  ): void {
    if (this.mode.kind === 'desktop_3d') {
      const persisted = upsertPhotoRoom(this.host.render.storage, imageDataUrl, calibration, options);
      if (persisted) {
        this.syncPhotoRoomLibraryState(persisted.library);
      }
      this.applyDesktopRoomBackdrop(true);
      this.host.actions.showBondToast('🖼️ Room Photo saved & active in background!', 2600);
      this.host.actions.updateHintForState();
      return;
    }
    this.startPhotoPlayroomSession(imageDataUrl, calibration, options);
  }

  public openPhotoPlayroomModal(autoOpenCamera = false): void {
    this.stopShowcaseCameraPreview(true);
    this.host.ar.cameraAr.stop();
    this.host.photoPlayroomModal.open(this.photoRoomLibrary, autoOpenCamera);
  }

  public launchSavedPhotoRoom(): void {
    if (this.savedPhotoRoom) {
      this.startPhotoPlayroomSession(this.savedPhotoRoom.imageDataUrl, this.savedPhotoRoom.calibration, {
        roomId: this.savedPhotoRoom.id,
        name: this.savedPhotoRoom.name,
      });
    } else {
      this.openPhotoPlayroomModal(false);
    }
  }

  public toggleDesktopPhotoBackdrop(): boolean {
    if (!this.savedPhotoRoom) {
      this.host.photoPlayroomModal.open(this.photoRoomLibrary);
      return false;
    }
    const active = this.applyDesktopRoomBackdrop(!this.isDesktopPhotoBackdropActive());
    this.syncLivingRoomHudState();
    this.host.actions.updateHintForState();
    return active;
  }

  public toggleTabletPhotoBackdrop(): boolean {
    if (this.mode.kind === 'photo_playroom') {
      this.enterTouchLivingRoom(false);
      this.syncLivingRoomHudState();
      return false;
    }
    if (this.savedPhotoRoom) {
      this.startPhotoPlayroomSession(this.savedPhotoRoom.imageDataUrl, this.savedPhotoRoom.calibration, {
        roomId: this.savedPhotoRoom.id,
        name: this.savedPhotoRoom.name,
      });
      this.syncLivingRoomHudState();
      return true;
    }
    this.host.photoPlayroomModal.open(this.photoRoomLibrary);
    return false;
  }

  public snapCameraToPhotoPlayroom(): void {
    const camVideo = this.host.ar.cameraAr.getVideoElement();
    if (!camVideo) {
      this.host.photoPlayroomModal.open(this.photoRoomLibrary, true);
      return;
    }
    void captureAndScanVideoFrameAsync(camVideo).then(
      (snap) => {
        this.startPhotoPlayroomSession(snap.imageDataUrl, snap.calibration);
        this.host.hud.showCelebrationToast(
          '📸 Room Snapshot scanned & saved! Lay tablet flat & play anytime!',
          3400,
        );
      },
      () => this.host.photoPlayroomModal.open(this.photoRoomLibrary, true),
    );
  }

  public toggleTabletMoveNest(): void {
    if (this.isTabletScanningRoom()) {
      this.finishTabletRoomScan();
      return;
    }
    const nextPlacing = !this.isTabletPlacingNest();
    this.setTabletPlacingNest(nextPlacing);
    const hud = this.host.hud;
    if (this.mode.kind === 'photo_playroom') {
      hud.setPlacementMode(nextPlacing, true, 'place_photo_nest');
      this.host.actions.updateTabletHint();
      return;
    }
    if (this.mode.kind === 'camera_ar') {
      if (nextPlacing) this.host.ar.cameraAr.recenterYaw();
      else this.host.world.roomWorld.setManualReticlePosition(0, 0, 0, false);
    }
    hud.setPlacementMode(nextPlacing, this.mode.kind === 'camera_ar' && nextPlacing);
    this.host.actions.updateTabletHint();
  }

  public confirmOrDismissTabletNestPlacement(): void {
    if (this.mode.kind === 'photo_playroom') {
      this.setTabletPlacingNest(false);
      this.host.hud.setPlacementMode(false, false, 'place');
      this.host.actions.updateTabletHint();
      return;
    }
    this.confirmTabletNestPlacement();
  }

  public toggleRoomDebugWireframe(fromTablet = false): boolean {
    const next = !this.host.world.roomWorld.isDebugWireframeEnabled();
    this.host.world.roomWorld.setDebugWireframe(next);
    this.host.hud.setRoomDebugActive(next);
    if (fromTablet) {
      if (next) {
        this.host.hud.setHint(`🔍 ${this.host.world.roomWorld.getHandheldSpatialSummary()}`);
      } else {
        this.host.actions.updateTabletHint();
      }
    }
    return next;
  }

  public clearSavedRoomData(fromTablet = false): void {
    clearSavedRoomScan(this.host.render.storage);
    this.savedRoomScan = null;
    this.savedRoomAppliedInSession = false;
    this.host.world.roomWorld.clearSavedRoomBaseline(
      this.host.world.nestPos.x,
      this.host.world.nestPos.y,
      this.host.world.nestPos.z,
    );
    this.host.entryScreen.syncSavedRoom(null);
    this.host.hud.setHasSavedRoom(false);
    if (fromTablet) {
      this.host.hud.showCelebrationToast('🗑️ Saved room cleared!', 2200);
      this.host.actions.updateTabletHint();
    }
  }

  public clearAllPhotoRoomsData(): void {
    clearPhotoRoom(this.host.render.storage);
    this.syncPhotoRoomLibraryState({ schemaVersion: 2, activeRoomId: null, rooms: [] });
    this.syncMenuShowcaseBackdrop({ userInitiated: false });
  }

  // ---- Unified Return-to-Menu-Showcase Reset ----

  private syncHandheldHudDefaults(): void {
    const hud = this.host.hud;
    const pool = this.host.pool;
    hud.setActiveSpecies(pool.roster.activeSpeciesId);
    hud.setActiveTool('hand');
    hud.setMuted(this.host.world.audio.isMuted());
    hud.setScreenPerchActive(false);
    hud.syncProfileUnlocks(pool.brain.profile);
  }

  private returnToMenuShowcase(opts: {
    restoreLighting?: boolean;
    resetCameraFov?: boolean;
    clearXrState?: boolean;
    clearXrDebug?: boolean;
  }): void {
    const { host } = this;
    const pool = host.pool;
    const entryScreen = host.entryScreen;
    const hud = host.hud;

    if (opts.clearXrState) {
      host.ar.xrLightEstimator.detach();
      host.ar.lightingRig.setSphericalHarmonics(null);
      host.ar.lightingRig.setQualityTier('high');
      this.questFloorSnapped = false;
      host.world.roomWorld.clearNestAnchor();
      this.questFallbackAutoLoaded = false;
      this.questSessionElapsed = 0;
      this.savedRoomAppliedInSession = false;
      this.lastXrFbWidth = 0;
      this.lastXrFbHeight = 0;
      this.xrOrientationMismatch = false;
      host.ar.quickRing.setTargetPose(false);
      host.ar.roomScanPanel3D.setVisible(false);
      host.ar.guides.arRightPerchRing.visible = false;
      host.ar.guides.arLeftPerchRing.visible = false;
    }

    if (opts.clearXrState || opts.clearXrDebug) {
      host.world.roomWorld.clearSavedRoomPreview();
      host.world.roomWorld.setDebugWireframe(false);
      hud.setRoomDebugActive(false);
      hud.setRoomScanPhase(false);
      host.world.eggNest.root.visible = true;
    }

    this.tabletScreenPerchOffered = false;

    host.gimmicks.transition('session_change', pool.getGimmickCtx());
    host.xr.clearHeldItem();
    hud.show(false);
    if (opts.restoreLighting) {
      host.ar.lightingRig.setQualityTier('high');
      this.restoreDefaultLighting();
    }
    host.render.scene.background = host.render.desktopBg;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    this.applyViewportPixelRatio();
    host.render.renderer.setSize(vw, vh, false);
    if (opts.resetCameraFov) {
      host.render.camera.fov = 52;
    }
    host.render.camera.aspect = vw / Math.max(1, vh);
    host.render.camera.updateProjectionMatrix();
    host.world.roomWorld.configureDesktopPlayArea();
    host.world.nestPos.x = 0;
    host.world.nestPos.y = 0;
    host.world.nestPos.z = 0;
    host.world.eggNest.setPosition(0, 0, 0);
    for (let i = 0; i < pool.activeSlots.length; i++) {
      pool.activeSlots[i].brain.setNestPosition(0, 0, 0);
    }
    host.render.controls.enabled = true;
    this.mode = { kind: 'menu_showcase' };
    void pool.syncActiveCompanions();
    this.frameMenuShowcaseCamera();
    this.syncMenuShowcaseBackdrop();
    pool.syncPlaydateUi();
    entryScreen.syncRoster(pool.roster);
    hud.syncRosterNames(pool.roster);
    entryScreen.showMenu();
    this.scheduleShowcaseCameraReframe();
  }

  public enterDesktopPlay(): void {
    const { host } = this;
    this.showcaseCamera.stop();
    host.ar.cameraAr.stop();
    this.exitMenuShowcase({ kind: 'desktop_3d', photoBackdrop: false }, true);
    host.entryScreen.hideMenu();
    host.hud.show(true, 'desktop');
    this.applyDesktopRoomBackdrop(false);
    this.syncLivingRoomHudState();
    host.actions.updateHintForState();
  }

  public exitPlayToMenu(opts: { resetCameraFov?: boolean; clearXrDebug?: boolean } = {}): void {
    this.opts.closeOverlaysForModeExit?.();
    const wasPhotoBackdrop = this.isDesktopPhotoBackdropActive();
    if (wasPhotoBackdrop) {
      this.host.ar.photoPlayroom.stop();
    }
    this.returnToMenuShowcase({
      restoreLighting: wasPhotoBackdrop,
      resetCameraFov: opts.resetCameraFov ?? false,
      clearXrDebug: opts.clearXrDebug ?? false,
    });
  }

  public exitActivePlaySession(): void {
    this.opts.closeOverlaysForModeExit?.();
    if (this.activeXrSession) {
      void this.activeXrSession.end();
    } else if (this.mode.kind === 'photo_playroom') {
      this.stopPhotoPlayroomSession();
    } else if (this.mode.kind === 'camera_ar') {
      this.stopCameraArSession();
    } else {
      this.exitPlayToMenu({ clearXrDebug: true });
    }
  }

  // ---- Play Mode Transitions ----

  public async startArSession(skipNestPlacement = false, startWithRoomScan = false): Promise<void> {
    const { host } = this;
    const { nestPos, roomWorld } = host.world;
    const pool = host.pool;
    const entryScreen = host.entryScreen;
    const hud = host.hud;

    host.world.audio.unlock();
    this.stopShowcaseCameraPreview(true);
    host.ar.cameraAr.stop();
    let session: XRSession;
    this.xrSessionStartCount += 1;
    try {
      const req = this.opts.requestXrSession ?? requestArSession;
      session = await req(hud.getHandheldOverlayRoot());
    } catch (err) {
      this.xrSessionStartCount -= 1;
      this.syncMenuShowcaseBackdrop({ userInitiated: false });
      throw err;
    }
    this.xrSessionStartCount -= 1;
    this.activeXrSession = session;
    host.ar.photoPlayroom.stop();
    this.restoreDefaultLighting();

    const detectHandheld = this.opts.detectHandheldXrSession ?? isHandheldArSession;
    const isHandheld = detectHandheld(session);
    const hasDomOverlay = Boolean(
      (session as XRSession & { domOverlayState?: { type?: string } | null }).domOverlayState,
    );
    const arNestPlaced = skipNestPlacement && !startWithRoomScan;
    const nextMode: PlaySessionMode = isHandheld
      ? {
          kind: 'xr_handheld',
          scanPhase:
            hasDomOverlay && startWithRoomScan ? 'lock_floor' : !skipNestPlacement ? 'placing' : 'ready',
          nestPlaced: arNestPlaced,
          hasDomOverlay,
        }
      : {
          kind: 'xr_quest',
          scanPhase: startWithRoomScan ? 'scanning' : !arNestPlaced ? 'placing' : 'ready',
          nestPlaced: arNestPlaced,
        };

    this.exitMenuShowcase(nextMode, false);
    // Use 512² shadows & handheld DPR/XR framebuffer scale cap to prevent mobile thermal throttling
    host.ar.lightingRig.setQualityTier('quest_stereo');
    if (isHandheld) this.applyViewportPixelRatio(true);
    if (typeof host.render.renderer.xr.setFramebufferScaleFactor === 'function') {
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
      const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : null;
      host.render.renderer.xr.setFramebufferScaleFactor(
        resolveXrFramebufferScaleFactor({
          devicePixelRatio: dpr,
          isHandheldSession: isHandheld,
          hardwareConcurrency: cores,
        }),
      );
    }
    host.ar.lightingRig.setTargetLighting(DEFAULT_AR_FALLBACK_LIGHTING, true);
    void host.ar.xrLightEstimator.attachToSession(session);
    this.lastXrFbWidth = 0;
    this.lastXrFbHeight = 0;
    this.xrOrientationMismatch = false;
    this.questFallbackAutoLoaded = false;
    this.questSessionElapsed = 0;
    this.questPanelPokeLockUntilMs = this.getNowMs() + 900;
    this.savedRoomAppliedInSession = false;
    this.lockedScanNestYaw = 0;
    this.tabletScreenPerchOffered = false;
    this.questFloorSnapped = false;

    const questScanning = this.isQuestScanningRoom();
    roomWorld.clearNestAnchor();
    host.gimmicks.transition('session_change', pool.getGimmickCtx());
    host.xr.clearHeldItem();
    host.render.scene.background = null; // Transparent AR passthrough!
    host.render.controls.enabled = false;

    nestPos.x = 0;
    nestPos.y = 0;
    nestPos.z = -1.15;
    roomWorld.resetReticleCache();
    roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
    roomWorld.clearSavedRoomPreview();
    roomWorld.setDebugWireframe(questScanning);
    hud.setRoomDebugActive(questScanning);
    host.ar.roomScanPanel3D.setVisible(questScanning);
    host.world.eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    if (arNestPlaced) {
      roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    }
    this.positionCompanionsAtNest(0.58, false);

    try {
      await roomWorld.ensureHitTest(session, true);
      await host.render.renderer.xr.setSession(session);
    } catch (err) {
      if (this.activeXrSession === session) {
        this.activeXrSession = null;
      }
      this.returnToMenuShowcase({ clearXrState: true });
      void session.end().catch(() => {});
      throw err;
    }
    if (!isHandheld) {
      if (typeof host.render.renderer.xr.setFoveation === 'function') {
        host.render.renderer.xr.setFoveation(0.75);
      }
      const rateSession = session as XRSession & {
        supportedFrameRates?: Float32Array | number[];
        updateTargetFrameRate?: (rate: number) => Promise<void>;
      };
      if (
        typeof rateSession.updateTargetFrameRate === 'function' &&
        rateSession.supportedFrameRates &&
        Array.from(rateSession.supportedFrameRates).includes(72)
      ) {
        void rateSession.updateTargetFrameRate(72).catch(() => {});
      }
    }
    entryScreen.hideMenu();

    if (this.isHandheldOverlayActive()) {
      hud.setModeConfig({ showMoveNest: true, showRoomScan: true });
      this.syncHandheldHudDefaults();
      hud.setRoomDebugActive(false);
      hud.setHasSavedRoom(Boolean(this.savedRoomScan));
      hud.setRoomScanPhase(false);
      const placeVariant = this.isLockingFloorForScan()
        ? 'lock_floor_for_scan'
        : this.savedRoomScan
          ? 'align_saved_room'
          : 'place';
      hud.setPlacementMode(this.isTabletPlacingNest(), false, placeVariant);
      hud.show(true, 'handheld');
      host.actions.updateTabletHint();
    } else {
      hud.show(false);
    }

    session.addEventListener('end', () => {
      if (this.activeXrSession === session) {
        this.activeXrSession = null;
      }
      this.returnToMenuShowcase({ clearXrState: true });
    });
  }

  public applyDesktopRoomBackdrop(enablePhoto: boolean): boolean {
    const { host } = this;
    const pool = host.pool;
    const hud = host.hud;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

    if (enablePhoto && this.savedPhotoRoom) {
      if (this.mode.kind === 'desktop_3d') {
        this.mode = { kind: 'desktop_3d', photoBackdrop: true };
      } else if (this.mode.kind === 'touch_3d') {
        this.mode = { ...this.mode, photoBackdrop: true };
      }
      host.render.scene.background = null;
      host.render.controls.enabled = false;
      host.ar.photoPlayroom.start(this.savedPhotoRoom.imageDataUrl, this.savedPhotoRoom.calibration);
      this.applyPhotoRoomLighting(this.savedPhotoRoom.calibration);
      const built = host.world.roomWorld.configurePhotoPlayroom(this.savedPhotoRoom.calibration);
      host.ar.photoPlayroom.updateCamera(host.render.camera, vw, vh);

      host.world.nestPos.x = built.nestPos.x;
      host.world.nestPos.y = built.nestPos.y;
      host.world.nestPos.z = built.nestPos.z;
      host.world.eggNest.root.visible = true;
      host.world.eggNest.setPosition(host.world.nestPos.x, host.world.nestPos.y, host.world.nestPos.z);
      this.positionCompanionsAtNest(0.58, true);
      hud.setPhotoBackdropState(true, true);
      return true;
    }

    if (this.mode.kind === 'desktop_3d') {
      this.mode = { kind: 'desktop_3d', photoBackdrop: false };
    } else if (this.mode.kind === 'touch_3d') {
      this.mode = { ...this.mode, photoBackdrop: false };
    }
    host.ar.photoPlayroom.stop();
    this.restoreDefaultLighting();
    host.render.scene.background = host.render.desktopBg;
    host.world.roomWorld.configureDesktopPlayArea();
    host.world.nestPos.x = 0;
    host.world.nestPos.y = 0;
    host.world.nestPos.z = 0;
    host.world.eggNest.setPosition(0, 0, 0);
    for (let i = 0; i < pool.activeSlots.length; i++) {
      const s = pool.activeSlots[i];
      s.brain.setNestPosition(0, 0, 0);
      if (pool.activeSlots.length > 1) {
        const ang = (i / pool.activeSlots.length) * Math.PI * 2 + 0.35;
        s.brain.x = Math.cos(ang) * 0.42;
        s.brain.z = Math.sin(ang) * 0.42;
      } else {
        s.brain.x = 0;
        s.brain.z = 0;
      }
      s.brain.y = 0;
    }
    host.render.camera.fov = 52;
    host.render.camera.aspect = vw / Math.max(1, vh);
    host.render.camera.position.set(0.0, 0.92, 1.56);
    host.render.camera.updateProjectionMatrix();
    host.render.controls.target.set(0, 0.24, 0);
    host.render.controls.enabled = true;
    host.render.controls.update();
    hud.setPhotoBackdropState(Boolean(this.savedPhotoRoom), false);
    return false;
  }

  public stopPhotoPlayroomSession(): void {
    this.host.ar.photoPlayroom.stop();
    this.host.world.roomWorld.setManualReticlePosition(0, 0, 0, false);
    this.host.world.roomWorld.setDebugWireframe(false);
    this.host.hud.setRoomDebugActive(false);
    this.returnToMenuShowcase({ restoreLighting: true, resetCameraFov: true });
  }

  public startPhotoPlayroomSession(
    imageDataUrl: string,
    calibration: PhotoRoomCalibration,
    options?: { roomId?: string | null; name?: string },
  ): void {
    const { host, scratchPos } = this;
    const pool = host.pool;
    const entryScreen = host.entryScreen;
    const hud = host.hud;

    host.ar.cameraAr.stop();

    const persisted = upsertPhotoRoom(host.render.storage, imageDataUrl, calibration, {
      roomId:
        options?.roomId ??
        (this.savedPhotoRoom?.imageDataUrl === imageDataUrl ? this.savedPhotoRoom.id : null),
      name: options?.name,
    });
    if (persisted) {
      this.syncPhotoRoomLibraryState(persisted.library);
    }

    this.tabletScreenPerchOffered = false;
    this.exitMenuShowcase({ kind: 'photo_playroom', placingNest: false }, false);

    host.gimmicks.transition('session_change', pool.getGimmickCtx());
    host.xr.clearHeldItem();
    host.render.scene.background = null;
    host.render.controls.enabled = false;

    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    host.ar.photoPlayroom.start(imageDataUrl, calibration);
    this.applyPhotoRoomLighting(calibration);
    const built = host.world.roomWorld.configurePhotoPlayroom(calibration);
    host.ar.photoPlayroom.updateCamera(host.render.camera, vw, vh);

    host.world.nestPos.x = built.nestPos.x;
    host.world.nestPos.y = built.nestPos.y;
    host.world.nestPos.z = built.nestPos.z;
    host.world.eggNest.root.visible = true;
    host.world.eggNest.setHatchedImmediate(pool.brain.profile.hatched || pool.isPlaydateActive());
    host.world.eggNest.setPosition(host.world.nestPos.x, host.world.nestPos.y, host.world.nestPos.z);
    this.positionCompanionsAtNest(0.58, true);

    entryScreen.hideMenu();
    hud.setModeConfig({
      showMoveNest: true,
      showRoomScan: true,
      showEditPhotoRoom: true,
      showTogglePhotoBg: true,
      photoBgActive: true,
      showSavePhoto: true,
    });
    this.syncHandheldHudDefaults();
    hud.setRoomDebugActive(false);
    hud.setHasSavedRoom(false);
    hud.setRoomScanPhase(false);
    hud.setPlacementMode(false, false, 'place');
    hud.show(true, 'handheld');
    this.syncLivingRoomHudState();

    scratchPos.set(host.world.nestPos.x, host.world.nestPos.y + 0.16, host.world.nestPos.z);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
    host.world.audio.vocals.playChirp(0.95);
    hud.showCelebrationToast('🖼️ Photo Playroom Ready! Lay tablet flat & play with both hands!', 3000);
    host.actions.updateTabletHint();
  }

  public stopCameraArSession(): void {
    this.host.ar.cameraAr.stop();
    this.host.world.roomWorld.setManualReticlePosition(0, 0, 0, false);
    this.returnToMenuShowcase({ restoreLighting: true, resetCameraFov: true });
  }

  public async startCameraArSession(): Promise<void> {
    const { host } = this;
    const pool = host.pool;
    const entryScreen = host.entryScreen;
    const hud = host.hud;

    this.stopShowcaseCameraPreview(true);
    try {
      const startRes = await host.ar.cameraAr.start();
      if (startRes?.cancelled) {
        if (!host.ar.cameraAr.isStarting()) {
          this.syncMenuShowcaseBackdrop({ userInitiated: false });
        }
        return;
      }
    } catch (err) {
      if (!host.ar.cameraAr.isStarting()) {
        this.syncMenuShowcaseBackdrop({ userInitiated: false });
      }
      throw err;
    }
    host.ar.photoPlayroom.stop();
    this.applyViewportPixelRatio(true);
    host.ar.lightingRig.setQualityTier('quest_stereo');
    this.restoreDefaultLighting(true);
    this.showcaseCamera.markPermissionGranted();
    this.tabletScreenPerchOffered = false;
    this.exitMenuShowcase({ kind: 'camera_ar', nestPlaced: false, placingNest: true }, false);

    host.gimmicks.transition('session_change', pool.getGimmickCtx());
    host.xr.clearHeldItem();
    host.render.scene.background = null;
    host.render.controls.enabled = false;

    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    host.render.camera.fov = 58;
    host.render.camera.aspect = vw / Math.max(1, vh);
    host.render.camera.position.set(0, host.ar.cameraAr.getEyeHeight(), 0);
    host.render.camera.updateProjectionMatrix();

    host.world.nestPos.x = 0;
    host.world.nestPos.y = 0;
    host.world.nestPos.z = -1.35;
    host.world.roomWorld.resetReticleCache();
    host.world.roomWorld.configureArMode(host.world.nestPos.x, host.world.nestPos.z, host.world.nestPos.y);
    host.world.eggNest.setPosition(host.world.nestPos.x, host.world.nestPos.y, host.world.nestPos.z);
    this.positionCompanionsAtNest(0.58, false);

    entryScreen.hideMenu();
    hud.setModeConfig({
      showMoveNest: true,
      showRoomScan: false,
      showSnapPlayroom: true,
      showSavePhoto: true,
    });
    this.syncHandheldHudDefaults();
    hud.setPlacementMode(true, true);
    hud.show(true, 'handheld');
    this.syncLivingRoomHudState();
    host.actions.updateTabletHint();
  }

  public enterTouchLivingRoom(previewRoomScan = false): void {
    const { host } = this;
    const pool = host.pool;
    const entryScreen = host.entryScreen;
    const hud = host.hud;

    this.showcaseCamera.stop();
    host.ar.cameraAr.stop();
    host.ar.photoPlayroom.stop();
    this.restoreDefaultLighting();
    this.tabletScreenPerchOffered = false;
    this.exitMenuShowcase(
      {
        kind: 'touch_3d',
        photoBackdrop: false,
        scanPhase: previewRoomScan ? 'lock_floor' : 'ready',
      },
      true,
    );

    host.gimmicks.transition('session_change', pool.getGimmickCtx());
    host.xr.clearHeldItem();
    host.render.scene.background = host.render.desktopBg;
    host.world.roomWorld.configureDesktopPlayArea();
    host.world.roomWorld.clearSavedRoomPreview();
    host.world.roomWorld.setDebugWireframe(false);
    hud.setRoomDebugActive(false);
    host.world.nestPos.x = 0;
    host.world.nestPos.y = 0;
    host.world.nestPos.z = 0;
    host.world.eggNest.setPosition(0, 0, 0);
    for (let i = 0; i < pool.activeSlots.length; i++) {
      const s = pool.activeSlots[i];
      s.brain.setNestPosition(0, 0, 0);
      if (pool.activeSlots.length > 1) {
        const ang = (i / pool.activeSlots.length) * Math.PI * 2 + 0.35;
        s.brain.x = Math.cos(ang) * 0.42;
        s.brain.z = Math.sin(ang) * 0.42;
        s.brain.y = 0;
      }
    }
    host.render.controls.enabled = true;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    host.render.camera.fov = 52;
    host.render.camera.aspect = vw / Math.max(1, vh);
    host.render.camera.position.set(0.0, 0.92, 1.56);
    host.render.camera.updateProjectionMatrix();
    host.render.controls.target.set(0, 0.24, 0);
    host.render.controls.update();

    entryScreen.hideMenu();
    hud.setModeConfig({
      showMoveNest: previewRoomScan,
      showRoomScan: true,
      showEditPhotoRoom: Boolean(this.savedPhotoRoom),
      showTogglePhotoBg: Boolean(this.savedPhotoRoom),
      photoBgActive: false,
      showSavePhoto: true,
    });
    this.syncHandheldHudDefaults();
    hud.setRoomDebugActive(false);
    hud.setHasSavedRoom(Boolean(this.savedRoomScan));
    hud.setRoomScanPhase(false);
    hud.setPlacementMode(previewRoomScan, previewRoomScan, previewRoomScan ? 'lock_floor_for_scan' : 'place');
    hud.show(true, 'handheld');
    this.syncLivingRoomHudState();
    host.actions.updateTabletHint();
  }

  // ---- Per-Frame XR & Showcase Bookkeeping (Zero-GC) ----

  public stepShowcaseFrame(dt: number, speciesId: SpeciesId, nowMs: number, out: ShowcaseFrameState): void {
    if (this.showcaseEmoteTimer > 0) {
      this.showcaseEmoteTimer = Math.max(0, this.showcaseEmoteTimer - dt);
      if (this.showcaseEmoteTimer === 0) {
        this.showcaseEmoteClip = 'idle';
      }
    } else {
      this.showcaseAutoEmoteTimer -= dt;
      if (this.showcaseAutoEmoteTimer <= 0) {
        this.showcaseAutoEmoteTimer = 4.6 + Math.random() * 2.2;
        this.showcaseEmoteClip =
          speciesId === 'trike_baby' ? 'spar_paw' : Math.random() < 0.55 ? 'curious_tilt' : 'happy_hop';
        this.showcaseEmoteTimer = this.showcaseEmoteClip === 'happy_hop' ? 0.95 : 1.25;
        this.showcaseClipNonce += 1;
      }
    }

    const isPteroHover = speciesId === 'ptero_mini' && this.showcaseEmoteClip === 'fly_flap';
    if (isPteroHover) {
      this.showcaseHoverPhase = Math.min(1, this.showcaseHoverPhase + dt * 3.8);
    } else {
      this.showcaseHoverPhase = Math.max(0, this.showcaseHoverPhase - dt * 3.2);
    }
    const hoverLift =
      this.showcaseHoverPhase > 0.001
        ? Math.sin(this.showcaseHoverPhase * Math.PI * 0.5) * (0.16 + Math.sin(nowMs * 0.01) * 0.025)
        : 0;

    out.clip = this.showcaseEmoteClip;
    out.clipNonce = this.showcaseClipNonce;
    out.hoverLift = hoverLift;
    out.isPteroHover = isPteroHover;
  }

  public stepXrFrame(
    xrFrame: XRFrame,
    refSpace: XRReferenceSpace,
    dt: number,
    playerHeadWorld: THREE.Vector3,
  ): 'handheld' | 'quest' | 'none' {
    if (this.mode.kind === 'xr_handheld') {
      this.stepHandheldArFrame(xrFrame, refSpace, playerHeadWorld);
      return 'handheld';
    }
    if (this.mode.kind === 'xr_quest') {
      this.stepQuestArFrame(xrFrame, refSpace, dt, playerHeadWorld);
      return 'quest';
    }
    return 'none';
  }

  private stepHandheldArFrame(
    xrFrame: XRFrame,
    refSpace: XRReferenceSpace,
    playerHeadWorld: THREE.Vector3,
  ): void {
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp, scratchReticle } = this;
    const pool = host.pool;
    const hud = host.hud;
    const { roomWorld } = host.world;
    const { renderer } = host.render;
    const { quickRing } = host.ar;
    const brain = pool.brain;

    const baseLayer = xrFrame.session.renderState.baseLayer;
    const xrCamArr = renderer.xr.getCamera() as THREE.ArrayCamera;
    const subVp = (
      xrCamArr.cameras?.[0] as (THREE.PerspectiveCamera & { viewport?: THREE.Vector4 }) | undefined
    )?.viewport;
    const fbW =
      baseLayer && baseLayer.framebufferWidth > 0
        ? baseLayer.framebufferWidth
        : subVp && subVp.z > 0
          ? Math.round(subVp.z)
          : 0;
    const fbH =
      baseLayer && baseLayer.framebufferHeight > 0
        ? baseLayer.framebufferHeight
        : subVp && subVp.w > 0
          ? Math.round(subVp.w)
          : 0;

    if (fbW > 0 && fbH > 0) {
      if (fbW !== this.lastXrFbWidth || fbH !== this.lastXrFbHeight) {
        this.lastXrFbWidth = fbW;
        this.lastXrFbHeight = fbH;
        const rt = renderer.getRenderTarget();
        if (rt && (rt.width !== fbW || rt.height !== fbH)) {
          rt.width = fbW;
          rt.height = fbH;
          rt.viewport.set(0, 0, fbW, fbH);
          rt.scissor.set(0, 0, fbW, fbH);
        }
        renderer.setDrawingBufferSize(fbW, fbH, 1);
        renderer.setViewport(0, 0, fbW, fbH);
      }
      const overlayRoot = hud.getHandheldOverlayRoot();
      const winW = overlayRoot.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
      const winH = overlayRoot.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
      const mismatchNow = Math.abs(winW - winH) > 60 && Math.abs(fbW - fbH) > 60 && winW > winH !== fbW > fbH;
      if (mismatchNow !== this.xrOrientationMismatch) {
        this.xrOrientationMismatch = mismatchNow;
        host.actions.updateTabletHint();
      }
    }

    roomWorld.syncFloorHitPlaneCenter(playerHeadWorld.x, playerHeadWorld.z);
    const scanning = this.isTabletScanningRoom();
    const placing = this.isTabletPlacingNest();
    if (this.isArNestPlaced() || scanning) {
      this.syncNestFromXrAnchor(xrFrame, refSpace);
    }
    if (scanning) {
      roomWorld.updateHandheldSpatialData(
        xrFrame,
        refSpace,
        undefined,
        undefined,
        host.world.nestPos.x,
        host.world.nestPos.z,
        false,
        true,
      );
      const stats = roomWorld.getHandheldScanStats();
      const scanText = stats.hasData
        ? `Found ${stats.obstacleCount} obstacles • ${stats.hopSurfaceCount} hop spots • ${stats.floorTileCount} floor tiles`
        : 'Floor locked! Slowly pan around couches, tables & walls…';
      hud.setRoomScanPhase(true, scanText);
      roomWorld.clearSavedRoomPreview();
      roomWorld.updateArHitTest(xrFrame, refSpace, false);
    } else {
      if (!placing) {
        roomWorld.updateHandheldSpatialData(
          xrFrame,
          refSpace,
          brain.x,
          brain.z,
          host.world.nestPos.x,
          host.world.nestPos.z,
          false,
          false,
          this.fillSpatialExcludes(pool.roster.activeSpeciesId),
        );
        roomWorld.clearSavedRoomPreview();
      }
      const reticleLocked = roomWorld.updateArHitTest(xrFrame, refSpace, placing);
      if (placing) {
        const placeVariant = this.isLockingFloorForScan()
          ? 'lock_floor_for_scan'
          : this.savedRoomScan && !this.savedRoomAppliedInSession
            ? 'align_saved_room'
            : 'place';
        hud.setPlacementMode(true, reticleLocked, placeVariant);

        if (placeVariant === 'align_saved_room' && this.savedRoomScan) {
          this.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
          const camYaw =
            Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
              ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
              : 0;
          if (reticleLocked && roomWorld.getReticlePosition(scratchReticle)) {
            roomWorld.updateSavedRoomPreview(
              this.savedRoomScan,
              scratchReticle.x,
              scratchReticle.y,
              scratchReticle.z,
              camYaw,
            );
          } else {
            const previewSpot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, 0, 1.25);
            roomWorld.updateSavedRoomPreview(
              this.savedRoomScan,
              previewSpot.x,
              previewSpot.y,
              previewSpot.z,
              camYaw,
            );
          }
        } else {
          roomWorld.clearSavedRoomPreview();
        }
      }
    }
    host.ar.guides.arLeftPerchRing.visible = false;
    quickRing.setTargetPose(false);
  }

  private stepQuestArFrame(
    xrFrame: XRFrame,
    refSpace: XRReferenceSpace,
    dt: number,
    playerHeadWorld: THREE.Vector3,
  ): void {
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const pool = host.pool;
    const { nestPos, roomWorld, eggNest } = host.world;
    const { roomScanPanel3D } = host.ar;
    const brain = pool.brain;

    this.questSessionElapsed += dt;
    const questDinoExcludes = this.fillSpatialExcludes();
    roomWorld.updateArSpatialData(xrFrame, refSpace, questDinoExcludes, brain.x, brain.z);

    if (this.mode.kind === 'xr_quest' && this.mode.scanPhase === 'placing' && !this.mode.nestPlaced) {
      this.placeQuestNestOnceInFront();
    } else if (
      this.mode.kind === 'xr_quest' &&
      this.mode.nestPlaced &&
      !this.questFloorSnapped &&
      roomWorld.hasQuestNativeFloorPlane()
    ) {
      // Allow at most ONE vertical floor-plane snap right after Quest 3 Space Setup reports the verified floor
      this.questFloorSnapped = true;
      const floorY = roomWorld.playArea.floorY;
      if (Number.isFinite(floorY) && Number.isFinite(nestPos.y) && Math.abs(floorY - nestPos.y) > 0.005) {
        nestPos.y = floorY;
        eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
        roomWorld.syncShadowCatcherCenter(nestPos.x, nestPos.y, nestPos.z);
        for (let i = 0; i < pool.activeSlots.length; i++) {
          pool.activeSlots[i].brain.updateNestAnchor(nestPos.x, nestPos.y, nestPos.z);
        }
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
      }
    }
    if (this.isArNestPlaced()) {
      this.syncNestFromXrAnchor(xrFrame, refSpace);
    }

    const questScanning = this.isQuestScanningRoom();
    if (!roomWorld.hasQuestNativeSpatialData()) {
      if (
        !questScanning &&
        !this.questFallbackAutoLoaded &&
        this.savedRoomScan &&
        this.questSessionElapsed >= 1.1
      ) {
        this.questFallbackAutoLoaded = true;
        this.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
        const qYaw =
          Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
            ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
            : 0;
        roomWorld.importLocalRoomScan(this.savedRoomScan, nestPos.x, nestPos.y, nestPos.z, qYaw);
      }
      roomWorld.updateHandheldSpatialData(
        xrFrame,
        refSpace,
        questScanning ? undefined : brain.x,
        questScanning ? undefined : brain.z,
        nestPos.x,
        nestPos.z,
        false,
        questScanning,
        questScanning ? undefined : questDinoExcludes,
      );
    }

    if (questScanning) {
      this.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const summary = roomWorld.getSpatialScanSummary();
      const panelSummary = this.scratchScanPanelSummary;
      panelSummary.mode = summary.mode;
      panelSummary.obstacleCount = summary.obstacleCount;
      panelSummary.hopSurfaceCount = summary.hopSurfaceCount;
      panelSummary.roostCount = summary.roostCount;
      panelSummary.isQuestNative = summary.isQuestNative;
      panelSummary.canSaveFallback = !summary.isQuestNative && summary.hasData;
      roomScanPanel3D.update(dt, playerHeadWorld, scratchCamFwd, panelSummary);
    }

    roomWorld.updateArHitTest(xrFrame, refSpace, false);
  }

  // ---- XR Anchoring, Nest Placement & Room Scan Completion ----

  public syncNestFromXrAnchor(xrFrame: XRFrame, refSpace: XRReferenceSpace): void {
    const { host, scratchAnchorPos } = this;
    const { nestPos, roomWorld } = host.world;
    if (!roomWorld.updateNestAnchor(xrFrame, refSpace, nestPos, scratchAnchorPos)) return;
    nestPos.x = scratchAnchorPos.x;
    nestPos.y = scratchAnchorPos.y;
    nestPos.z = scratchAnchorPos.z;
    host.world.eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    roomWorld.updateNestAnchorCoordsOnly(nestPos.x, nestPos.z);
    roomWorld.syncShadowCatcherCenter(nestPos.x, nestPos.y, nestPos.z);
    const activeSlots = host.pool.activeSlots;
    for (let i = 0; i < activeSlots.length; i++) {
      activeSlots[i].brain.updateNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    }
  }

  public markQuestEggAnchorPlaced(): void {
    if (this.mode.kind === 'xr_quest' && !this.mode.nestPlaced) {
      this.mode = { kind: 'xr_quest', scanPhase: 'ready', nestPlaced: true };
      this.questFloorSnapped = this.host.world.roomWorld.hasQuestNativeFloorPlane();
      this.host.world.roomWorld.scheduleNestAnchor(
        this.host.world.nestPos.x,
        this.host.world.nestPos.y,
        this.host.world.nestPos.z,
      );
    }
  }

  public placeQuestNestAtReticle(reticle: THREE.Vector3): void {
    const { host, scratchPos } = this;
    const { nestPos, roomWorld } = host.world;
    const pool = host.pool;
    if (this.mode.kind === 'xr_quest') {
      this.mode = { kind: 'xr_quest', scanPhase: 'ready', nestPlaced: true };
    }
    this.questFloorSnapped = roomWorld.hasQuestNativeFloorPlane();

    nestPos.x = reticle.x;
    nestPos.z = reticle.z;
    if (roomWorld.hasQuestNativeSpatialData()) {
      const floorY = roomWorld.playArea.floorY;
      nestPos.y = Math.abs(reticle.y - floorY) <= 0.25 ? Math.max(reticle.y, floorY) : reticle.y;
      roomWorld.setNestAnchorXZ(nestPos.x, nestPos.z);
    } else {
      nestPos.y = reticle.y;
      if (roomWorld.hasHandheldScanData()) {
        roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
      } else {
        roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
      }
    }
    roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    host.world.eggNest.root.visible = true;
    host.world.eggNest.setHatchedImmediate(pool.brain.profile.hatched || pool.isPlaydateActive());
    host.world.eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    for (let slotIdx = 0; slotIdx < pool.activeSlots.length; slotIdx++) {
      pool.activeSlots[slotIdx].brain.setNestPosition(nestPos.x, nestPos.y, nestPos.z);
    }
    scratchPos.set(nestPos.x, nestPos.y + 0.08, nestPos.z);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
  }

  public placeQuestNestOnceInFront(): void {
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const { nestPos, roomWorld } = host.world;
    const pool = host.pool;
    this.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const floorY = roomWorld.playArea.floorY;
    const rawTarget = resolveQuestAutoNestPosition(scratchCamPos, scratchCamFwd, floorY, 1.15);
    const clampedTarget = roomWorld.hasQuestNativeSpatialData()
      ? clampToPlayArea(roomWorld.playArea, rawTarget.x, rawTarget.z)
      : { x: rawTarget.x, z: rawTarget.z };
    nestPos.x = clampedTarget.x;
    nestPos.y = floorY;
    nestPos.z = clampedTarget.z;
    if (this.mode.kind === 'xr_quest') {
      this.mode = { kind: 'xr_quest', scanPhase: 'ready', nestPlaced: true };
    }
    this.questFloorSnapped = roomWorld.hasQuestNativeFloorPlane();

    if (roomWorld.hasQuestNativeSpatialData()) {
      roomWorld.setNestAnchorXZ(nestPos.x, nestPos.z);
    } else if (roomWorld.hasHandheldScanData()) {
      roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
    } else {
      roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
    }
    roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);

    host.world.eggNest.root.visible = true;
    host.world.eggNest.setHatchedImmediate(pool.brain.profile.hatched || pool.isPlaydateActive());
    host.world.eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    this.positionCompanionsAtNest(0.58, false);
  }

  public finishQuestRoomScan(): void {
    const { nestPos, roomWorld } = this.host.world;
    if (this.mode.kind !== 'xr_quest' || this.mode.scanPhase !== 'scanning') return;
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    host.ar.roomScanPanel3D.setVisible(false);
    roomWorld.setDebugWireframe(false);
    host.hud.setRoomDebugActive(false);

    if (!this.mode.nestPlaced) {
      this.placeQuestNestOnceInFront();
    } else {
      this.mode = { kind: 'xr_quest', scanPhase: 'ready', nestPlaced: true };
      if (!roomWorld.hasActiveNestAnchor()) {
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
      }
    }

    if (!roomWorld.hasQuestNativeSpatialData()) {
      roomWorld.pinHandheldScan();
      this.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const nestYaw =
        Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
          ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
          : 0;
      const exported = roomWorld.exportLocalRoomScan(nestPos.x, nestPos.y, nestPos.z, nestYaw);
      if (hasSavedRoomContent(exported) && saveSavedRoomScan(host.render.storage, exported)) {
        this.savedRoomScan = exported;
        host.entryScreen.syncSavedRoom(this.savedRoomScan);
      }
    }

    host.world.eggNest.root.visible = true;
    scratchPos.set(nestPos.x, nestPos.y + 0.14, nestPos.z);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
    host.world.audio.vocals.playChirp(1.06);
  }

  public finishTabletRoomScan(): void {
    const { host, scratchPos } = this;
    const { nestPos, roomWorld } = host.world;
    const pool = host.pool;
    const hud = host.hud;

    if (this.mode.kind === 'xr_handheld') {
      this.mode = { ...this.mode, scanPhase: 'ready', nestPlaced: true };
      roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
      roomWorld.setNavigationMapLocked(true);
      if (!roomWorld.hasActiveNestAnchor()) {
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
      }
      roomWorld.pauseHandheldDepth(host.render.renderer.xr.getSession());
    } else if (this.mode.kind === 'touch_3d') {
      this.mode = { ...this.mode, scanPhase: 'ready' };
    }

    roomWorld.clearSavedRoomPreview();
    roomWorld.setDebugWireframe(false);
    hud.setRoomDebugActive(false);
    hud.setRoomScanPhase(false);
    hud.setPlacementMode(false, false, 'place');

    let didSaveRoom = false;
    const exported = roomWorld.exportLocalRoomScan(nestPos.x, nestPos.y, nestPos.z, this.lockedScanNestYaw);
    if (hasSavedRoomContent(exported) && saveSavedRoomScan(host.render.storage, exported)) {
      this.savedRoomScan = exported;
      this.savedRoomAppliedInSession = true;
      didSaveRoom = true;
      host.entryScreen.syncSavedRoom(this.savedRoomScan);
      hud.setHasSavedRoom(true);
    }

    host.world.eggNest.root.visible = true;
    host.world.eggNest.setHatchedImmediate(pool.brain.profile.hatched || pool.isPlaydateActive());
    host.world.eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    this.positionCompanionsAtNest(0.58, false);

    scratchPos.set(nestPos.x, nestPos.y + 0.08, nestPos.z);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 18);
    host.world.audio.vocals.playChirp(1.06);

    const stats = roomWorld.getHandheldScanStats();
    if (didSaveRoom) {
      hud.showCelebrationToast(
        `💾 Room Saved! ${stats.obstacleCount} obstacles & ${stats.hopSurfaceCount} hop spots — ready for next time!`,
        3600,
      );
    } else if (stats.obstacleCount > 0 || stats.hopSurfaceCount > 0) {
      hud.showCelebrationToast(
        `🔍 Room Ready! ${stats.obstacleCount} obstacles & ${stats.hopSurfaceCount} hop spots mapped`,
        3400,
      );
    } else {
      hud.showCelebrationToast('🔍 Room Ready! Live obstacle scanning stays active', 3000);
    }
    host.actions.updateTabletHint();
  }

  public confirmTabletNestPlacement(): void {
    const { host, scratchPos, scratchReticle, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } =
      this;
    const { nestPos, roomWorld } = host.world;
    const pool = host.pool;
    const hud = host.hud;
    this.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    const nestYaw =
      Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3 ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z) : 0;

    const liveAr = this.isLiveAr();
    if (liveAr && roomWorld.getReticlePosition(scratchReticle)) {
      nestPos.x = scratchReticle.x;
      nestPos.y = scratchReticle.y;
      nestPos.z = scratchReticle.z;
    } else if (this.mode.kind === 'photo_playroom') {
      hud.setHint('🖐️ Lay flat & play! Pet dino or tap floor!');
    } else if (this.mode.kind === 'touch_3d') {
      nestPos.x = 0;
      nestPos.y = 0;
      nestPos.z = 0;
    } else {
      const fallbackFloorY = liveAr ? roomWorld.playArea.floorY : nestPos.y;
      const fallback = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, fallbackFloorY, 1.25);
      nestPos.x = fallback.x;
      nestPos.y = fallback.y;
      nestPos.z = fallback.z;
    }
    if (
      liveAr &&
      (!Number.isFinite(nestPos.y) || scratchCamPos.y - nestPos.y > 2.4 || nestPos.y > scratchCamPos.y - 0.1)
    ) {
      nestPos.y = roomWorld.playArea.floorY;
    }

    // Guided Room Scan Step 1/2 -> Lock exact real floorY & nest anchor, then begin Step 2/2 scanning!
    if (this.isLockingFloorForScan()) {
      if (this.mode.kind === 'xr_handheld') {
        this.mode = { ...this.mode, scanPhase: 'scanning' };
      } else if (this.mode.kind === 'touch_3d') {
        this.mode = { ...this.mode, scanPhase: 'scanning' };
      }
      this.lockedScanNestYaw = nestYaw;

      roomWorld.setManualReticlePosition(0, 0, 0, false);
      roomWorld.clearSavedRoomPreview();
      if (this.mode.kind === 'xr_handheld') {
        roomWorld.resumeHandheldDepth(host.render.renderer.xr.getSession());
        roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
        roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
      }
      roomWorld.setDebugWireframe(true);
      hud.setRoomDebugActive(true);
      hud.setPlacementMode(false, false, 'place');

      const initScanMsg =
        this.mode.kind === 'touch_3d'
          ? `Mock Room Scan • ${roomWorld.getHandheldScanStats().obstacleCount} obstacles • ${roomWorld.getHandheldScanStats().hopSurfaceCount} hop surfaces found`
          : 'Floor locked! Slowly pan around couches, tables & walls…';
      hud.setRoomScanPhase(true, initScanMsg);

      scratchPos.set(nestPos.x, nestPos.y + 0.06, nestPos.z);
      host.world.particles.burstSparkles(scratchPos, [0x34d399, 0x62d9cb, 0xffffff], 14);
      host.world.audio.vocals.playChirp(0.96);
      host.actions.updateTabletHint();
      return;
    }

    if (this.mode.kind === 'xr_handheld') {
      this.mode = { ...this.mode, scanPhase: 'ready', nestPlaced: true };
    } else if (this.mode.kind === 'camera_ar') {
      this.mode = { kind: 'camera_ar', nestPlaced: true, placingNest: false };
    } else if (this.mode.kind === 'touch_3d') {
      this.mode = { ...this.mode, scanPhase: 'ready' };
    } else if (this.mode.kind === 'photo_playroom') {
      this.mode = { kind: 'photo_playroom', placingNest: false };
    }

    roomWorld.setManualReticlePosition(0, 0, 0, false);
    roomWorld.clearSavedRoomPreview();

    let loadedSavedStats: { obstacleCount: number; hopSurfaceCount: number } | null = null;
    if (this.isWebXrActive()) {
      if (this.mode.kind === 'xr_handheld' && !this.savedRoomAppliedInSession && this.savedRoomScan) {
        loadedSavedStats = roomWorld.importLocalRoomScan(
          this.savedRoomScan,
          nestPos.x,
          nestPos.y,
          nestPos.z,
          nestYaw,
        );
        this.savedRoomAppliedInSession = true;
      } else if (this.mode.kind === 'xr_handheld' && roomWorld.hasHandheldScanData()) {
        roomWorld.recenterArNestPreservingScan(nestPos.x, nestPos.z, nestPos.y);
      } else {
        roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
      }
      roomWorld.scheduleNestAnchor(nestPos.x, nestPos.y, nestPos.z);
    } else if (this.mode.kind === 'camera_ar') {
      roomWorld.configureArMode(nestPos.x, nestPos.z, nestPos.y);
    }

    host.world.eggNest.root.visible = true;
    host.world.eggNest.setHatchedImmediate(pool.brain.profile.hatched || pool.isPlaydateActive());
    host.world.eggNest.setPosition(nestPos.x, nestPos.y, nestPos.z);
    this.positionCompanionsAtNest(0.58, false);

    scratchPos.set(nestPos.x, nestPos.y + 0.08, nestPos.z);
    host.world.particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 16);
    host.world.audio.vocals.playChirp(0.88);
    hud.setPlacementMode(false, false, 'place');
    if (loadedSavedStats) {
      hud.showCelebrationToast(
        `💾 Saved Room Loaded! (${loadedSavedStats.obstacleCount} obstacles • ${loadedSavedStats.hopSurfaceCount} hop spots)`,
        3200,
      );
    }
    host.actions.updateTabletHint();
  }

  public buildPhotoModalCallbacks() {
    return {
      onPersistPhotoRoom: (
        img: string,
        cal: PhotoRoomCalibration,
        opts?: { roomId?: string | null; name?: string },
      ) => this.persistPhotoRoomFromModal(img, cal, opts),
      onSelectSavedPhotoRoom: (roomId: string) => this.selectSavedPhotoRoomFromModal(roomId),
      onDeleteSavedPhotoRoom: (roomId: string) => this.deleteSavedPhotoRoomFromModal(roomId),
      onStartPhotoPlayroom: (
        img: string,
        cal: PhotoRoomCalibration,
        opts?: { roomId?: string | null; name?: string },
      ) => this.startOrApplyPhotoRoomFromModal(img, cal, opts),
      onClose: () => {
        if (this.mode.kind === 'menu_showcase') this.syncMenuShowcaseBackdrop({ userInitiated: false });
      },
    };
  }

  public readonly handleViewportResize = (): void => {
    if (this.isWebXrActive()) {
      this.lastXrFbWidth = 0;
      this.lastXrFbHeight = 0;
      return;
    }
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    this.host.render.camera.aspect = vw / Math.max(1, vh);
    this.host.render.camera.updateProjectionMatrix();
    this.host.render.renderer.setSize(vw, vh, false);
    if (this.mode.kind === 'menu_showcase') {
      const isPortraitNow = isShowcasePortraitStacked(vw, vh);
      const orientationChanged = isPortraitNow !== this.lastMenuPortraitMode;
      this.frameMenuShowcaseCamera();
      this.scheduleShowcaseCameraReframe();
      if (orientationChanged) {
        this.host.pool.syncPlaydateUi();
      }
    }
  };
}
