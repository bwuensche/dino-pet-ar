/**
 * Unified Desktop & Handheld Touch Input Director (`src/app/inputDirector.ts`).
 *
 * Deep module owning:
 *  - Desktop keyboard shortcuts (`src/core/input/desktopShortcuts.ts`)
 *  - Desktop pointer drag/pet/bubble/tug/tap handling
 *  - Handheld Tablet AR / iOS Camera AR / Photo Playroom / Touch 3D Living Room touch gestures
 *  - Shared Desktop + Handheld canonical hand-tap priority dispatch (`src/core/input/tapPriority.ts`)
 *  - Continuous zero-GC per-frame petting stroke flush (`stepPettingStrokes`)
 *  - Idempotent `attach()` / `dispose()` lifecycle with full listener & `window.blur` cleanup.
 */

import * as THREE from 'three';
import { applyTouchOrbitDelta } from '../core/platform/cameraArMath.ts';
import { resolveDesktopShortcut } from '../core/input/desktopShortcuts.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import type { DesktopTool } from '../core/hud/kidMenu.ts';
import type { PetBrain, PetZone } from '../core/brain/petBrain.ts';
import { getPetDisplayName } from '../core/domain/petState.ts';
import { worldToPhotoUv, type PhotoRoomCalibration } from '../core/spatial/photoRoomScanner.ts';
import { upsertPhotoRoom } from '../core/persistence/photoRoomStore.ts';
import { getSpeciesConfig } from '../core/domain/species.ts';
import {
  computeFlickLaunchVelocity,
  computeForwardFloorSpot,
  computeScreenFramedFishThrow,
  isUpwardFlick,
  type Vec3Like,
} from '../core/input/tabletGestures.ts';
import { isFlickThrowableTool, resolveDinoTapBehavior } from '../core/input/tapPriority.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import {
  createScratchCameraBasis,
  fillPerspectiveCameraBasis,
  type ArHardwarePort,
  type BandJamPort,
  type CompanionPoolPort,
  type CompanionSlot,
  type CompanionZoneHit,
  type InputDirectorPort,
  type PlayroomActionsPort,
  type RenderContextPort,
  type SessionPort,
  type TapSurfaceMode,
  type WorldHotspotPort,
  type WorldSubsystemsPort,
} from './playroomRuntime.ts';

export type { TapSurfaceMode };

interface ActiveTouchInfo {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  startTime: number;
}

interface PettingTrackState {
  active: boolean;
  clientX: number;
  clientY: number;
  pendingStrokePx: number;
  lastSlot: CompanionSlot | null;
  lastZone: PetZone;
  lastHitMs: number;
}

export interface InputDirectorHost {
  readonly render: Pick<RenderContextPort, 'renderer' | 'camera' | 'controls' | 'storage'>;
  readonly world: Pick<
    WorldSubsystemsPort,
    | 'roomWorld'
    | 'eggNest'
    | 'toys'
    | 'toySims'
    | 'bubbleRenderer'
    | 'particles'
    | 'audio'
    | 'playdateDirector'
    | 'playerHeadWorld'
    | 'nestPos'
    | 'isWinterSeasonActive'
  >;
  readonly ar: Pick<ArHardwarePort, 'cameraAr' | 'photoPlayroom'>;
  readonly hud: PlayroomHud;
  readonly gimmicks: GimmickCoordinator;
  readonly hotspots: WorldHotspotPort;
  readonly pool: Pick<
    CompanionPoolPort,
    | 'roster'
    | 'brain'
    | 'actor'
    | 'activeSlots'
    | 'activeMembers'
    | 'getActiveSlotBySpecies'
    | 'findByPetRay'
    | 'findByHitRay'
    | 'isPlaydateActive'
    | 'getGimmickCtx'
    | 'togglePlaydateMode'
    | 'triggerPicnicScatter'
    | 'triggerGatherPose'
    | 'focusLeadSpecies'
    | 'persistActiveRoster'
  >;
  readonly bandJam: Pick<BandJamPort, 'trigger' | 'hitBeat'>;
  readonly session: Pick<
    SessionPort,
    | 'isDesktopInteractive'
    | 'isMenuShowcaseActive'
    | 'isWebXrActive'
    | 'isHandheldOverlayActive'
    | 'isTouchLivingRoom'
    | 'isCameraArActive'
    | 'isPhotoPlayroomActive'
    | 'isDesktopPhotoBackdropActive'
    | 'isTabletScanningRoom'
    | 'isTabletPlacingNest'
    | 'setTabletPlacingNest'
    | 'getSavedPhotoRoom'
    | 'syncPhotoRoomLibraryState'
    | 'getActiveTabletCamera'
    | 'getActiveCameraBasis'
    | 'syncScreenPerchOffer'
    | 'cycleRoomTimeOfDay'
    | 'triggerMenuShowcaseGreet'
    | 'confirmTabletNestPlacement'
  >;
  readonly actions: Pick<
    PlayroomActionsPort,
    | 'clearDesktopHandPerchOffers'
    | 'toggleDesktopHandPerch'
    | 'triggerDesktopClapRecall'
    | 'spawnDesktopThermal'
    | 'spawnDesktopHoops'
    | 'triggerDesktopGroom'
    | 'triggerDesktopHighRoost'
    | 'triggerDesktopWallCling'
    | 'triggerPlaySparAction'
    | 'spawnMelonBowlingAction'
    | 'triggerBrachioTablePeekAction'
    | 'triggerBrachioNeckHugAction'
    | 'triggerBrachioStompDanceAction'
    | 'toggleXylophoneAction'
    | 'strikeXylophoneBar'
    | 'selectDesktopTool'
    | 'applySelectedTool'
    | 'spawnTabletThermal'
    | 'popBubbleWithJuice'
    | 'spawnBubbleFountain'
    | 'showBondToast'
    | 'updateHintForState'
    | 'updateTabletHint'
  >;
  readonly nowMs?: () => number;
}

export class InputDirector implements InputDirectorPort {
  private attached = false;

  // Desktop pointer state
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerIsDown = false;
  private desktopPetDownMs = 0;
  private readonly desktopPet: PettingTrackState = {
    active: false,
    clientX: 0,
    clientY: 0,
    pendingStrokePx: 0,
    lastSlot: null,
    lastZone: 'head',
    lastHitMs: 0,
  };
  private desktopBubbleDragging = false;
  private desktopTugDragging = false;
  private lastDesktopBubblePaintMs = 0;
  private lastBubbleWandAudioMs = 0;

  // Handheld touch state
  private readonly tabletTouches = new Map<number, ActiveTouchInfo>();
  private readonly tabletPet: PettingTrackState = {
    active: false,
    clientX: 0,
    clientY: 0,
    pendingStrokePx: 0,
    lastSlot: null,
    lastZone: 'head',
    lastHitMs: 0,
  };
  private tabletTugDragging = false;
  private lastTabletBubblePaintMs = 0;
  private twoFingerThermalFired = false;
  private tabletTouchOrbiting = false;
  private lastPinchDist = 0;
  private lastPinchMidX = 0;
  private lastPinchMidY = 0;

  // Pre-allocated zero-GC scratch math
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchVel = new THREE.Vector3();
  private readonly scratchCarryPos = new THREE.Vector3();
  private readonly scratchMouth = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchCamFwd = new THREE.Vector3();
  private readonly scratchCamRight = new THREE.Vector3();
  private readonly scratchCamUp = new THREE.Vector3();
  private readonly scratchCameraBasis = createScratchCameraBasis();
  private readonly scratchEggCenter = new THREE.Vector3();
  private readonly scratchEggSphere = new THREE.Sphere();
  private readonly touchOrbitSpherical = new THREE.Spherical();
  private readonly touchOrbitOffset = new THREE.Vector3();
  private readonly scratchOrbitState = { theta: 0, phi: 0, radius: 1 };
  private readonly scratchHits: THREE.Intersection[] = [];
  private readonly scratchSurfaceHits: THREE.Intersection[] = [];
  private readonly scratchFloorHits: THREE.Intersection[] = [];
  private readonly scratchAerialHits: THREE.Intersection[] = [];
  private readonly scratchPetHit: CompanionZoneHit = {
    slot: null as unknown as CompanionSlot,
    zone: 'head',
  };
  private readonly dinoHitTargetsBuf: THREE.Object3D[] = [];
  private readonly scratchDinoTapCtx = {
    playdateActive: false,
    state: 'IDLE' as PetBrain['state'],
    ballActiveOrCarried: false,
    carryingBall: false,
    isFlyingSpecies: false,
    distToNestM: 99,
  };

  constructor(private readonly host: InputDirectorHost) {}

  private getNowMs(): number {
    return this.host.nowMs ? this.host.nowMs() : performance.now();
  }

  public clearTugDragState(): void {
    this.desktopTugDragging = false;
    this.tabletTugDragging = false;
  }

  public handleTugPlayerRelease(): void {
    const { host } = this;
    const rexSlot = host.pool.getActiveSlotBySpecies('rex_baby');
    const result = host.world.toySims.tugRope.releasePlayerHold(
      host.world.nestPos.y,
      rexSlot?.brain.yaw ?? host.pool.brain.yaw,
    );
    if (result === 'rex_tumble_win' && rexSlot) {
      rexSlot.brain.notifyTugRexTumbleWin();
      host.pool.persistActiveRoster();
      host.actions.showBondToast('🪢 Baby T-Rex won the Tug-of-War!', 2400, {
        tone: 'celebration',
        iconText: '🪢 🦖 💨',
      });
    } else if (result === 'dropped') {
      host.gimmicks.enterRest('tug_rope', { allowAutonomousTrigger: true });
    }
    host.actions.updateHintForState();
    host.actions.updateTabletHint();
  }

  /**
   * Flushes continuous Desktop mouse & Handheld touch petting strokes once per frame
   * (smooth hold + stroke travel + 380 ms rub-turnaround grace). Zero allocations.
   */
  public stepPettingStrokes(dt: number, nowMs: number): void {
    const { host } = this;
    const brain = host.pool.brain;
    if (!brain.isHatchedAndReady()) return;

    if (
      host.session.isDesktopInteractive() &&
      !host.session.isWebXrActive() &&
      !host.session.isMenuShowcaseActive() &&
      this.pointerIsDown &&
      this.desktopPet.active &&
      host.hud.getActiveTool() === 'hand'
    ) {
      this.setRayFromDesktopPointer(this.desktopPet.clientX, this.desktopPet.clientY);
      this.flushPettingStroke(this.desktopPet, dt, nowMs);
      return;
    }

    if (
      host.session.isHandheldOverlayActive() &&
      !host.session.isTabletScanningRoom() &&
      !host.session.isTabletPlacingNest() &&
      this.tabletPet.active &&
      host.hud.getActiveTool() === 'hand'
    ) {
      this.setRayFromTabletScreen(this.tabletPet.clientX, this.tabletPet.clientY);
      this.flushPettingStroke(this.tabletPet, dt, nowMs);
    }
  }

  private flushPettingStroke(track: PettingTrackState, dt: number, nowMs: number): void {
    const { host, raycaster, scratchPetHit } = this;
    const hitPet = host.pool.findByPetRay(raycaster, scratchPetHit);
    const strokeTravelM = Math.min(0.08, track.pendingStrokePx * 0.0024);
    track.pendingStrokePx = 0;
    if (hitPet) {
      track.lastSlot = hitPet.slot;
      track.lastZone = hitPet.zone;
      track.lastHitMs = nowMs;
      hitPet.slot.brain.applyPetting(hitPet.zone, dt, strokeTravelM);
      if (host.pool.isPlaydateActive()) {
        host.world.playdateDirector.notifyBuddyPetting(
          host.pool.activeMembers,
          hitPet.slot.speciesId,
          host.world.playerHeadWorld.x,
          host.world.playerHeadWorld.z,
          host.world.roomWorld.playArea,
        );
      }
    } else if (
      track.lastSlot &&
      host.pool.activeSlots.includes(track.lastSlot) &&
      strokeTravelM > 0.002 &&
      nowMs - track.lastHitMs <= 380
    ) {
      track.lastSlot.brain.applyPetting(track.lastZone, dt, strokeTravelM);
    }
  }

  /** Idempotent DOM/window listener registration. Pair with `dispose()` on teardown. */
  public attach(): void {
    if (this.attached) return;
    this.attached = true;
    const dom = this.host.render.renderer.domElement;
    const touchStage = this.host.hud.getTouchStage();

    window.addEventListener('keydown', this.onKeyDown);
    dom.addEventListener('pointerdown', this.onDesktopPointerDown);
    dom.addEventListener('pointermove', this.onDesktopPointerMove);
    dom.addEventListener('pointerup', this.onDesktopPointerUp);
    dom.addEventListener('pointercancel', this.clearDesktopPointerState);
    window.addEventListener('pointerup', this.clearDesktopPointerState);
    window.addEventListener('blur', this.onWindowBlur);

    touchStage.addEventListener('pointerdown', this.onTabletPointerDown);
    touchStage.addEventListener('pointermove', this.onTabletPointerMove);
    touchStage.addEventListener('pointerup', this.onTabletPointerUp);
    touchStage.addEventListener('pointercancel', this.onTabletPointerCancel);
  }

  public dispose(): void {
    if (!this.attached) return;
    this.attached = false;
    const dom = this.host.render.renderer.domElement;
    const touchStage = this.host.hud.getTouchStage();

    window.removeEventListener('keydown', this.onKeyDown);
    dom.removeEventListener('pointerdown', this.onDesktopPointerDown);
    dom.removeEventListener('pointermove', this.onDesktopPointerMove);
    dom.removeEventListener('pointerup', this.onDesktopPointerUp);
    dom.removeEventListener('pointercancel', this.clearDesktopPointerState);
    window.removeEventListener('pointerup', this.clearDesktopPointerState);
    window.removeEventListener('blur', this.onWindowBlur);

    touchStage.removeEventListener('pointerdown', this.onTabletPointerDown);
    touchStage.removeEventListener('pointermove', this.onTabletPointerMove);
    touchStage.removeEventListener('pointerup', this.onTabletPointerUp);
    touchStage.removeEventListener('pointercancel', this.onTabletPointerCancel);

    this.resetAllPointerAndTouchState();
  }

  /** Directly dispatches a desktop shortcut key (used by `keydown` listener & unit tests). */
  public handleKeyPress(key: string): boolean {
    const { host } = this;
    if (!host.session.isDesktopInteractive() || host.session.isWebXrActive()) return false;
    const shortcut = resolveDesktopShortcut(key);
    if (!shortcut) return false;

    const brain = host.pool.brain;
    switch (shortcut.kind) {
      case 'toggle_hand_perch': {
        const offered = host.actions.toggleDesktopHandPerch(shortcut.side);
        host.hud.setHandPerchOffered(shortcut.side, offered);
        return true;
      }
      case 'clap_recall':
        host.actions.triggerDesktopClapRecall('desktop');
        return true;
      case 'spawn_thermal':
        host.actions.spawnDesktopThermal();
        return true;
      case 'spawn_hoops':
        host.actions.spawnDesktopHoops();
        return true;
      case 'groom':
        host.actions.triggerDesktopGroom(false);
        return true;
      case 'tug_or_high_roost':
        if (brain.isRex()) {
          host.hud.setActiveTool('tug_rope');
          host.actions.selectDesktopTool('tug_rope');
        } else {
          host.actions.triggerDesktopHighRoost(false);
        }
        return true;
      case 'wall_cling':
        host.actions.triggerDesktopWallCling(false);
        return true;
      case 'takeoff':
        host.actions.clearDesktopHandPerchOffers();
        brain.commandTakeoff(host.world.roomWorld.playArea);
        host.actions.updateHintForState();
        return true;
      case 'play_spar':
        host.actions.triggerPlaySparAction();
        return true;
      case 'melon_bowling':
        host.actions.spawnMelonBowlingAction();
        return true;
      case 'select_species_tool':
        if (shortcut.requires === 'brachio' && !brain.isBrachiosaurus()) return false;
        if (shortcut.requires === 'flyer' && !brain.isFlyingSpecies()) return false;
        if (shortcut.requires === 'trike' && !brain.isTriceratops()) return false;
        if (shortcut.requires === 'winter' && !host.world.isWinterSeasonActive()) return false;
        host.hud.setActiveTool(shortcut.tool);
        host.actions.selectDesktopTool(shortcut.tool);
        return true;
      case 'brachio_table_peek':
        host.actions.triggerBrachioTablePeekAction();
        return true;
      case 'brachio_neck_hug':
        host.actions.triggerBrachioNeckHugAction();
        return true;
      case 'brachio_stomp_dance':
        host.actions.triggerBrachioStompDanceAction();
        return true;
      case 'toggle_playdate':
        void host.pool.togglePlaydateMode();
        return true;
      case 'band_jam_or_beat':
        if (host.pool.isPlaydateActive()) {
          if (
            (host.world.toys.hasActiveBandInstruments() || host.world.toys.isTambourineActive()) &&
            host.world.playdateDirector.isBandJamActive(host.pool.activeMembers)
          ) {
            host.bandJam.hitBeat(null);
          } else {
            host.bandJam.trigger();
          }
          return true;
        }
        return false;
      case 'picnic_scatter':
        if (!host.pool.isPlaydateActive()) return false;
        host.pool.triggerPicnicScatter();
        return true;
      case 'gather_pose':
        if (!host.pool.isPlaydateActive()) return false;
        host.pool.triggerGatherPose();
        return true;
      case 'hide_under_table':
        host.gimmicks.activate('table_hide', host.pool.getGimmickCtx());
        brain.hideUnderTable(host.world.roomWorld.playArea, {
          x: host.world.playerHeadWorld.x,
          z: host.world.playerHeadWorld.z,
        });
        host.actions.updateHintForState();
        return true;
      case 'toggle_xylophone':
        host.actions.toggleXylophoneAction();
        return true;
      case 'toggle_room_mesh': {
        const next = !host.world.roomWorld.isDebugWireframeEnabled();
        host.world.roomWorld.setDebugWireframe(next);
        host.hud.setRoomDebugActive(next);
        return true;
      }
      case 'cycle_time_of_day':
        host.session.cycleRoomTimeOfDay();
        return true;
    }
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    this.handleKeyPress(e.key);
  };

  // ---- Ray & Geometry Helpers ----

  private setRayFromDesktopPointer(clientX: number, clientY: number): void {
    const w = typeof window !== 'undefined' && window.innerWidth > 0 ? window.innerWidth : 1280;
    const h = typeof window !== 'undefined' && window.innerHeight > 0 ? window.innerHeight : 720;
    this.pointerNdc.x = (clientX / w) * 2 - 1;
    this.pointerNdc.y = -(clientY / h) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.host.render.camera);
  }

  private setRayFromTabletScreen(clientX: number, clientY: number): void {
    const rect = this.host.hud.getHandheldOverlayRoot().getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : window.innerWidth;
    const h = rect.height > 0 ? rect.height : window.innerHeight;
    this.pointerNdc.x = ((clientX - rect.left) / w) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / h) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.host.session.getActiveTabletCamera());
  }

  private computeTugAnchorFromRay(ray: THREE.Raycaster, floorY: number, out: THREE.Vector3): THREE.Vector3 {
    this.scratchHits.length = 0;
    ray.intersectObject(this.host.world.roomWorld.floorHitPlane, false, this.scratchHits);
    if (this.scratchHits.length > 0) {
      out.copy(this.scratchHits[0].point);
    } else {
      out.copy(ray.ray.origin).addScaledVector(ray.ray.direction, 1.35);
    }
    const a = this.host.world.roomWorld.playArea;
    out.x = Math.max(a.centerX - a.halfWidth + 0.16, Math.min(a.centerX + a.halfWidth - 0.16, out.x));
    out.z = Math.max(a.centerZ - a.halfDepth + 0.16, Math.min(a.centerZ + a.halfDepth - 0.16, out.z));
    out.y = floorY + 0.3;
    return out;
  }

  public resolveTabletFloorPoint(
    hits: THREE.Intersection[],
    outPt: THREE.Vector3,
    maxDist = 4.5,
    rayDir: THREE.Vector3 = this.raycaster.ray.direction,
  ): THREE.Vector3 {
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    if (hits.length > 0) {
      const hitPt = hits[0].point;
      const dx = hitPt.x - scratchCamPos.x;
      const dz = hitPt.z - scratchCamPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist && dist > 1e-3) {
        const s = maxDist / dist;
        outPt.set(scratchCamPos.x + dx * s, host.world.nestPos.y, scratchCamPos.z + dz * s);
      } else {
        outPt.copy(hitPt);
      }
      return outPt;
    }

    // Ray aimed near or above the horizon: project cleanly ~1.55m forward along the tapped ray onto floorY!
    const hLen = Math.hypot(rayDir.x, rayDir.z);
    if (hLen > 0.05) {
      outPt.set(
        scratchCamPos.x + (rayDir.x / hLen) * 1.55,
        host.world.nestPos.y,
        scratchCamPos.z + (rayDir.z / hLen) * 1.55,
      );
    } else {
      const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.world.nestPos.y, 1.45);
      outPt.set(spot.x, host.world.nestPos.y, spot.z);
    }
    return outPt;
  }

  private launchFramedFish(
    mode: TapSurfaceMode,
    targetPoint: Vec3Like | null,
    flickVelocity: Vec3Like | null,
    sparkleCount: number,
  ): void {
    const { host, scratchPos, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const cam = mode === 'tablet' ? host.session.getActiveTabletCamera() : host.render.camera;
    if (mode === 'tablet') {
      host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    }
    const camBasis = fillPerspectiveCameraBasis(
      cam,
      scratchCamPos,
      scratchCamFwd,
      scratchCamRight,
      scratchCamUp,
      this.scratchCameraBasis,
      mode === 'desktop',
    );
    const { roomWorld, toySims, particles, audio } = host.world;
    const { origin: o, velocity: v } = computeScreenFramedFishThrow({
      camera: camBasis,
      floorY: roomWorld.playArea.floorY,
      roomBounds: roomWorld.tier === 'ar_playpen' ? null : roomWorld.playArea,
      targetPoint,
      flickVelocity,
    });
    scratchPos.set(o.x, o.y, o.z);
    host.gimmicks.activate('treat', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
    toySims.treats.tossTreat('fish', o.x, o.y, o.z, v.x, v.y, v.z, true);
    particles.burstSparkles(scratchPos, [0xa6f0ff, 0xe8fbff, 0x62d9cb], sparkleCount);
    audio.toys.playThrowWhoosh();
  }

  private launchBallToward(mode: TapSurfaceMode, targetPt: THREE.Vector3): void {
    const { host, scratchPos, scratchVel, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } =
      this;
    if (mode === 'tablet') {
      const brain = host.pool.brain;
      host.world.roomWorld.ensureArPlaypenIncludes(targetPt.x, targetPt.z, brain.x, brain.z);
      host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos
        .copy(scratchCamPos)
        .addScaledVector(scratchCamFwd, 0.26)
        .addScaledVector(scratchCamUp, -0.12);
    } else {
      scratchPos.copy(host.render.camera.position);
      scratchPos.y -= 0.14;
    }
    scratchVel.subVectors(targetPt, scratchPos);
    const dist = Math.max(0.4, Math.hypot(scratchVel.x, scratchVel.z));
    const flightTime = Math.min(0.85, Math.max(0.35, dist / 2.6));
    scratchVel.x /= flightTime;
    scratchVel.z /= flightTime;
    scratchVel.y = (targetPt.y + 0.08 - scratchPos.y + 0.5 * 7.8 * flightTime * flightTime) / flightTime;
    host.gimmicks.activate('fetch_ball', host.pool.getGimmickCtx(), { phase: 'active' });
    const { x: px, y: py, z: pz } = scratchPos;
    host.world.toySims.fetchBall.throwBall(px, py, pz, scratchVel.x, scratchVel.y, scratchVel.z);
    host.world.audio.toys.playThrowWhoosh();
  }

  private startTugRopeDrag(mode: TapSurfaceMode): boolean {
    const { host, raycaster, scratchPos, scratchMouth } = this;
    if (host.hotspots.hitsNestCushionByRay(raycaster)) {
      return false;
    }
    if (mode === 'desktop') {
      this.desktopTugDragging = true;
      host.render.controls.enabled = false;
    } else {
      this.tabletTugDragging = true;
    }
    this.computeTugAnchorFromRay(raycaster, host.world.nestPos.y, scratchPos);
    const tugRope = host.world.toySims.tugRope;
    if (tugRope.mode === 'tug_player') {
      tugRope.setPlayerAnchor(scratchPos, host.world.nestPos.y);
    } else {
      host.gimmicks.activate('tug_rope', host.pool.getGimmickCtx(), { phase: 'held' });
      if (tugRope.mode === 'tug_buddy') {
        const activeSlots = host.pool.activeSlots;
        for (let i = 0; i < activeSlots.length; i++) {
          if (activeSlots[i].speciesId !== 'rex_baby') {
            activeSlots[i].brain.clearGimmick('tug_rope');
          }
        }
        const rexSlot = host.pool.getActiveSlotBySpecies('rex_baby');
        if (rexSlot) {
          rexSlot.actor.getMouthWorldPosition(scratchMouth);
          tugRope.startPlayerInvite(scratchPos, host.world.nestPos.y);
          tugRope.startPlayerTug(scratchMouth);
          host.gimmicks.activate('tug_rope', host.pool.getGimmickCtx(), { phase: 'active' });
        } else {
          tugRope.startPlayerInvite(scratchPos, host.world.nestPos.y);
        }
      } else {
        tugRope.startPlayerInvite(scratchPos, host.world.nestPos.y);
      }
      host.world.particles.burstSparkles(scratchPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
      host.world.audio.world.playUiPop(1.06);
    }
    return true;
  }

  private orbitTouchLivingRoomCamera(dxPx: number, dyPx: number, pinchScale = 1.0): void {
    const { host, touchOrbitOffset, touchOrbitSpherical, scratchOrbitState } = this;
    const minDim = Math.min(window.innerWidth || 400, window.innerHeight || 400);
    touchOrbitOffset.subVectors(host.render.camera.position, host.render.controls.target);
    touchOrbitSpherical.setFromVector3(touchOrbitOffset);
    scratchOrbitState.theta = touchOrbitSpherical.theta;
    scratchOrbitState.phi = touchOrbitSpherical.phi;
    scratchOrbitState.radius = touchOrbitSpherical.radius;
    const next = applyTouchOrbitDelta(scratchOrbitState, dxPx, dyPx, pinchScale, minDim);
    touchOrbitSpherical.set(next.radius, next.phi, next.theta);
    touchOrbitOffset.setFromSpherical(touchOrbitSpherical);
    host.render.camera.position.copy(host.render.controls.target).add(touchOrbitOffset);
    host.render.camera.lookAt(host.render.controls.target);
    host.render.controls.update();
  }

  /** Reads the first two active touches from `this.tabletTouches` without allocating an array. */
  private getFirstTwoTouches(): [ActiveTouchInfo, ActiveTouchInfo] | null {
    let first: ActiveTouchInfo | null = null;
    for (const t of this.tabletTouches.values()) {
      if (!first) {
        first = t;
      } else {
        return [first, t];
      }
    }
    return null;
  }

  // ---- Shared Desktop + Handheld Tap Dispatch ----

  public handleToolOrHandTap(mode: TapSurfaceMode, tool: DesktopTool, rayOverride?: THREE.Raycaster): void {
    const {
      host,
      scratchPos,
      scratchDir,
      scratchVel,
      scratchCarryPos,
      scratchCamPos,
      scratchCamFwd,
      scratchCamRight,
      scratchCamUp,
      scratchSurfaceHits,
      scratchFloorHits,
      scratchAerialHits,
      scratchPetHit,
    } = this;
    const raycaster = rayOverride ?? this.raycaster;
    const brain = host.pool.brain;
    const activeSlots = host.pool.activeSlots;
    const activeMembers = host.pool.activeMembers;
    const roster = host.pool.roster;
    const { nestPos, roomWorld, toys, toySims, bubbleRenderer, particles, audio } = host.world;
    const { gimmicks } = host;

    const refreshHint = () => {
      if (mode === 'desktop') host.actions.updateHintForState();
      else host.actions.updateTabletHint();
    };

    // Nest bedtime cushion tap ALWAYS takes priority even while a non-hand ongoing gimmick tool is active
    // (short-circuits when `tool === 'hand'` so hand taps skip redundant cushion raycasting).
    if (tool !== 'hand' && host.hotspots.hitsNestCushionByRay(raycaster)) {
      host.hotspots.activateNestHotspot('cushion', 0);
      return;
    }

    scratchSurfaceHits.length = 0;
    raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false, scratchSurfaceHits);
    scratchFloorHits.length = 0;
    raycaster.intersectObject(roomWorld.floorHitPlane, false, scratchFloorHits);

    switch (tool) {
      case 'fish': {
        this.launchFramedFish(
          mode,
          scratchSurfaceHits.length > 0 ? scratchSurfaceHits[0].point : null,
          null,
          8,
        );
        refreshHint();
        return;
      }
      case 'amber': {
        gimmicks.activate('amber_treasure', host.pool.getGimmickCtx(), { phase: 'active' });
        const pt =
          mode === 'tablet'
            ? this.resolveTabletFloorPoint(scratchSurfaceHits, scratchCarryPos, 4.2, raycaster.ray.direction)
            : scratchSurfaceHits[0]?.point;
        if (pt) {
          if (mode === 'tablet') roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
          toySims.aerial.spawnTreasureInRoom(pt.x, nestPos.y, pt.z);
          particles.burstSparkles(pt, [0xffd466, 0xf5a623, 0xffffff], 14);
        } else {
          toySims.aerial.spawnTreasureInRoom(0.65, nestPos.y, -0.65);
        }
        audio.gimmicks.playTreasureGlint();
        refreshHint();
        return;
      }
      case 'melon': {
        if (mode === 'desktop' && scratchFloorHits.length === 0) return;
        const pt =
          mode === 'tablet'
            ? this.resolveTabletFloorPoint(scratchFloorHits, scratchCarryPos, 4.2, raycaster.ray.direction)
            : scratchFloorHits[0].point;
        if (mode === 'tablet') {
          roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
        }
        gimmicks.activate('melon_bowling', host.pool.getGimmickCtx(), { phase: 'active' });
        scratchDir.set(pt.x - brain.x, 0, pt.z - brain.z);
        if (scratchDir.lengthSq() < 0.04) scratchDir.set(Math.sin(brain.yaw), 0, Math.cos(brain.yaw));
        scratchDir.normalize();
        const { x: dx, z: dz } = scratchDir;
        toySims.bowling.spawnLane(pt.x - dx * 0.52, pt.z - dz * 0.52, dx, dz, roomWorld.playArea);
        if (host.pool.isPlaydateActive()) {
          host.world.playdateDirector.notifyBuddyCheerSquad(activeMembers, 'trike_baby', pt.x, pt.z);
        }
        particles.burstSparkles(pt, [0x8ce076, 0xf0c975, 0xffffff], 14);
        audio.toys.playThrowWhoosh();
        refreshHint();
        return;
      }
      case 'flower_ring': {
        const targetPt =
          mode === 'tablet'
            ? this.resolveTabletFloorPoint(scratchFloorHits, scratchCarryPos, 4.2, raycaster.ray.direction)
            : scratchFloorHits.length > 0
              ? scratchFloorHits[0].point
              : scratchCarryPos.set(brain.x, nestPos.y, brain.z);
        if (mode === 'tablet') {
          roomWorld.ensureArPlaypenIncludes(targetPt.x, targetPt.z, brain.x, brain.z);
          host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
          scratchPos
            .copy(scratchCamPos)
            .addScaledVector(scratchCamFwd, 0.28)
            .addScaledVector(scratchCamUp, -0.1);
        } else {
          host.render.camera.getWorldPosition(scratchCamPos);
          host.render.camera.getWorldDirection(scratchCamFwd);
          scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.35);
          scratchPos.y = Math.max(nestPos.y + 0.55, scratchPos.y - 0.12);
        }
        const brachioSlot = host.pool.getActiveSlotBySpecies('brachio_baby');
        const bBrain = brachioSlot?.brain ?? brain;
        const aimX = bBrain.isBrachiosaurus() ? bBrain.x * 0.7 + targetPt.x * 0.3 : targetPt.x;
        const aimZ = bBrain.isBrachiosaurus() ? bBrain.z * 0.7 + targetPt.z * 0.3 : targetPt.z;
        gimmicks.activate('flower_ring', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
        toySims.flowerRing.tossToward(scratchPos.x, scratchPos.y, scratchPos.z, aimX, nestPos.y + 0.42, aimZ);
        particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 12);
        audio.toys.playThrowWhoosh();
        refreshHint();
        return;
      }
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fern':
      case 'leaf_branch': {
        const treatHits = scratchSurfaceHits.length > 0 ? scratchSurfaceHits : scratchFloorHits;
        if (mode === 'desktop' && treatHits.length === 0) return;
        const pt =
          mode === 'tablet'
            ? this.resolveTabletFloorPoint(treatHits, scratchCarryPos, 4.2, raycaster.ray.direction)
            : treatHits[0].point;
        if (mode === 'tablet') {
          roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
        }
        gimmicks.activate('treat', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
        const spawnBaseY = Math.max(roomWorld.playArea.floorY, pt.y);
        toySims.treats.spawnTreatOnFloor(tool, pt.x, spawnBaseY, pt.z);
        particles.burstSparkles(
          pt,
          tool === 'pepper'
            ? [0xff5722, 0xffd166]
            : tool === 'fern' || tool === 'leaf_branch'
              ? [0x45b85a, 0x8ce06c, 0xffe37d]
              : [0xffe37d, 0x62d9cb],
          8,
        );
        audio.world.playUiPop(1.06);
        refreshHint();
        return;
      }
      case 'ball': {
        if (mode === 'tablet') {
          const pt = this.resolveTabletFloorPoint(
            scratchSurfaceHits,
            scratchCarryPos,
            4.2,
            raycaster.ray.direction,
          );
          this.launchBallToward('tablet', pt);
          refreshHint();
        } else if (scratchSurfaceHits.length > 0) {
          this.launchBallToward('desktop', scratchSurfaceHits[0].point);
          refreshHint();
        }
        return;
      }
      case 'snowball': {
        if (!host.world.isWinterSeasonActive()) return;
        if (mode === 'tablet') {
          host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
          scratchPos
            .copy(scratchCamPos)
            .addScaledVector(scratchCamFwd, 0.25)
            .addScaledVector(scratchCamUp, -0.12);
        } else {
          scratchPos.copy(host.render.camera.position);
          scratchPos.y -= 0.14;
        }
        this.dinoHitTargetsBuf.length = 0;
        for (let i = 0; i < activeSlots.length; i++) {
          this.dinoHitTargetsBuf.push(activeSlots[i].actor.hitTarget);
        }
        this.scratchHits.length = 0;
        raycaster.intersectObjects(this.dinoHitTargetsBuf, false, this.scratchHits);
        if (this.scratchHits.length > 0) {
          gimmicks.activate('snowball', host.pool.getGimmickCtx(), { phase: 'active', uses: 4 });
          const hitPt = this.scratchHits[0].point;
          scratchVel.subVectors(hitPt, scratchPos);
          const snowDist = Math.max(0.45, scratchVel.length());
          const ft = Math.min(0.58, Math.max(0.24, snowDist / 3.4));
          scratchVel.x /= ft;
          scratchVel.z /= ft;
          scratchVel.y = (hitPt.y - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
          toySims.snowball.throwSnowball(
            scratchPos.x,
            scratchPos.y,
            scratchPos.z,
            scratchVel.x,
            scratchVel.y,
            scratchVel.z,
          );
          audio.toys.playSnowFling();
          refreshHint();
          return;
        }
        if (mode === 'desktop' && scratchSurfaceHits.length === 0) return;
        gimmicks.activate('snowball', host.pool.getGimmickCtx(), { phase: 'active', uses: 4 });
        const pt =
          mode === 'tablet'
            ? this.resolveTabletFloorPoint(scratchSurfaceHits, scratchCarryPos, 4.2, raycaster.ray.direction)
            : scratchSurfaceHits[0].point;
        if (mode === 'tablet') {
          roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
        }
        scratchVel.subVectors(pt, scratchPos);
        const snowFloorDist = Math.max(0.45, Math.hypot(scratchVel.x, scratchVel.z));
        const ft = Math.min(0.82, Math.max(0.36, snowFloorDist / 2.6));
        scratchVel.x /= ft;
        scratchVel.z /= ft;
        scratchVel.y = (pt.y + 0.06 - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
        toySims.snowball.throwSnowball(
          scratchPos.x,
          scratchPos.y,
          scratchPos.z,
          scratchVel.x,
          scratchVel.y,
          scratchVel.z,
        );
        audio.toys.playSnowFling();
        refreshHint();
        return;
      }
      case 'firefly': {
        if (mode === 'tablet') {
          const pt = this.resolveTabletFloorPoint(
            scratchSurfaceHits,
            scratchCarryPos,
            4.2,
            raycaster.ray.direction,
          );
          roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
          toySims.aerial.setFireflyTarget(pt.x, pt.y + 0.16, pt.z);
          audio.toys.playFireflyChime();
        } else if (scratchSurfaceHits.length > 0) {
          const pt = scratchSurfaceHits[0].point;
          toySims.aerial.setFireflyTarget(pt.x, pt.y + 0.15, pt.z);
          audio.toys.playFireflyChime();
        }
        return;
      }
      case 'bubbles':
      case 'tug_rope':
        return;
      case 'hand':
        break;
    }

    // ---- Default 'hand' tool: canonical short-circuiting priority chain (zero per-tap closures) ----
    // Precedence: Xylophone > Welcome Gift > Bubble > Band Tambourine > Band Instrument > Floor Ball >
    // Floor Tug Rope > Companion > Cozy Nest > Living Room > Aerial Roost / Floor Beckon.
    const xyloBar = toys.hitTestXylophoneRay(raycaster);
    if (xyloBar !== null) {
      gimmicks.touchActivity('xylophone');
      host.actions.strikeXylophoneBar(xyloBar);
      const xyloStim = toySims.keepsakes.getXylophoneStimulus();
      if (xyloStim && brain.state !== 'XYLOPHONE_PLAY' && brain.state !== 'XYLOPHONE_APPROACH') {
        brain.inviteToXylophone(xyloStim, roomWorld.playArea);
      }
      return;
    }

    const rOrg = raycaster.ray.origin;
    const rDir = raycaster.ray.direction;
    if (
      toySims.keepsakes.tryCollectWelcomeGiftRay(rOrg.x, rOrg.y, rOrg.z, rDir.x, rDir.y, rDir.z, scratchPos)
    ) {
      gimmicks.recordUse('welcome_gift', host.pool.getGimmickCtx());
      particles.burstGoldenHearts(scratchPos, 10);
      particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 16);
      audio.toys.playWelcomeGiftDrop();
      host.actions.showBondToast('🎁 Collected your dino’s welcome gift! 💛', 2400, {
        tone: 'celebration',
        iconText: '🎁 💛 ✨',
      });
      return;
    }

    const bubbleId = bubbleRenderer.raycastBubbleId(
      raycaster.ray.origin,
      raycaster.ray.direction,
      toySims.bubbles,
      mode === 'tablet' ? 0.065 : undefined,
    );
    if (bubbleId !== null) {
      const popped = toySims.bubbles.popById(bubbleId, true, null);
      if (popped) host.actions.popBubbleWithJuice(popped, 1);
      return;
    }

    if (toys.hitTestTambourine(raycaster.ray)) {
      host.bandJam.hitBeat(null);
      return;
    }

    const bandInst = toys.hitTestBandInstrument(raycaster.ray);
    if (bandInst !== null) {
      host.bandJam.hitBeat(bandInst);
      return;
    }

    if (
      toySims.fetchBall.hitTestRay(
        rOrg.x,
        rOrg.y,
        rOrg.z,
        rDir.x,
        rDir.y,
        rDir.z,
        mode === 'tablet' ? 0.24 : 0.14,
      )
    ) {
      const bp = toySims.fetchBall.pos;
      scratchPos.set(bp.x, bp.y, bp.z);
      gimmicks.dismiss('fetch_ball', 'manual_toggle', host.pool.getGimmickCtx());
      particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
      audio.vocals.playChirp(0.85);
      host.hud.setActiveTool('ball');
      if (mode === 'tablet') {
        host.actions.applySelectedTool('ball');
        host.hud.setHint('🎾 Picked up the ball! Flick up to throw!');
      } else {
        host.actions.selectDesktopTool('ball');
        host.hud.setHint('Picked up the Fetch Ball! Click anywhere in the room to throw it again!');
      }
      return;
    }

    if (
      host.pool.getActiveSlotBySpecies('rex_baby') &&
      toySims.tugRope.hitTestFloorRay(rOrg.x, rOrg.y, rOrg.z, rDir.x, rDir.y, rDir.z, 0.22)
    ) {
      if (roster.activeSpeciesId !== 'rex_baby') {
        host.pool.focusLeadSpecies('rex_baby', true);
      }
      host.hud.setActiveTool('tug_rope');
      if (mode === 'tablet') {
        host.actions.applySelectedTool('tug_rope');
        host.hud.setHint('🪢 Picked up the Tug Rope! Touch & drag to play Tug-of-War!');
      } else {
        host.actions.selectDesktopTool('tug_rope');
        host.hud.setHint('Picked up the Tug Rope! Click & drag to play Tug-of-War with Baby T-Rex!');
      }
      audio.world.playUiPop(1.08);
      return;
    }

    const hitTapPet = host.pool.findByPetRay(raycaster, scratchPetHit);
    const hitSlot = hitTapPet?.slot ?? host.pool.findByHitRay(raycaster);
    if (hitSlot) {
      let anyCarryingBall = false;
      for (let i = 0; i < activeSlots.length; i++) {
        if (activeSlots[i].brain.carryingBall) {
          anyCarryingBall = true;
          break;
        }
      }
      const tapCtx = this.scratchDinoTapCtx;
      tapCtx.playdateActive = host.pool.isPlaydateActive();
      tapCtx.state = hitSlot.brain.state;
      tapCtx.ballActiveOrCarried = Boolean(toySims.fetchBall.getStimulus()?.active) || anyCarryingBall;
      tapCtx.carryingBall = hitSlot.brain.carryingBall;
      tapCtx.isFlyingSpecies = hitSlot.brain.isFlyingSpecies();
      tapCtx.distToNestM = Math.hypot(hitSlot.brain.x - nestPos.x, hitSlot.brain.z - nestPos.z);
      const dinoAction = resolveDinoTapBehavior(tapCtx);
      switch (dinoAction) {
        case 'band_jam_solo':
          host.bandJam.hitBeat(hitSlot.speciesId);
          return;
        case 'spar_jump_in':
          if (
            host.world.playdateDirector.trySparPlayerJumpIn(
              activeMembers,
              host.world.playerHeadWorld.x,
              host.world.playerHeadWorld.z,
            )
          ) {
            host.pool.persistActiveRoster();
            return;
          }
          break;
        case 'fetch_pass_call': {
          host.world.playdateDirector.callPassToBuddy(hitSlot.speciesId);
          const hCfg = getSpeciesConfig(hitSlot.speciesId);
          hitSlot.actor.pulseLeadFocusHalo(hCfg.accentHex);
          hitSlot.actor.getHeadWorldPosition(scratchPos);
          particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
          audio.pushSpecies(hitSlot.speciesId);
          try {
            audio.vocals.playChirp(0.95);
          } finally {
            audio.popSpecies();
          }
          host.actions.showBondToast(
            `🎾 Passing next to ${getPetDisplayName(hitSlot.brain.profile, true)}!`,
            1800,
            {
              tone: 'action',
              iconText: `🎾 ${hCfg.emoji} ✨`,
            },
          );
          return;
        }
        case 'nest_bedtime_cushion':
          if (host.hotspots.activateNestHotspot('cushion', 0)) return;
          break;
        case 'high_five_or_pat':
          break;
      }
      if (hitSlot.speciesId !== roster.activeSpeciesId) host.pool.focusLeadSpecies(hitSlot.speciesId, true);
      if (hitSlot.brain.tryCompleteHighFive()) {
        host.pool.persistActiveRoster();
        refreshHint();
        return;
      }
      const tappedZone: PetZone = hitTapPet ? hitTapPet.zone : 'head';
      const earnedCarePat = hitSlot.brain.registerQuickPat(tappedZone);
      hitSlot.brain.celebrateHop(!earnedCarePat);
      host.pool.persistActiveRoster();
      refreshHint();
      return;
    }

    if (host.hotspots.tryInteractNestByRay(raycaster)) return;
    if (host.hotspots.tryInteractToyBasketByRay(raycaster)) return;
    if (host.hotspots.tryInteractLivingRoomByRay(raycaster)) return;

    if (brain.isFlyingSpecies() && scratchSurfaceHits.length === 0) {
      scratchAerialHits.length = 0;
      raycaster.intersectObjects(roomWorld.getAerialRaycastTargets(), false, scratchAerialHits);
      if (scratchAerialHits.length > 0) {
        const pt = scratchAerialHits[0].point;
        if (mode === 'tablet') roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
        brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
        particles.burstSparkles(pt, [0xfbbf24, 0xe879f9, 0xffffff], mode === 'tablet' ? 12 : 10);
        if (mode === 'tablet') {
          host.hud.setHint('🦅 Flying right over!');
        } else {
          host.actions.updateHintForState();
        }
        return;
      }
    }

    if (scratchSurfaceHits.length > 0 || mode === 'tablet') {
      const targetPt =
        mode === 'tablet'
          ? this.resolveTabletFloorPoint(scratchSurfaceHits, scratchCarryPos, 4.5, raycaster.ray.direction)
          : scratchSurfaceHits[0].point;
      if (mode === 'tablet') {
        roomWorld.ensureArPlaypenIncludes(targetPt.x, targetPt.z, brain.x, brain.z);
      }
      brain.beckonTo(roomWorld.playArea, targetPt.x, targetPt.z, targetPt.y);
      if (host.pool.isPlaydateActive()) {
        host.world.playdateDirector.notifyLeaderMove(
          activeMembers,
          roster.activeSpeciesId,
          targetPt.x,
          targetPt.z,
          roomWorld.playArea,
        );
      }
      particles.burstSparkles(
        targetPt,
        mode === 'tablet' ? [0x62d9cb, 0xf4eead, 0xffffff] : [0x62d9cb, 0xf4eead],
        mode === 'tablet' ? 12 : 8,
      );
      audio.world.playUiPop(1.12);
      if (mode === 'tablet') {
        host.hud.setHint(brain.isFlyingSpecies() ? '🦅 Flying right over!' : '🐾 Running right over!');
      } else {
        host.actions.updateHintForState();
      }
    }
  }

  // ---- Desktop Pointer Listeners ----

  private readonly onDesktopPointerDown = (e: PointerEvent): void => {
    const { host, raycaster, scratchCarryPos, scratchHits, scratchPetHit } = this;
    if (host.session.isMenuShowcaseActive() && !host.session.isWebXrActive()) {
      if (e.button === 0) {
        this.pointerDownX = e.clientX;
        this.pointerDownY = e.clientY;
        this.pointerIsDown = true;
      }
      return;
    }
    if (!host.session.isDesktopInteractive() || host.session.isWebXrActive()) return;
    if (e.button !== 0) return;

    host.hud.closePopovers();
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerIsDown = true;
    this.desktopBubbleDragging = false;
    this.desktopTugDragging = false;

    const brain = host.pool.brain;
    const tool = host.hud.getActiveTool();
    if (tool === 'tug_rope' && brain.isHatchedAndReady()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      this.startTugRopeDrag('desktop');
      return;
    }
    if (tool === 'bubbles' && brain.isHatchedAndReady()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      if (host.hotspots.hitsNestCushionByRay(raycaster)) {
        return;
      }
      this.desktopBubbleDragging = true;
      host.render.controls.enabled = false;
      const hitBubbleId = host.world.bubbleRenderer.raycastBubbleId(
        raycaster.ray.origin,
        raycaster.ray.direction,
        host.world.toySims.bubbles,
      );
      if (hitBubbleId !== null) {
        const popped = host.world.toySims.bubbles.popById(hitBubbleId, true, null);
        if (popped) host.actions.popBubbleWithJuice(popped, 1);
      } else {
        scratchHits.length = 0;
        raycaster.intersectObjects(host.world.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.35);
        host.actions.spawnBubbleFountain(pt.x, Math.max(host.world.nestPos.y + 0.25, pt.y + 0.22), pt.z, 5);
        this.lastDesktopBubblePaintMs = this.getNowMs();
      }
      return;
    }
    if (tool === 'hand' && brain.isHatchedAndReady()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      const hitPet = host.pool.findByPetRay(raycaster, scratchPetHit);
      if (hitPet) {
        if (hitPet.slot.speciesId !== host.pool.roster.activeSpeciesId) {
          host.pool.focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        this.desktopPetDownMs = this.getNowMs();
        this.desktopPet.active = true;
        this.desktopPet.clientX = e.clientX;
        this.desktopPet.clientY = e.clientY;
        this.desktopPet.pendingStrokePx = 0;
        this.desktopPet.lastSlot = hitPet.slot;
        this.desktopPet.lastZone = hitPet.zone;
        this.desktopPet.lastHitMs = this.desktopPetDownMs;
        host.render.controls.enabled = false;
        hitPet.slot.brain.applyPetting(hitPet.zone, 0.05);
      }
    }
  };

  private readonly onDesktopPointerMove = (e: PointerEvent): void => {
    const { host, raycaster, scratchPos, scratchCarryPos, scratchHits } = this;
    if (!host.session.isDesktopInteractive() || host.session.isWebXrActive()) return;
    const tool = host.hud.getActiveTool();
    const brain = host.pool.brain;

    if (this.pointerIsDown && this.desktopTugDragging && tool === 'tug_rope' && brain.isHatchedAndReady()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      this.computeTugAnchorFromRay(raycaster, host.world.nestPos.y, scratchPos);
      host.world.toySims.tugRope.setPlayerAnchor(scratchPos, host.world.nestPos.y);
      return;
    }

    if (this.pointerIsDown && this.desktopBubbleDragging && tool === 'bubbles' && brain.isHatchedAndReady()) {
      const nowMs = this.getNowMs();
      if (nowMs - this.lastDesktopBubblePaintMs >= 145) {
        this.lastDesktopBubblePaintMs = nowMs;
        this.setRayFromDesktopPointer(e.clientX, e.clientY);
        scratchHits.length = 0;
        raycaster.intersectObjects(host.world.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.35);
        host.actions.spawnBubbleFountain(
          pt.x,
          Math.max(host.world.nestPos.y + 0.25, pt.y + 0.24),
          pt.z,
          2,
          0,
          0.16,
          0,
          false,
        );
        if (nowMs - this.lastBubbleWandAudioMs >= 220) {
          this.lastBubbleWandAudioMs = nowMs;
          host.world.audio.toys.playBubbleWandShimmer();
        }
      }
      return;
    }

    if (tool === 'firefly' && host.world.toySims.aerial.isFireflyActive()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      scratchHits.length = 0;
      raycaster.intersectObjects(host.world.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      if (scratchHits.length > 0) {
        const pt = scratchHits[0].point;
        host.world.toySims.aerial.setFireflyTarget(
          Math.max(-1.85, Math.min(1.85, pt.x)),
          pt.y + 0.14,
          Math.max(-1.95, Math.min(1.85, pt.z)),
        );
      }
      return;
    }

    if (this.pointerIsDown && this.desktopPet.active && tool === 'hand' && brain.isHatchedAndReady()) {
      this.desktopPet.pendingStrokePx += Math.hypot(
        e.clientX - this.desktopPet.clientX,
        e.clientY - this.desktopPet.clientY,
      );
      this.desktopPet.clientX = e.clientX;
      this.desktopPet.clientY = e.clientY;
      return;
    }

    if (tool === 'hand' && !this.pointerIsDown && brain.isHatchedAndReady()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      const ro = raycaster.ray.origin;
      const rd = raycaster.ray.direction;
      host.world.toys.setBallHighlight(
        host.world.toySims.fetchBall.hitTestRay(ro.x, ro.y, ro.z, rd.x, rd.y, rd.z, 0.14),
      );
      host.world.toys.setFloorTugRopeHighlighted(
        host.world.toySims.tugRope.hitTestFloorRay(ro.x, ro.y, ro.z, rd.x, rd.y, rd.z, 0.2),
      );
    }
  };

  private readonly onDesktopPointerUp = (e: PointerEvent): void => {
    const { host, raycaster, scratchHits } = this;
    if (host.session.isMenuShowcaseActive() && !host.session.isWebXrActive()) {
      if (this.pointerIsDown) {
        this.pointerIsDown = false;
        const dragDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
        if (dragDist <= 8) {
          this.setRayFromDesktopPointer(e.clientX, e.clientY);
          const dinoActor = host.pool.actor;
          scratchHits.length = 0;
          raycaster.intersectObject(dinoActor.hitTarget, false, scratchHits);
          const hitDino = scratchHits.length > 0 || dinoActor.raycastPetZone(raycaster.ray) !== null;
          if (hitDino) {
            host.session.triggerMenuShowcaseGreet(true);
          }
        }
      }
      return;
    }
    if (!host.session.isDesktopInteractive() || host.session.isWebXrActive()) return;

    const wasPetting = this.desktopPet.active;
    const wasBubbleDrag = this.desktopBubbleDragging;
    const wasTugDrag = this.desktopTugDragging;
    const petHoldMs = wasPetting ? this.getNowMs() - this.desktopPetDownMs : 0;
    this.pointerIsDown = false;
    this.desktopPet.active = false;
    this.desktopPet.pendingStrokePx = 0;
    this.desktopPet.lastSlot = null;
    this.desktopBubbleDragging = false;
    this.desktopTugDragging = false;
    host.render.controls.enabled = !host.session.isDesktopPhotoBackdropActive();

    if (wasTugDrag) {
      this.handleTugPlayerRelease();
      return;
    }
    if (wasBubbleDrag) return;
    const dragDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
    if (dragDist > 8) return;
    if (wasPetting && (dragDist > 4 || petHoldMs >= 320)) return;

    this.setRayFromDesktopPointer(e.clientX, e.clientY);

    const brain = host.pool.brain;
    if (brain.state === 'EGG_IDLE') {
      scratchHits.length = 0;
      raycaster.intersectObject(host.world.eggNest.eggTapTarget, false, scratchHits);
      if (scratchHits.length > 0) {
        brain.tapEgg();
        host.pool.persistActiveRoster();
        host.actions.updateHintForState();
      }
      return;
    }
    if (!brain.isHatchedAndReady()) return;

    this.handleToolOrHandTap('desktop', host.hud.getActiveTool());
  };

  private readonly clearDesktopPointerState = (): void => {
    if (
      !this.pointerIsDown &&
      !this.desktopPet.active &&
      !this.desktopBubbleDragging &&
      !this.desktopTugDragging
    ) {
      return;
    }
    const wasTug = this.desktopTugDragging;
    this.pointerIsDown = false;
    this.desktopPet.active = false;
    this.desktopPet.pendingStrokePx = 0;
    this.desktopPet.lastSlot = null;
    this.desktopBubbleDragging = false;
    this.desktopTugDragging = false;
    this.host.render.controls.enabled = !this.host.session.isDesktopPhotoBackdropActive();
    if (wasTug) this.handleTugPlayerRelease();
  };

  private readonly onWindowBlur = (): void => {
    this.clearDesktopPointerState();
    const wasTabletTug = this.tabletTugDragging;
    this.tabletTouches.clear();
    this.tabletPet.active = false;
    this.tabletPet.pendingStrokePx = 0;
    this.tabletPet.lastSlot = null;
    this.tabletTouchOrbiting = false;
    this.tabletTugDragging = false;
    this.lastPinchDist = 0;
    if (wasTabletTug) this.handleTugPlayerRelease();
  };

  private resetAllPointerAndTouchState(): void {
    this.pointerIsDown = false;
    this.desktopPet.active = false;
    this.desktopPet.pendingStrokePx = 0;
    this.desktopPet.lastSlot = null;
    this.desktopBubbleDragging = false;
    this.desktopTugDragging = false;
    this.tabletTouches.clear();
    this.tabletPet.active = false;
    this.tabletPet.pendingStrokePx = 0;
    this.tabletPet.lastSlot = null;
    this.tabletTouchOrbiting = false;
    this.tabletTugDragging = false;
    this.lastPinchDist = 0;
  }

  // ---- Handheld Tablet / iOS / Photo Playroom Touch Listeners ----

  private readonly onTabletPointerDown = (e: PointerEvent): void => {
    const { host, raycaster, scratchCarryPos, scratchHits, scratchPetHit } = this;
    if (!host.session.isHandheldOverlayActive()) return;
    host.hud.setDrawerOpen(false);

    this.tabletTouches.set(e.pointerId, {
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      startTime: this.getNowMs(),
    });
    if (this.tabletTouches.size === 1) {
      this.twoFingerThermalFired = false;
      this.tabletTouchOrbiting = false;
      this.lastPinchDist = 0;
    } else if (this.tabletTouches.size === 2) {
      const pair = this.getFirstTwoTouches();
      if (pair) {
        this.lastPinchDist = Math.hypot(pair[1].lastX - pair[0].lastX, pair[1].lastY - pair[0].lastY);
        this.lastPinchMidX = (pair[0].lastX + pair[1].lastX) * 0.5;
        this.lastPinchMidY = (pair[0].lastY + pair[1].lastY) * 0.5;
      }
      this.tabletPet.active = false;
    }

    const brain = host.pool.brain;
    if (
      host.session.isTabletScanningRoom() ||
      host.session.isTabletPlacingNest() ||
      !brain.isHatchedAndReady()
    )
      return;

    const tool = host.hud.getActiveTool();
    if (tool === 'tug_rope' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      this.startTugRopeDrag('tablet');
      return;
    }
    if (tool === 'bubbles' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      if (host.hotspots.hitsNestCushionByRay(raycaster)) {
        return;
      }
      const hitBubbleId = host.world.bubbleRenderer.raycastBubbleId(
        raycaster.ray.origin,
        raycaster.ray.direction,
        host.world.toySims.bubbles,
        0.06,
      );
      if (hitBubbleId !== null) {
        const popped = host.world.toySims.bubbles.popById(hitBubbleId, true, null);
        if (popped) host.actions.popBubbleWithJuice(popped, 1);
      } else {
        scratchHits.length = 0;
        raycaster.intersectObjects(host.world.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.25);
        host.actions.spawnBubbleFountain(pt.x, Math.max(host.world.nestPos.y + 0.28, pt.y + 0.22), pt.z, 5);
        this.lastTabletBubblePaintMs = this.getNowMs();
      }
      return;
    }
    if (tool === 'hand' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      const hitPet = host.pool.findByPetRay(raycaster, scratchPetHit);
      if (hitPet) {
        if (hitPet.slot.speciesId !== host.pool.roster.activeSpeciesId) {
          host.pool.focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        this.tabletPet.active = true;
        this.tabletPet.clientX = e.clientX;
        this.tabletPet.clientY = e.clientY;
        this.tabletPet.pendingStrokePx = 0;
        this.tabletPet.lastSlot = hitPet.slot;
        this.tabletPet.lastZone = hitPet.zone;
        this.tabletPet.lastHitMs = this.getNowMs();
        hitPet.slot.brain.applyPetting(hitPet.zone, 0.05);
        host.actions.updateTabletHint();
      }
    } else if (tool === 'firefly' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      if (host.hotspots.hitsNestCushionByRay(raycaster)) {
        return;
      }
      if (!host.world.toySims.aerial.isFireflyActive()) {
        host.gimmicks.activate('firefly', host.pool.getGimmickCtx());
        host.world.toySims.aerial.setFireflyActive(
          true,
          brain.x + 0.3,
          host.world.nestPos.y + 0.18,
          brain.z + 0.3,
        );
        host.world.audio.toys.playFireflyChime();
      }
      scratchHits.length = 0;
      raycaster.intersectObjects(host.world.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      const pt = this.resolveTabletFloorPoint(scratchHits, scratchCarryPos, 4.2);
      host.world.roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      host.world.toySims.aerial.setFireflyTarget(pt.x, pt.y + 0.16, pt.z);
    }
  };

  private readonly onTabletPointerMove = (e: PointerEvent): void => {
    const { host, raycaster, scratchPos, scratchCarryPos, scratchHits } = this;
    if (!host.session.isHandheldOverlayActive()) return;
    const rec = this.tabletTouches.get(e.pointerId);
    if (!rec) return;
    const prevX = rec.lastX;
    const prevY = rec.lastY;
    rec.lastX = e.clientX;
    rec.lastY = e.clientY;

    // Bonus 2-finger upward swipe conjures a Pterodactyl Thermal Updraft!
    if (
      this.tabletTouches.size >= 2 &&
      !this.twoFingerThermalFired &&
      !host.session.isTabletScanningRoom() &&
      !host.session.isTabletPlacingNest() &&
      Boolean(host.pool.getActiveSlotBySpecies('ptero_mini')?.brain.isHatchedAndReady())
    ) {
      let allUp = true;
      for (const t of this.tabletTouches.values()) {
        if (t.lastY - t.startY > -55 || Math.abs(t.lastX - t.startX) > 48) {
          allUp = false;
          break;
        }
      }
      if (allUp) {
        this.twoFingerThermalFired = true;
        host.actions.spawnTabletThermal();
        return;
      }
    }

    // 2-finger pinch-zoom + orbit in Touch 3D Living Room (iPhone/iPad)
    if (this.tabletTouches.size === 2 && host.session.isTouchLivingRoom()) {
      const pair = this.getFirstTwoTouches();
      if (pair) {
        const curDist = Math.hypot(pair[1].lastX - pair[0].lastX, pair[1].lastY - pair[0].lastY);
        const midX = (pair[0].lastX + pair[1].lastX) * 0.5;
        const midY = (pair[0].lastY + pair[1].lastY) * 0.5;
        const pinchScale = this.lastPinchDist > 12 ? curDist / this.lastPinchDist : 1.0;
        const midDx = midX - this.lastPinchMidX;
        const midDy = midY - this.lastPinchMidY;
        if (Math.abs(curDist - this.lastPinchDist) > 1.5 || Math.hypot(midDx, midDy) > 1.5) {
          this.tabletTouchOrbiting = true;
          this.orbitTouchLivingRoomCamera(midDx * 0.75, midDy * 0.75, pinchScale);
        }
        this.lastPinchDist = curDist;
        this.lastPinchMidX = midX;
        this.lastPinchMidY = midY;
      }
      return;
    }

    const tool = host.hud.getActiveTool();

    // 1-finger background drag orbits the 3D Living Room (or pans fallback Camera AR when gyro is unavailable)
    if (
      this.tabletTouches.size === 1 &&
      !this.tabletPet.active &&
      !host.session.isTabletPlacingNest() &&
      tool === 'hand'
    ) {
      const totalDrag = Math.hypot(rec.lastX - rec.startX, rec.lastY - rec.startY);
      if (host.session.isTouchLivingRoom() && (this.tabletTouchOrbiting || totalDrag > 10)) {
        this.tabletTouchOrbiting = true;
        this.orbitTouchLivingRoomCamera(rec.lastX - prevX, rec.lastY - prevY, 1.0);
        return;
      }
      if (
        host.session.isCameraArActive() &&
        !host.ar.cameraAr.isGyroActive() &&
        (this.tabletTouchOrbiting || totalDrag > 10)
      ) {
        this.tabletTouchOrbiting = true;
        const minDim = Math.min(window.innerWidth || 400, window.innerHeight || 400);
        host.ar.cameraAr.applyTouchLook(rec.lastX - prevX, rec.lastY - prevY, minDim);
        return;
      }
    }

    const brain = host.pool.brain;
    if (
      host.session.isTabletScanningRoom() ||
      host.session.isTabletPlacingNest() ||
      !brain.isHatchedAndReady()
    )
      return;

    if (tool === 'tug_rope' && this.tabletTugDragging && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      this.computeTugAnchorFromRay(raycaster, host.world.nestPos.y, scratchPos);
      host.world.toySims.tugRope.setPlayerAnchor(scratchPos, host.world.nestPos.y);
      return;
    }

    if (tool === 'bubbles' && this.tabletTouches.size === 1) {
      const nowMs = this.getNowMs();
      if (nowMs - this.lastTabletBubblePaintMs >= 150) {
        this.lastTabletBubblePaintMs = nowMs;
        this.setRayFromTabletScreen(e.clientX, e.clientY);
        scratchHits.length = 0;
        raycaster.intersectObjects(host.world.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.25);
        host.actions.spawnBubbleFountain(
          pt.x,
          Math.max(host.world.nestPos.y + 0.28, pt.y + 0.24),
          pt.z,
          2,
          0,
          0.16,
          0,
          false,
        );
        if (nowMs - this.lastBubbleWandAudioMs >= 220) {
          this.lastBubbleWandAudioMs = nowMs;
          host.world.audio.toys.playBubbleWandShimmer();
        }
      }
      return;
    }

    if (tool === 'firefly' && host.world.toySims.aerial.isFireflyActive()) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      scratchHits.length = 0;
      raycaster.intersectObjects(host.world.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      const pt = this.resolveTabletFloorPoint(scratchHits, scratchCarryPos, 4.2);
      host.world.roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      host.world.toySims.aerial.setFireflyTarget(pt.x, pt.y + 0.16, pt.z);
      return;
    }

    if (this.tabletPet.active && tool === 'hand') {
      this.tabletPet.pendingStrokePx += Math.hypot(
        e.clientX - this.tabletPet.clientX,
        e.clientY - this.tabletPet.clientY,
      );
      this.tabletPet.clientX = e.clientX;
      this.tabletPet.clientY = e.clientY;
    }
  };

  private readonly onTabletPointerUp = (e: PointerEvent): void => {
    this.handleTabletPointerEnd(e, false);
  };

  private readonly onTabletPointerCancel = (e: PointerEvent): void => {
    this.handleTabletPointerEnd(e, true);
  };

  private handleTabletPointerEnd(e: PointerEvent, cancelled: boolean): void {
    const {
      host,
      raycaster,
      scratchPos,
      scratchVel,
      scratchCamPos,
      scratchCamFwd,
      scratchCamRight,
      scratchCamUp,
      scratchEggCenter,
      scratchEggSphere,
      scratchHits,
    } = this;
    const rec = this.tabletTouches.get(e.pointerId);
    this.tabletTouches.delete(e.pointerId);
    const wasPetting = this.tabletPet.active;
    const wasOrbiting = this.tabletTouchOrbiting;
    const wasTugDragging = this.tabletTugDragging;
    if (this.tabletTouches.size === 0) {
      this.tabletPet.active = false;
      this.tabletPet.pendingStrokePx = 0;
      this.tabletPet.lastSlot = null;
      this.tabletTouchOrbiting = false;
      this.tabletTugDragging = false;
      this.lastPinchDist = 0;
    }
    if (wasTugDragging && this.tabletTouches.size === 0) {
      this.handleTugPlayerRelease();
      return;
    }
    if (!host.session.isHandheldOverlayActive() || cancelled || !rec || wasOrbiting) return;

    const dx = e.clientX - rec.startX;
    const dy = e.clientY - rec.startY;
    const dist = Math.hypot(dx, dy);
    const durationMs = Math.max(16, this.getNowMs() - rec.startTime);
    const viewportHeight = host.hud.getHandheldOverlayRoot().clientHeight || window.innerHeight;
    const flickInput = { dxPx: dx, dyPx: dy, durationMs, viewportHeight };

    if (host.session.isTabletScanningRoom()) return;

    // 0b. Nest Placement Mode
    if (host.session.isTabletPlacingNest()) {
      if (dist <= 28) {
        if (host.session.isPhotoPlayroomActive()) {
          this.setRayFromTabletScreen(e.clientX, e.clientY);
          scratchHits.length = 0;
          raycaster.intersectObject(host.world.roomWorld.floorHitPlane, false, scratchHits);
          if (scratchHits.length > 0) {
            const pt = scratchHits[0].point;
            const a = host.world.roomWorld.playArea;
            const nx = Math.max(
              a.centerX - a.halfWidth + a.margin,
              Math.min(a.centerX + a.halfWidth - a.margin, pt.x),
            );
            const nz = Math.max(
              a.centerZ - a.halfDepth + a.margin,
              Math.min(a.centerZ + a.halfDepth - a.margin, pt.z),
            );
            host.world.nestPos.x = nx;
            host.world.nestPos.y = a.floorY;
            host.world.nestPos.z = nz;
            host.world.roomWorld.setNestAnchorXZ(nx, nz);
            host.world.eggNest.setPosition(nx, a.floorY, nz);
            const activeSlots = host.pool.activeSlots;
            for (let i = 0; i < activeSlots.length; i++) {
              activeSlots[i].brain.setNestPosition(nx, a.floorY, nz);
            }
            const curCal = host.ar.photoPlayroom.getCalibration();
            const curImg = host.ar.photoPlayroom.getImageDataUrl();
            if (curCal && curImg) {
              const uv = worldToPhotoUv(curCal, nx, a.floorY, nz);
              if (uv.inFront) {
                const updatedCal: PhotoRoomCalibration = { ...curCal, nestU: uv.u, nestV: uv.v };
                host.ar.photoPlayroom.updateCalibration(updatedCal);
                const savedPhotoRoom = host.session.getSavedPhotoRoom();
                const persisted = upsertPhotoRoom(host.render.storage, curImg, updatedCal, {
                  roomId: savedPhotoRoom?.id ?? null,
                  name: savedPhotoRoom?.name,
                });
                if (persisted) {
                  host.session.syncPhotoRoomLibraryState(persisted.library);
                }
              }
            }
            host.world.particles.burstSparkles(
              scratchPos.set(nx, a.floorY + 0.1, nz),
              [0x62d9cb, 0xffe37d, 0xffffff],
              14,
            );
            host.world.audio.vocals.playChirp(0.9);
          }
          host.session.setTabletPlacingNest(false);
          host.hud.setPlacementMode(false, false, 'place');
          host.actions.updateTabletHint();
        } else {
          host.session.confirmTabletNestPlacement();
        }
      }
      return;
    }

    const brain = host.pool.brain;
    if (brain.state === 'EGG_IDLE') {
      if (dist <= 32) {
        this.setRayFromTabletScreen(e.clientX, e.clientY);
        scratchHits.length = 0;
        raycaster.intersectObject(host.world.eggNest.eggTapTarget, false, scratchHits);
        scratchEggCenter.set(host.world.nestPos.x, host.world.nestPos.y + 0.15, host.world.nestPos.z);
        scratchEggSphere.set(scratchEggCenter, 0.24);
        if (scratchHits.length > 0 || raycaster.ray.intersectsSphere(scratchEggSphere)) {
          brain.tapEgg();
          host.pool.persistActiveRoster();
          host.actions.updateTabletHint();
        }
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    if (brain.perchedOnHand && isUpwardFlick(flickInput)) {
      host.session.syncScreenPerchOffer(false);
      brain.commandTakeoff(host.world.roomWorld.playArea);
      host.actions.updateTabletHint();
      return;
    }

    const tool = host.hud.getActiveTool();

    if (isFlickThrowableTool(tool) && isUpwardFlick(flickInput)) {
      if (tool === 'snowball' && !host.world.isWinterSeasonActive()) return;
      host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const landingApprox = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.world.nestPos.y, 2.6);
      host.world.roomWorld.ensureArPlaypenIncludes(landingApprox.x, landingApprox.z, brain.x, brain.z);
      scratchPos
        .copy(scratchCamPos)
        .addScaledVector(scratchCamFwd, 0.28)
        .addScaledVector(scratchCamUp, -0.12);
      const launch = computeFlickLaunchVelocity(tool, scratchCamFwd, scratchCamRight, flickInput);
      scratchVel.set(launch.x, launch.y, launch.z);

      const { x: px, y: py, z: pz } = scratchPos;
      const { x: vx, y: vy, z: vz } = scratchVel;
      switch (tool) {
        case 'ball':
          host.gimmicks.activate('fetch_ball', host.pool.getGimmickCtx(), { phase: 'active' });
          host.world.toySims.fetchBall.throwBall(px, py, pz, vx, vy, vz);
          host.world.audio.toys.playThrowWhoosh();
          break;
        case 'snowball':
          host.gimmicks.activate('snowball', host.pool.getGimmickCtx(), { phase: 'active', uses: 4 });
          host.world.toySims.snowball.throwSnowball(px, py, pz, vx, vy, vz);
          host.world.particles.burstSnowFlurry(scratchPos, 8, false);
          host.world.audio.toys.playSnowFling();
          break;
        case 'amber':
          host.gimmicks.activate('amber_treasure', host.pool.getGimmickCtx(), { phase: 'active' });
          host.world.toySims.aerial.throwTreasure(px, py, pz, vx, vy, vz);
          host.world.particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 12);
          host.world.audio.gimmicks.playTreasureGlint();
          break;
        case 'melon':
          host.gimmicks.activate('melon_bowling', host.pool.getGimmickCtx(), { phase: 'active' });
          host.world.toySims.bowling.throwMelon(px, py, pz, vx, vy, vz, host.world.roomWorld.playArea);
          host.world.particles.burstSparkles(scratchPos, [0x8ce076, 0xf0c975, 0xffffff], 12);
          host.world.audio.gimmicks.playMelonRollNudge();
          break;
        case 'flower_ring':
          host.gimmicks.activate('flower_ring', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
          host.world.toySims.flowerRing.release(px, py, pz, vx, vy, vz);
          host.world.particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 12);
          host.world.audio.toys.playThrowWhoosh();
          break;
        case 'fish':
          this.launchFramedFish('tablet', null, launch, 10);
          break;
        case 'berry':
        case 'biscuit':
        case 'pepper':
        case 'fern':
        case 'leaf_branch':
          host.gimmicks.activate('treat', host.pool.getGimmickCtx(), { phase: 'active', uses: 1 });
          host.world.toySims.treats.tossTreat(tool, px, py, pz, vx, vy, vz);
          host.world.particles.burstSparkles(
            scratchPos,
            tool === 'pepper'
              ? [0xff5722, 0xffd166]
              : tool === 'fern' || tool === 'leaf_branch'
                ? [0x45b85a, 0x8ce06c, 0xffe37d]
                : [0xffe37d, 0x62d9cb],
            10,
          );
          host.world.audio.toys.playThrowWhoosh();
          break;
      }
      host.actions.updateTabletHint();
      return;
    }

    if (dist > 26 || (wasPetting && (dist > 12 || durationMs >= 320))) return;

    this.setRayFromTabletScreen(e.clientX, e.clientY);
    this.handleToolOrHandTap('tablet', tool);
  }
}
