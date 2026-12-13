/**
 * Unified Desktop & Handheld Touch Input Director (`src/app/inputDirector.ts`).
 *
 * Deep module owning:
 *  - Desktop keyboard shortcuts (`src/core/input/desktopShortcuts.ts`)
 *  - Desktop pointer drag/pet/bubble/tug/tap handling
 *  - Handheld Tablet AR / iOS Camera AR / Photo Playroom / Touch 3D Living Room touch gestures
 *    (rub-to-pet, upward-flick throws, 2-finger thermal swipe, 1/2-finger orbit & pinch-zoom,
 *     Photo Playroom tap-to-place nest, and tap actions)
 *  - Shared Desktop + Handheld tap resolution (`src/core/input/tapPriority.ts`) — single source of truth
 *  - Continuous zero-GC per-frame petting stroke flush (`stepPettingStrokes`)
 *  - Idempotent `attach()` / `dispose()` lifecycle with full listener & `window.blur` cleanup.
 */

import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BubblePopEvent, BubbleSim } from '../core/sims/bubbleSim.ts';
import { applyTouchOrbitDelta } from '../core/platform/cameraArMath.ts';
import { resolveDesktopShortcut } from '../core/input/desktopShortcuts.ts';
import type { GimmickCoordinator, GimmickTransitionContext } from '../core/gameplay/gimmickCoordinator.ts';
import type { CelebrationToastOptions, DesktopTool } from '../core/hud/kidMenu.ts';
import type { HandPerchSide, PetBrain, PetZone } from '../core/brain/petBrain.ts';
import { getPetDisplayName } from '../core/domain/petState.ts';
import { worldToPhotoUv, type PhotoRoomCalibration } from '../core/spatial/photoRoomScanner.ts';
import {
  upsertPhotoRoom,
  type SavedPhotoRoom,
  type SavedPhotoRoomLibrary,
} from '../core/persistence/photoRoomStore.ts';
import type { PlaydateDirector, PlaydateMember } from '../core/gameplay/playdateDirector.ts';
import type { PetRosterSave, StorageLike } from '../core/persistence/saveStore.ts';
import type { SnowballSim } from '../core/sims/snowballSim.ts';
import { getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import {
  computeFlickLaunchVelocity,
  computeForwardFloorSpot,
  isUpwardFlick,
} from '../core/input/tabletGestures.ts';
import {
  isFlickThrowableTool,
  resolveDinoTapBehavior,
  resolveHandTapAction,
  shouldHonorNestCushionOverTool,
} from '../core/input/tapPriority.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { BubbleRenderer } from '../render/toys/bubbleRenderer.ts';
import type { DinoActor } from '../render/dino/dinoActor.ts';
import type { EggNestActor } from '../render/scene/eggNestActor.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type { ToyManager } from '../render/toys/toyManager.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import type { CameraArSession } from '../xr/sessions/cameraArSession.ts';
import type { PhotoPlayroomSession } from '../xr/sessions/photoPlayroomSession.ts';
import type { RoomWorld } from '../xr/spatial/roomWorld.ts';
import type { WorldHotspotController } from './worldHotspots.ts';
import type { CompanionSlotView, CompanionZoneHit } from './xrInteractionController.ts';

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
  lastSlot: CompanionSlotView | null;
  lastZone: PetZone;
  lastHitMs: number;
}

export type TapSurfaceMode = 'desktop' | 'tablet';

export interface InputDirectorHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly desktopHud: PlayroomHud;
  readonly handheldHud: PlayroomHud;
  readonly roomWorld: RoomWorld;
  readonly eggNest: EggNestActor;
  readonly worldHotspots: WorldHotspotController;
  readonly toys: ToyManager;
  readonly bubbleSim: BubbleSim;
  readonly bubbleRenderer: BubbleRenderer;
  readonly snowballSim: SnowballSim;
  readonly particles: ParticlePool;
  readonly audio: AudioEngine;
  readonly gimmicks: GimmickCoordinator;
  readonly playdateDirector: PlaydateDirector;
  readonly cameraAr: CameraArSession;
  readonly photoPlayroom: PhotoPlayroomSession;
  readonly storage: StorageLike | null;
  readonly playerHeadWorld: THREE.Vector3;
  readonly nestPos: { x: number; y: number; z: number };

  readonly getRoster: () => PetRosterSave;
  readonly getLeadBrain: () => PetBrain;
  readonly getLeadActor: () => DinoActor;
  readonly getActiveSlots: () => readonly CompanionSlotView[];
  readonly getActiveMembers: () => readonly PlaydateMember[];
  readonly getActiveSlotBySpecies: (sid: SpeciesId) => CompanionSlotView | null;
  readonly findActiveCompanionByPetRay: (
    rc: THREE.Raycaster,
    out?: CompanionZoneHit,
  ) => CompanionZoneHit | null;
  readonly findActiveCompanionByHitRay: (rc: THREE.Raycaster) => CompanionSlotView | null;

  readonly isDesktopInteractive: () => boolean;
  readonly isMenuShowcaseActive: () => boolean;
  readonly isArActive: () => boolean;
  readonly isTabletOverlayActive: () => boolean;
  readonly isTouchLivingRoom: () => boolean;
  readonly isCameraArActive: () => boolean;
  readonly isPhotoPlayroomActive: () => boolean;
  readonly isDesktopPhotoBackdropActive: () => boolean;
  readonly isTabletScanningRoom: () => boolean;
  readonly isTabletPlacingNest: () => boolean;
  readonly setTabletPlacingNest: (placing: boolean) => void;
  readonly isPlaydateActive: () => boolean;
  readonly isWinterSeasonActive: () => boolean;
  readonly getSavedPhotoRoom: () => SavedPhotoRoom | null;
  readonly syncPhotoRoomLibraryState: (nextLib: SavedPhotoRoomLibrary) => void;
  readonly getActiveTabletCamera: () => THREE.PerspectiveCamera;
  readonly getActiveCameraBasis: (
    outPos: THREE.Vector3,
    outFwd: THREE.Vector3,
    outRight: THREE.Vector3,
    outUp: THREE.Vector3,
  ) => void;
  readonly getGimmickCtx: () => GimmickTransitionContext;

  readonly clearDesktopHandPerchOffers: () => void;
  readonly clearTabletScreenPerchOffer: () => void;
  readonly toggleDesktopHandPerch: (side: HandPerchSide) => boolean;
  readonly triggerDesktopClapRecall: () => void;
  readonly spawnDesktopThermal: () => void;
  readonly spawnDesktopHoops: () => void;
  readonly triggerDesktopGroom: () => void;
  readonly triggerDesktopHighRoost: () => void;
  readonly triggerDesktopWallCling: () => void;
  readonly triggerPlaySparAction: () => void;
  readonly spawnMelonBowlingAction: () => void;
  readonly triggerBrachioTablePeekAction: () => void;
  readonly triggerBrachioNeckHugAction: () => void;
  readonly triggerBrachioStompDanceAction: () => void;
  readonly togglePlaydateMode: () => Promise<boolean>;
  readonly triggerBandJam: (holdPositionOverride?: THREE.Vector3) => void;
  readonly hitBandJamBeat: (soloSpeciesId?: SpeciesId | null) => void;
  readonly triggerPicnicScatter: (originOverride?: THREE.Vector3) => void;
  readonly triggerGatherPose: () => void;
  readonly toggleXylophoneAction: (customPos?: THREE.Vector3) => void;
  readonly cycleRoomTimeOfDay: () => void;
  readonly selectDesktopTool: (tool: DesktopTool) => void;
  readonly applySelectedTool: (tool: DesktopTool) => void;
  readonly triggerMenuShowcaseGreet: (withSound: boolean) => void;
  readonly spawnTabletThermal: () => void;
  readonly confirmTabletNestPlacement: () => void;
  readonly focusLeadSpecies: (sid: SpeciesId, pulseHalo?: boolean) => void;
  readonly popBubbleWithJuice: (ev: BubblePopEvent, streak?: number) => void;
  readonly spawnBubbleFountain: (
    x: number,
    y: number,
    z: number,
    count?: number,
    dirX?: number,
    dirY?: number,
    dirZ?: number,
    playSound?: boolean,
  ) => void;
  readonly showBondToast: (msg: string, durationMs?: number, opts?: CelebrationToastOptions) => void;
  readonly persistActiveRoster: () => void;
  readonly updateHintForState: () => void;
  readonly updateTabletHint: () => void;
  readonly nowMs?: () => number;
}

export class InputDirector {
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
    slot: null as unknown as CompanionSlotView,
    zone: 'head',
  };
  private readonly dinoHitTargetsBuf: THREE.Object3D[] = [];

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
    const rexSlot = host.getActiveSlotBySpecies('rex_baby');
    const result = host.toys.releaseTugPlayer(host.nestPos.y, rexSlot?.brain.yaw ?? host.getLeadBrain().yaw);
    if (result === 'rex_tumble_win' && rexSlot) {
      rexSlot.brain.notifyTugRexTumbleWin();
      host.persistActiveRoster();
      host.showBondToast('🪢 Baby T-Rex won the Tug-of-War!', 2400, {
        tone: 'celebration',
        iconText: '🪢 🦖 💨',
      });
    } else if (result === 'dropped') {
      host.gimmicks.enterRest('tug_rope', { allowAutonomousTrigger: true });
    }
    host.updateHintForState();
    host.updateTabletHint();
  }

  /**
   * Flushes continuous Desktop mouse & Handheld touch petting strokes once per frame
   * (smooth hold + stroke travel + 380 ms rub-turnaround grace). Zero allocations.
   */
  public stepPettingStrokes(dt: number, nowMs: number): void {
    const { host } = this;
    const brain = host.getLeadBrain();
    if (!brain.isHatchedAndReady()) return;

    if (
      host.isDesktopInteractive() &&
      !host.isArActive() &&
      !host.isMenuShowcaseActive() &&
      this.pointerIsDown &&
      this.desktopPet.active &&
      host.desktopHud.getActiveTool() === 'hand'
    ) {
      this.setRayFromDesktopPointer(this.desktopPet.clientX, this.desktopPet.clientY);
      this.flushPettingStroke(this.desktopPet, dt, nowMs);
      return;
    }

    if (
      host.isTabletOverlayActive() &&
      !host.isTabletScanningRoom() &&
      !host.isTabletPlacingNest() &&
      this.tabletPet.active &&
      host.handheldHud.getActiveTool() === 'hand'
    ) {
      this.setRayFromTabletScreen(this.tabletPet.clientX, this.tabletPet.clientY);
      this.flushPettingStroke(this.tabletPet, dt, nowMs);
    }
  }

  private flushPettingStroke(track: PettingTrackState, dt: number, nowMs: number): void {
    const { host, raycaster, scratchPetHit } = this;
    const hitPet = host.findActiveCompanionByPetRay(raycaster, scratchPetHit);
    const strokeTravelM = Math.min(0.08, track.pendingStrokePx * 0.0024);
    track.pendingStrokePx = 0;
    if (hitPet) {
      track.lastSlot = hitPet.slot;
      track.lastZone = hitPet.zone;
      track.lastHitMs = nowMs;
      hitPet.slot.brain.applyPetting(hitPet.zone, dt, strokeTravelM);
      if (host.isPlaydateActive()) {
        host.playdateDirector.notifyBuddyPetting(
          host.getActiveMembers(),
          hitPet.slot.speciesId,
          host.playerHeadWorld.x,
          host.playerHeadWorld.z,
          host.roomWorld.playArea,
        );
      }
    } else if (
      track.lastSlot &&
      host.getActiveSlots().includes(track.lastSlot) &&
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
    const dom = this.host.renderer.domElement;
    const touchStage = this.host.handheldHud.touchStage;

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
    const dom = this.host.renderer.domElement;
    const touchStage = this.host.handheldHud.touchStage;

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
    if (!host.isDesktopInteractive() || host.isArActive()) return false;
    const shortcut = resolveDesktopShortcut(key);
    if (!shortcut) return false;

    const brain = host.getLeadBrain();
    switch (shortcut.kind) {
      case 'toggle_hand_perch': {
        const offered = host.toggleDesktopHandPerch(shortcut.side);
        host.desktopHud.setHandPerchOffered(shortcut.side, offered);
        return true;
      }
      case 'clap_recall':
        host.triggerDesktopClapRecall();
        return true;
      case 'spawn_thermal':
        host.spawnDesktopThermal();
        return true;
      case 'spawn_hoops':
        host.spawnDesktopHoops();
        return true;
      case 'groom':
        host.triggerDesktopGroom();
        return true;
      case 'tug_or_high_roost':
        if (brain.isRex()) {
          host.desktopHud.setActiveTool('tug_rope');
          host.selectDesktopTool('tug_rope');
        } else {
          host.triggerDesktopHighRoost();
        }
        return true;
      case 'wall_cling':
        host.triggerDesktopWallCling();
        return true;
      case 'takeoff':
        host.audio.unlock();
        host.clearDesktopHandPerchOffers();
        brain.commandTakeoff(host.roomWorld.playArea);
        host.updateHintForState();
        return true;
      case 'play_spar':
        host.triggerPlaySparAction();
        return true;
      case 'melon_bowling':
        host.spawnMelonBowlingAction();
        return true;
      case 'select_species_tool':
        if (shortcut.requires === 'brachio' && !brain.isBrachiosaurus()) return false;
        if (shortcut.requires === 'flyer' && !brain.isFlyingSpecies()) return false;
        if (shortcut.requires === 'trike' && !brain.isTriceratops()) return false;
        if (shortcut.requires === 'winter' && !host.isWinterSeasonActive()) return false;
        host.desktopHud.setActiveTool(shortcut.tool);
        host.selectDesktopTool(shortcut.tool);
        return true;
      case 'brachio_table_peek':
        host.triggerBrachioTablePeekAction();
        return true;
      case 'brachio_neck_hug':
        host.triggerBrachioNeckHugAction();
        return true;
      case 'brachio_stomp_dance':
        host.triggerBrachioStompDanceAction();
        return true;
      case 'toggle_playdate':
        void host.togglePlaydateMode();
        return true;
      case 'band_jam_or_beat':
        if (host.isPlaydateActive()) {
          if (
            (host.toys.hasActiveBandInstruments() || host.toys.isTambourineActive()) &&
            host.playdateDirector.isBandJamActive(host.getActiveMembers())
          ) {
            host.hitBandJamBeat(null);
          } else {
            host.triggerBandJam();
          }
          return true;
        }
        return false;
      case 'picnic_scatter':
        if (!host.isPlaydateActive()) return false;
        host.triggerPicnicScatter();
        return true;
      case 'gather_pose':
        if (!host.isPlaydateActive()) return false;
        host.triggerGatherPose();
        return true;
      case 'hide_under_table':
        host.audio.unlock();
        host.gimmicks.activate('table_hide', host.getGimmickCtx());
        brain.hideUnderTable(host.roomWorld.playArea, {
          x: host.playerHeadWorld.x,
          z: host.playerHeadWorld.z,
        });
        host.updateHintForState();
        return true;
      case 'toggle_xylophone':
        host.toggleXylophoneAction();
        return true;
      case 'toggle_room_mesh': {
        const next = !host.roomWorld.isDebugWireframeEnabled();
        host.roomWorld.setDebugWireframe(next);
        host.desktopHud.setRoomDebugLabel(next);
        return true;
      }
      case 'cycle_time_of_day':
        host.cycleRoomTimeOfDay();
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
    this.raycaster.setFromCamera(this.pointerNdc, this.host.camera);
  }

  private setRayFromTabletScreen(clientX: number, clientY: number): void {
    const rect = this.host.handheldHud.overlayRoot.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : window.innerWidth;
    const h = rect.height > 0 ? rect.height : window.innerHeight;
    this.pointerNdc.x = ((clientX - rect.left) / w) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / h) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.host.getActiveTabletCamera());
  }

  private computeTugAnchorFromRay(ray: THREE.Raycaster, floorY: number, out: THREE.Vector3): THREE.Vector3 {
    this.scratchHits.length = 0;
    ray.intersectObject(this.host.roomWorld.floorHitPlane, false, this.scratchHits);
    if (this.scratchHits.length > 0) {
      out.copy(this.scratchHits[0].point);
    } else {
      out.copy(ray.ray.origin).addScaledVector(ray.ray.direction, 1.35);
    }
    const a = this.host.roomWorld.playArea;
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
    host.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    if (hits.length > 0) {
      const hitPt = hits[0].point;
      const dx = hitPt.x - scratchCamPos.x;
      const dz = hitPt.z - scratchCamPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist && dist > 1e-3) {
        const s = maxDist / dist;
        outPt.set(scratchCamPos.x + dx * s, host.nestPos.y, scratchCamPos.z + dz * s);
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
        host.nestPos.y,
        scratchCamPos.z + (rayDir.z / hLen) * 1.55,
      );
    } else {
      const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.nestPos.y, 1.45);
      outPt.set(spot.x, host.nestPos.y, spot.z);
    }
    return outPt;
  }

  private launchBallToward(mode: TapSurfaceMode, targetPt: THREE.Vector3): void {
    const { host, scratchPos, scratchVel, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } =
      this;
    if (mode === 'tablet') {
      const brain = host.getLeadBrain();
      host.roomWorld.ensureArPlaypenIncludes(targetPt.x, targetPt.z, brain.x, brain.z);
      host.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      scratchPos
        .copy(scratchCamPos)
        .addScaledVector(scratchCamFwd, 0.26)
        .addScaledVector(scratchCamUp, -0.12);
    } else {
      scratchPos.copy(host.camera.position);
      scratchPos.y -= 0.14;
    }
    scratchVel.subVectors(targetPt, scratchPos);
    const dist = Math.max(0.4, Math.hypot(scratchVel.x, scratchVel.z));
    const flightTime = Math.min(0.85, Math.max(0.35, dist / 2.6));
    scratchVel.x /= flightTime;
    scratchVel.z /= flightTime;
    scratchVel.y = (targetPt.y + 0.08 - scratchPos.y + 0.5 * 7.8 * flightTime * flightTime) / flightTime;
    host.gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'active' });
    host.toys.throwBall(scratchPos, scratchVel);
    host.audio.playThrowWhoosh();
  }

  private startTugRopeDrag(mode: TapSurfaceMode): boolean {
    const { host, raycaster, scratchPos, scratchMouth } = this;
    if (host.worldHotspots.hitsNestCushionByRay(raycaster)) {
      return false;
    }
    if (mode === 'desktop') {
      this.desktopTugDragging = true;
      host.controls.enabled = false;
    } else {
      this.tabletTugDragging = true;
    }
    this.computeTugAnchorFromRay(raycaster, host.nestPos.y, scratchPos);
    if (host.toys.getTugRopeMode() === 'tug_player') {
      host.toys.updateTugPlayerAnchor(scratchPos, host.nestPos.y);
    } else {
      host.gimmicks.activate('tug_rope', host.getGimmickCtx(), { phase: 'held' });
      if (host.toys.getTugRopeMode() === 'tug_buddy') {
        const activeSlots = host.getActiveSlots();
        for (let i = 0; i < activeSlots.length; i++) {
          if (activeSlots[i].speciesId !== 'rex_baby') {
            activeSlots[i].brain.clearGimmick('tug_rope');
          }
        }
        const rexSlot = host.getActiveSlotBySpecies('rex_baby');
        if (rexSlot) {
          rexSlot.actor.getMouthWorldPosition(scratchMouth);
          host.toys.startTugInvite(scratchPos, host.nestPos.y);
          host.toys.startTugPlayerPull(scratchMouth);
          host.gimmicks.activate('tug_rope', host.getGimmickCtx(), { phase: 'active' });
        } else {
          host.toys.startTugInvite(scratchPos, host.nestPos.y);
        }
      } else {
        host.toys.startTugInvite(scratchPos, host.nestPos.y);
      }
      host.particles.burstSparkles(scratchPos, [0xeb654b, 0xe6b56a, 0x42beb0], 10);
      host.audio.playUiPop(1.06);
    }
    return true;
  }

  private orbitTouchLivingRoomCamera(dxPx: number, dyPx: number, pinchScale = 1.0): void {
    const { host, touchOrbitOffset, touchOrbitSpherical, scratchOrbitState } = this;
    const minDim = Math.min(window.innerWidth || 400, window.innerHeight || 400);
    touchOrbitOffset.subVectors(host.camera.position, host.controls.target);
    touchOrbitSpherical.setFromVector3(touchOrbitOffset);
    scratchOrbitState.theta = touchOrbitSpherical.theta;
    scratchOrbitState.phi = touchOrbitSpherical.phi;
    scratchOrbitState.radius = touchOrbitSpherical.radius;
    const next = applyTouchOrbitDelta(scratchOrbitState, dxPx, dyPx, pinchScale, minDim);
    touchOrbitSpherical.set(next.radius, next.phi, next.theta);
    touchOrbitOffset.setFromSpherical(touchOrbitSpherical);
    host.camera.position.copy(host.controls.target).add(touchOrbitOffset);
    host.camera.lookAt(host.controls.target);
    host.controls.update();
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

  // ---- Shared Desktop + Handheld Tap Dispatch (Driven by src/core/input/tapPriority.ts) ----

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
    const brain = host.getLeadBrain();
    const activeSlots = host.getActiveSlots();
    const activeMembers = host.getActiveMembers();
    const roster = host.getRoster();
    const { nestPos, roomWorld, toys, bubbleSim, bubbleRenderer, snowballSim, particles, audio, gimmicks } =
      host;

    const refreshHint = mode === 'desktop' ? host.updateHintForState : host.updateTabletHint;

    // Nest bedtime cushion tap ALWAYS takes priority even while a non-hand ongoing gimmick tool is active
    // (lazy probe skips cushion raycast when `tool === 'hand'`).
    if (shouldHonorNestCushionOverTool(tool, () => host.worldHotspots.hitsNestCushionByRay(raycaster))) {
      host.worldHotspots.activateNestHotspot('cushion', 0);
      return;
    }

    scratchSurfaceHits.length = 0;
    raycaster.intersectObjects(roomWorld.getSurfaceRaycastTargets(), false, scratchSurfaceHits);
    scratchFloorHits.length = 0;
    raycaster.intersectObject(roomWorld.floorHitPlane, false, scratchFloorHits);

    switch (tool) {
      case 'fish': {
        if (mode === 'tablet') {
          host.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
          scratchPos
            .copy(scratchCamPos)
            .addScaledVector(scratchCamFwd, 0.25)
            .addScaledVector(scratchCamUp, -0.14);
          if (scratchSurfaceHits.length > 0) {
            scratchCarryPos.copy(scratchSurfaceHits[0].point);
            scratchCarryPos.y = Math.max(nestPos.y + 0.95, scratchCarryPos.y + 0.85);
          } else {
            const spot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, nestPos.y, 1.25);
            scratchCarryPos.set(spot.x, nestPos.y + 1.12, spot.z);
          }
        } else {
          scratchPos.copy(host.camera.position);
          scratchPos.y -= 0.16;
          if (scratchSurfaceHits.length > 0) {
            scratchCarryPos.copy(scratchSurfaceHits[0].point);
            scratchCarryPos.y = Math.max(nestPos.y + 0.95, scratchCarryPos.y + 0.85);
          } else {
            scratchCarryPos.set(0, nestPos.y + 1.15, -0.2);
          }
        }
        gimmicks.activate('treat', host.getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.launchFishArc(scratchPos, scratchCarryPos);
        particles.burstSparkles(scratchPos, [0xa6f0ff, 0xe8fbff, 0x62d9cb], 8);
        audio.playThrowWhoosh();
        refreshHint();
        return;
      }
      case 'amber': {
        gimmicks.activate('amber_treasure', host.getGimmickCtx(), { phase: 'active' });
        if (mode === 'tablet') {
          const pt = this.resolveTabletFloorPoint(
            scratchSurfaceHits,
            scratchCarryPos,
            4.2,
            raycaster.ray.direction,
          );
          roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
          toys.spawnTreasureInRoom(pt.x, nestPos.y, pt.z);
          particles.burstSparkles(pt, [0xffd466, 0xf5a623, 0xffffff], 14);
        } else if (scratchSurfaceHits.length > 0) {
          const pt = scratchSurfaceHits[0].point;
          toys.spawnTreasureInRoom(pt.x, nestPos.y, pt.z);
          particles.burstSparkles(pt, [0xffd466, 0xf5a623, 0xffffff], 14);
        } else {
          toys.spawnTreasureInRoom(0.65, nestPos.y, -0.65);
        }
        audio.playTreasureGlint();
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
        gimmicks.activate('melon_bowling', host.getGimmickCtx(), { phase: 'active' });
        scratchDir.set(pt.x - brain.x, 0, pt.z - brain.z);
        if (scratchDir.lengthSq() < 0.04) scratchDir.set(Math.sin(brain.yaw), 0, Math.cos(brain.yaw));
        scratchDir.normalize();
        toys.spawnMelonBowlingLane(
          scratchPos.set(pt.x - scratchDir.x * 0.52, nestPos.y, pt.z - scratchDir.z * 0.52),
          scratchDir,
          roomWorld.playArea,
        );
        if (host.isPlaydateActive()) {
          host.playdateDirector.notifyMelonBowlingStart(activeMembers, 'trike_baby', pt.x, pt.z);
        }
        particles.burstSparkles(pt, [0x8ce076, 0xf0c975, 0xffffff], 14);
        audio.playThrowWhoosh();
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
          host.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
          scratchPos
            .copy(scratchCamPos)
            .addScaledVector(scratchCamFwd, 0.28)
            .addScaledVector(scratchCamUp, -0.1);
        } else {
          host.camera.getWorldPosition(scratchCamPos);
          host.camera.getWorldDirection(scratchCamFwd);
          scratchPos.copy(scratchCamPos).addScaledVector(scratchCamFwd, 0.35);
          scratchPos.y = Math.max(nestPos.y + 0.55, scratchPos.y - 0.12);
        }
        const brachioSlot = host.getActiveSlotBySpecies('brachio_baby');
        const bBrain = brachioSlot?.brain ?? brain;
        const aimX = bBrain.isBrachiosaurus() ? bBrain.x * 0.7 + targetPt.x * 0.3 : targetPt.x;
        const aimZ = bBrain.isBrachiosaurus() ? bBrain.z * 0.7 + targetPt.z * 0.3 : targetPt.z;
        gimmicks.activate('flower_ring', host.getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.tossFlowerRingToward(scratchPos, aimX, nestPos.y + 0.42, aimZ);
        particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 12);
        audio.playThrowWhoosh();
        refreshHint();
        return;
      }
      case 'berry':
      case 'biscuit':
      case 'pepper':
      case 'fern':
      case 'leaf_branch': {
        if (mode === 'desktop' && scratchFloorHits.length === 0) return;
        const pt =
          mode === 'tablet'
            ? this.resolveTabletFloorPoint(scratchFloorHits, scratchCarryPos, 4.2, raycaster.ray.direction)
            : scratchFloorHits[0].point;
        if (mode === 'tablet') {
          roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
        }
        gimmicks.activate('treat', host.getGimmickCtx(), { phase: 'active', uses: 1 });
        toys.spawnTreatOnFloor(tool, pt.x, roomWorld.playArea.floorY, pt.z);
        particles.burstSparkles(
          pt,
          tool === 'pepper'
            ? [0xff5722, 0xffd166]
            : tool === 'fern' || tool === 'leaf_branch'
              ? [0x45b85a, 0x8ce06c, 0xffe37d]
              : [0xffe37d, 0x62d9cb],
          8,
        );
        audio.playUiPop(1.06);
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
        if (!host.isWinterSeasonActive()) return;
        if (mode === 'tablet') {
          host.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
          scratchPos
            .copy(scratchCamPos)
            .addScaledVector(scratchCamFwd, 0.25)
            .addScaledVector(scratchCamUp, -0.12);
        } else {
          scratchPos.copy(host.camera.position);
          scratchPos.y -= 0.14;
        }
        this.dinoHitTargetsBuf.length = 0;
        for (let i = 0; i < activeSlots.length; i++) {
          this.dinoHitTargetsBuf.push(activeSlots[i].actor.hitTarget);
        }
        this.scratchHits.length = 0;
        raycaster.intersectObjects(this.dinoHitTargetsBuf, false, this.scratchHits);
        if (this.scratchHits.length > 0) {
          gimmicks.activate('snowball', host.getGimmickCtx(), { phase: 'active', uses: 4 });
          const hitPt = this.scratchHits[0].point;
          scratchVel.subVectors(hitPt, scratchPos);
          const snowDist = Math.max(0.45, scratchVel.length());
          const ft = Math.min(0.58, Math.max(0.24, snowDist / 3.4));
          scratchVel.x /= ft;
          scratchVel.z /= ft;
          scratchVel.y = (hitPt.y - scratchPos.y + 0.5 * 7.2 * ft * ft) / ft;
          snowballSim.throwSnowball(
            scratchPos.x,
            scratchPos.y,
            scratchPos.z,
            scratchVel.x,
            scratchVel.y,
            scratchVel.z,
          );
          audio.playSnowFling();
          refreshHint();
          return;
        }
        if (mode === 'desktop' && scratchSurfaceHits.length === 0) return;
        gimmicks.activate('snowball', host.getGimmickCtx(), { phase: 'active', uses: 4 });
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
        snowballSim.throwSnowball(
          scratchPos.x,
          scratchPos.y,
          scratchPos.z,
          scratchVel.x,
          scratchVel.y,
          scratchVel.z,
        );
        audio.playSnowFling();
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
          scratchPos.set(pt.x, pt.y + 0.16, pt.z);
          toys.setFireflyTarget(scratchPos);
          audio.playFireflyChime();
        } else if (scratchSurfaceHits.length > 0) {
          const pt = scratchSurfaceHits[0].point;
          scratchPos.set(pt.x, pt.y + 0.15, pt.z);
          toys.setFireflyTarget(scratchPos);
          audio.playFireflyChime();
        }
        return;
      }
      case 'bubbles':
      case 'tug_rope':
        return;
      case 'hand':
        break;
    }

    // ---- Default 'hand' tool: lazy single-source-of-truth priority chain (`src/core/input/tapPriority.ts`) ----
    let hitTapPet: CompanionZoneHit | null = null;
    let hitSlot: CompanionSlotView | null = null;

    const action = resolveHandTapAction({
      hitXylophoneBar: () => toys.hitTestXylophoneRay(raycaster),
      hitWelcomeGift: () => toys.tryCollectWelcomeGiftRay(raycaster, scratchPos),
      hitBubbleId: () =>
        bubbleRenderer.raycastBubbleId(
          raycaster.ray.origin,
          raycaster.ray.direction,
          bubbleSim,
          mode === 'tablet' ? 0.065 : undefined,
        ),
      hitTambourine: () => toys.hitTestTambourine(raycaster.ray),
      hitBandInstrument: () => toys.hitTestBandInstrument(raycaster.ray),
      hitFloorBall: () => toys.hitTestBallRay(raycaster.ray, mode === 'tablet' ? 0.24 : 0.14),
      hitFloorTugRope: () =>
        Boolean(host.getActiveSlotBySpecies('rex_baby')) && toys.hitTestFloorTugRope(raycaster.ray, 0.22),
      hitCompanion: () => {
        hitTapPet = host.findActiveCompanionByPetRay(raycaster, scratchPetHit);
        hitSlot = hitTapPet?.slot ?? host.findActiveCompanionByHitRay(raycaster);
        return Boolean(hitSlot);
      },
      hitNestHotspot: () => host.worldHotspots.tryInteractNestByRay(raycaster),
      hitLivingRoomHotspot: () => host.worldHotspots.tryInteractLivingRoomByRay(raycaster),
      isFlyingSpecies: brain.isFlyingSpecies(),
      hasSurfaceHit: scratchSurfaceHits.length > 0,
      hasAerialHit: () => {
        scratchAerialHits.length = 0;
        raycaster.intersectObjects(roomWorld.getAerialRaycastTargets(), false, scratchAerialHits);
        return scratchAerialHits.length > 0;
      },
      fallbackToHorizonFloor: mode === 'tablet',
    });

    switch (action.kind) {
      case 'xylophone_bar': {
        gimmicks.touchActivity('xylophone');
        toys.strikeXylophoneBar(action.barIndex);
        const xyloStim = toys.getXylophoneStimulus();
        if (xyloStim && brain.state !== 'XYLOPHONE_PLAY' && brain.state !== 'XYLOPHONE_APPROACH') {
          brain.inviteToXylophone(xyloStim, roomWorld.playArea);
        }
        return;
      }
      case 'welcome_gift':
        gimmicks.recordUse('welcome_gift', host.getGimmickCtx());
        particles.burstGoldenHearts(scratchPos, 10);
        particles.burstSparkles(scratchPos, [0xfde047, 0x67e8f9, 0xf472b6], 16);
        audio.playWelcomeGiftDrop();
        host.showBondToast('🎁 Collected your dino’s welcome gift! 💛', 2400, {
          tone: 'celebration',
          iconText: '🎁 💛 ✨',
        });
        return;
      case 'bubble': {
        const popped = bubbleSim.popById(action.bubbleId, true, null);
        if (popped) host.popBubbleWithJuice(popped, 1);
        return;
      }
      case 'tambourine':
        host.hitBandJamBeat(null);
        return;
      case 'band_instrument':
        host.hitBandJamBeat(action.speciesId);
        return;
      case 'floor_ball':
        toys.getBallPosition(scratchPos);
        gimmicks.dismiss('fetch_ball', 'manual_toggle', host.getGimmickCtx());
        particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d], 10);
        audio.playChirp(0.85);
        if (mode === 'tablet') {
          host.handheldHud.setActiveTool('ball');
          host.applySelectedTool('ball');
          host.handheldHud.setHint('🎾 Picked up the ball! Flick up to throw!');
        } else {
          host.desktopHud.setActiveTool('ball');
          host.selectDesktopTool('ball');
          host.desktopHud.setHint('Picked up the Fetch Ball! Click anywhere in the room to throw it again!');
        }
        return;
      case 'floor_tug_rope':
        if (roster.activeSpeciesId !== 'rex_baby') {
          host.focusLeadSpecies('rex_baby', true);
        }
        if (mode === 'tablet') {
          host.handheldHud.setActiveTool('tug_rope');
          host.applySelectedTool('tug_rope');
          host.handheldHud.setHint('🪢 Picked up the Tug Rope! Touch & drag to play Tug-of-War!');
        } else {
          host.desktopHud.setActiveTool('tug_rope');
          host.selectDesktopTool('tug_rope');
          host.desktopHud.setHint('Picked up the Tug Rope! Click & drag to play Tug-of-War with Baby T-Rex!');
        }
        audio.playUiPop(1.08);
        return;
      case 'companion': {
        if (!hitSlot) return;
        const resolvedSlot: CompanionSlotView = hitSlot;
        let anyCarryingBall = false;
        for (let i = 0; i < activeSlots.length; i++) {
          if (activeSlots[i].brain.carryingBall) {
            anyCarryingBall = true;
            break;
          }
        }
        const dinoAction = resolveDinoTapBehavior({
          playdateActive: host.isPlaydateActive(),
          state: resolvedSlot.brain.state,
          ballActiveOrCarried: Boolean(toys.getBallStimulus()?.active) || anyCarryingBall,
          carryingBall: resolvedSlot.brain.carryingBall,
          isFlyingSpecies: resolvedSlot.brain.isFlyingSpecies(),
          distToNestM: Math.hypot(resolvedSlot.brain.x - nestPos.x, resolvedSlot.brain.z - nestPos.z),
        });
        switch (dinoAction) {
          case 'band_jam_solo':
            host.hitBandJamBeat(resolvedSlot.speciesId);
            return;
          case 'spar_jump_in':
            if (
              host.playdateDirector.trySparPlayerJumpIn(
                activeMembers,
                host.playerHeadWorld.x,
                host.playerHeadWorld.z,
              )
            ) {
              host.persistActiveRoster();
              return;
            }
            break;
          case 'fetch_pass_call': {
            host.playdateDirector.callPassToBuddy(resolvedSlot.speciesId);
            const hCfg = getSpeciesConfig(resolvedSlot.speciesId);
            resolvedSlot.actor.pulseLeadFocusHalo(hCfg.accentHex);
            resolvedSlot.actor.getHeadWorldPosition(scratchPos);
            particles.burstSparkles(scratchPos, [0x62d9cb, 0xffe37d, 0xffffff], 12);
            audio.withSpeciesVoice(hCfg.voicePitchMultiplier, resolvedSlot.speciesId === 'ptero_mini', () =>
              audio.playChirp(0.95),
            );
            host.showBondToast(
              `🎾 Passing next to ${getPetDisplayName(resolvedSlot.brain.profile, true)}!`,
              1800,
              {
                tone: 'action',
                iconText: `🎾 ${hCfg.emoji} ✨`,
              },
            );
            return;
          }
          case 'nest_bedtime_cushion':
            if (host.worldHotspots.activateNestHotspot('cushion', 0)) return;
            break;
          case 'high_five_or_pat':
            break;
        }
        if (resolvedSlot.speciesId !== roster.activeSpeciesId) {
          host.focusLeadSpecies(resolvedSlot.speciesId, true);
        }
        if (resolvedSlot.brain.tryCompleteHighFive()) {
          host.persistActiveRoster();
          refreshHint();
          return;
        }
        const tappedZone: PetZone = hitTapPet ? (hitTapPet as CompanionZoneHit).zone : 'head';
        const earnedCarePat = resolvedSlot.brain.registerQuickPat(tappedZone);
        resolvedSlot.brain.celebrateHop(!earnedCarePat);
        host.persistActiveRoster();
        refreshHint();
        return;
      }
      case 'nest_hotspot':
      case 'living_room_hotspot':
      case 'none':
        return;
      case 'aerial_surface': {
        if (scratchAerialHits.length === 0) return;
        const pt = scratchAerialHits[0].point;
        if (mode === 'tablet') {
          roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
        }
        brain.beckonTo(roomWorld.playArea, pt.x, pt.z, pt.y);
        particles.burstSparkles(pt, [0xfbbf24, 0xe879f9, 0xffffff], mode === 'tablet' ? 12 : 10);
        if (mode === 'tablet') {
          host.handheldHud.setHint('🦅 Flying right over!');
        } else {
          host.updateHintForState();
        }
        return;
      }
      case 'surface_beckon': {
        const targetPt =
          mode === 'tablet'
            ? this.resolveTabletFloorPoint(scratchSurfaceHits, scratchCarryPos, 4.5, raycaster.ray.direction)
            : scratchSurfaceHits[0].point;
        if (mode === 'tablet') {
          roomWorld.ensureArPlaypenIncludes(targetPt.x, targetPt.z, brain.x, brain.z);
        }
        brain.beckonTo(roomWorld.playArea, targetPt.x, targetPt.z, targetPt.y);
        if (host.isPlaydateActive()) {
          host.playdateDirector.notifyLeaderMove(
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
        audio.playUiPop(1.12);
        if (mode === 'tablet') {
          host.handheldHud.setHint(
            brain.isFlyingSpecies() ? '🦅 Flying right over!' : '🐾 Running right over!',
          );
        } else {
          host.updateHintForState();
        }
        return;
      }
    }
  }

  // ---- Desktop Pointer Listeners ----

  private readonly onDesktopPointerDown = (e: PointerEvent): void => {
    const { host, raycaster, scratchCarryPos, scratchHits, scratchPetHit } = this;
    if (host.isMenuShowcaseActive() && !host.isArActive()) {
      if (e.button === 0) {
        this.pointerDownX = e.clientX;
        this.pointerDownY = e.clientY;
        this.pointerIsDown = true;
      }
      return;
    }
    if (!host.isDesktopInteractive() || host.isArActive()) return;
    if (e.button !== 0) return;

    host.desktopHud.closePopovers();
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerIsDown = true;
    this.desktopBubbleDragging = false;
    this.desktopTugDragging = false;

    const brain = host.getLeadBrain();
    const tool = host.desktopHud.getActiveTool();
    if (tool === 'tug_rope' && brain.isHatchedAndReady()) {
      host.audio.unlock();
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      this.startTugRopeDrag('desktop');
      return;
    }
    if (tool === 'bubbles' && brain.isHatchedAndReady()) {
      host.audio.unlock();
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      if (host.worldHotspots.hitsNestCushionByRay(raycaster)) {
        return;
      }
      this.desktopBubbleDragging = true;
      host.controls.enabled = false;
      const hitBubbleId = host.bubbleRenderer.raycastBubbleId(
        raycaster.ray.origin,
        raycaster.ray.direction,
        host.bubbleSim,
      );
      if (hitBubbleId !== null) {
        const popped = host.bubbleSim.popById(hitBubbleId, true, null);
        if (popped) host.popBubbleWithJuice(popped, 1);
      } else {
        scratchHits.length = 0;
        raycaster.intersectObjects(host.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.35);
        host.spawnBubbleFountain(pt.x, Math.max(host.nestPos.y + 0.25, pt.y + 0.22), pt.z, 5);
        this.lastDesktopBubblePaintMs = this.getNowMs();
      }
      return;
    }
    if (tool === 'hand' && brain.isHatchedAndReady()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      const hitPet = host.findActiveCompanionByPetRay(raycaster, scratchPetHit);
      if (hitPet) {
        host.audio.unlock();
        if (hitPet.slot.speciesId !== host.getRoster().activeSpeciesId) {
          host.focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        this.desktopPetDownMs = this.getNowMs();
        this.desktopPet.active = true;
        this.desktopPet.clientX = e.clientX;
        this.desktopPet.clientY = e.clientY;
        this.desktopPet.pendingStrokePx = 0;
        this.desktopPet.lastSlot = hitPet.slot;
        this.desktopPet.lastZone = hitPet.zone;
        this.desktopPet.lastHitMs = this.desktopPetDownMs;
        host.controls.enabled = false;
        hitPet.slot.brain.applyPetting(hitPet.zone, 0.05);
      }
    }
  };

  private readonly onDesktopPointerMove = (e: PointerEvent): void => {
    const { host, raycaster, scratchPos, scratchCarryPos, scratchHits } = this;
    if (!host.isDesktopInteractive() || host.isArActive()) return;
    const tool = host.desktopHud.getActiveTool();
    const brain = host.getLeadBrain();

    if (this.pointerIsDown && this.desktopTugDragging && tool === 'tug_rope' && brain.isHatchedAndReady()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      this.computeTugAnchorFromRay(raycaster, host.nestPos.y, scratchPos);
      host.toys.updateTugPlayerAnchor(scratchPos, host.nestPos.y);
      return;
    }

    if (this.pointerIsDown && this.desktopBubbleDragging && tool === 'bubbles' && brain.isHatchedAndReady()) {
      const nowMs = this.getNowMs();
      if (nowMs - this.lastDesktopBubblePaintMs >= 145) {
        this.lastDesktopBubblePaintMs = nowMs;
        this.setRayFromDesktopPointer(e.clientX, e.clientY);
        scratchHits.length = 0;
        raycaster.intersectObjects(host.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.35);
        host.spawnBubbleFountain(
          pt.x,
          Math.max(host.nestPos.y + 0.25, pt.y + 0.24),
          pt.z,
          2,
          0,
          0.16,
          0,
          false,
        );
        if (nowMs - this.lastBubbleWandAudioMs >= 220) {
          this.lastBubbleWandAudioMs = nowMs;
          host.audio.playBubbleWandShimmer();
        }
      }
      return;
    }

    if (tool === 'firefly' && host.toys.isFireflyActive()) {
      this.setRayFromDesktopPointer(e.clientX, e.clientY);
      scratchHits.length = 0;
      raycaster.intersectObjects(host.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      if (scratchHits.length > 0) {
        const pt = scratchHits[0].point;
        scratchPos.set(
          Math.max(-1.85, Math.min(1.85, pt.x)),
          pt.y + 0.14,
          Math.max(-1.95, Math.min(1.85, pt.z)),
        );
        host.toys.setFireflyTarget(scratchPos);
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
      host.toys.setBallHighlight(host.toys.hitTestBallRay(raycaster.ray, 0.14));
      host.toys.setFloorTugRopeHighlighted(host.toys.hitTestFloorTugRope(raycaster.ray, 0.2));
    }
  };

  private readonly onDesktopPointerUp = (e: PointerEvent): void => {
    const { host, raycaster, scratchHits } = this;
    if (host.isMenuShowcaseActive() && !host.isArActive()) {
      if (this.pointerIsDown) {
        this.pointerIsDown = false;
        const dragDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
        if (dragDist <= 8) {
          this.setRayFromDesktopPointer(e.clientX, e.clientY);
          const dinoActor = host.getLeadActor();
          scratchHits.length = 0;
          raycaster.intersectObject(dinoActor.hitTarget, false, scratchHits);
          const hitDino = scratchHits.length > 0 || dinoActor.raycastPetZone(raycaster.ray) !== null;
          if (hitDino) {
            host.triggerMenuShowcaseGreet(true);
          }
        }
      }
      return;
    }
    if (!host.isDesktopInteractive() || host.isArActive()) return;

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
    host.controls.enabled = !host.isDesktopPhotoBackdropActive();

    if (wasTugDrag) {
      this.handleTugPlayerRelease();
      return;
    }
    if (wasBubbleDrag) return;
    const dragDist = Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY);
    if (dragDist > 8) return;
    if (wasPetting && (dragDist > 4 || petHoldMs >= 320)) return;

    host.audio.unlock();
    this.setRayFromDesktopPointer(e.clientX, e.clientY);

    const brain = host.getLeadBrain();
    if (brain.state === 'EGG_IDLE') {
      scratchHits.length = 0;
      raycaster.intersectObject(host.eggNest.eggTapTarget, false, scratchHits);
      if (scratchHits.length > 0) {
        brain.tapEgg();
        host.persistActiveRoster();
        host.updateHintForState();
      }
      return;
    }
    if (!brain.isHatchedAndReady()) return;

    this.handleToolOrHandTap('desktop', host.desktopHud.getActiveTool());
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
    this.host.controls.enabled = !this.host.isDesktopPhotoBackdropActive();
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
    const { host, raycaster, scratchPos, scratchCarryPos, scratchHits, scratchPetHit } = this;
    if (!host.isTabletOverlayActive()) return;
    host.audio.unlock();
    host.handheldHud.setDrawerOpen(false);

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

    const brain = host.getLeadBrain();
    if (host.isTabletScanningRoom() || host.isTabletPlacingNest() || !brain.isHatchedAndReady()) return;

    const tool = host.handheldHud.getActiveTool();
    if (tool === 'tug_rope' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      this.startTugRopeDrag('tablet');
      return;
    }
    if (tool === 'bubbles' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      if (host.worldHotspots.hitsNestCushionByRay(raycaster)) {
        return;
      }
      const hitBubbleId = host.bubbleRenderer.raycastBubbleId(
        raycaster.ray.origin,
        raycaster.ray.direction,
        host.bubbleSim,
        0.06,
      );
      if (hitBubbleId !== null) {
        const popped = host.bubbleSim.popById(hitBubbleId, true, null);
        if (popped) host.popBubbleWithJuice(popped, 1);
      } else {
        scratchHits.length = 0;
        raycaster.intersectObjects(host.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.25);
        host.spawnBubbleFountain(pt.x, Math.max(host.nestPos.y + 0.28, pt.y + 0.22), pt.z, 5);
        this.lastTabletBubblePaintMs = this.getNowMs();
      }
      return;
    }
    if (tool === 'hand' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      const hitPet = host.findActiveCompanionByPetRay(raycaster, scratchPetHit);
      if (hitPet) {
        if (hitPet.slot.speciesId !== host.getRoster().activeSpeciesId) {
          host.focusLeadSpecies(hitPet.slot.speciesId, true);
        }
        this.tabletPet.active = true;
        this.tabletPet.clientX = e.clientX;
        this.tabletPet.clientY = e.clientY;
        this.tabletPet.pendingStrokePx = 0;
        this.tabletPet.lastSlot = hitPet.slot;
        this.tabletPet.lastZone = hitPet.zone;
        this.tabletPet.lastHitMs = this.getNowMs();
        hitPet.slot.brain.applyPetting(hitPet.zone, 0.05);
        host.updateTabletHint();
      }
    } else if (tool === 'firefly' && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      if (host.worldHotspots.hitsNestCushionByRay(raycaster)) {
        return;
      }
      if (!host.toys.isFireflyActive()) {
        host.gimmicks.activate('firefly', host.getGimmickCtx());
        scratchPos.set(brain.x + 0.3, host.nestPos.y + 0.18, brain.z + 0.3);
        host.toys.setFireflyActive(true, scratchPos);
        host.audio.playFireflyChime();
      }
      scratchHits.length = 0;
      raycaster.intersectObjects(host.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      const pt = this.resolveTabletFloorPoint(scratchHits, scratchCarryPos, 4.2);
      host.roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      scratchPos.set(pt.x, pt.y + 0.16, pt.z);
      host.toys.setFireflyTarget(scratchPos);
    }
  };

  private readonly onTabletPointerMove = (e: PointerEvent): void => {
    const { host, raycaster, scratchPos, scratchCarryPos, scratchHits } = this;
    if (!host.isTabletOverlayActive()) return;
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
      !host.isTabletScanningRoom() &&
      !host.isTabletPlacingNest() &&
      Boolean(host.getActiveSlotBySpecies('ptero_mini')?.brain.isHatchedAndReady())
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
        host.spawnTabletThermal();
        return;
      }
    }

    // 2-finger pinch-zoom + orbit in Touch 3D Living Room (iPhone/iPad)
    if (this.tabletTouches.size === 2 && host.isTouchLivingRoom()) {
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

    const tool = host.handheldHud.getActiveTool();

    // 1-finger background drag orbits the 3D Living Room (or pans fallback Camera AR when gyro is unavailable)
    if (
      this.tabletTouches.size === 1 &&
      !this.tabletPet.active &&
      !host.isTabletPlacingNest() &&
      tool === 'hand'
    ) {
      const totalDrag = Math.hypot(rec.lastX - rec.startX, rec.lastY - rec.startY);
      if (host.isTouchLivingRoom() && (this.tabletTouchOrbiting || totalDrag > 10)) {
        this.tabletTouchOrbiting = true;
        this.orbitTouchLivingRoomCamera(rec.lastX - prevX, rec.lastY - prevY, 1.0);
        return;
      }
      if (
        host.isCameraArActive() &&
        !host.cameraAr.isGyroActive() &&
        (this.tabletTouchOrbiting || totalDrag > 10)
      ) {
        this.tabletTouchOrbiting = true;
        const minDim = Math.min(window.innerWidth || 400, window.innerHeight || 400);
        host.cameraAr.applyTouchLook(rec.lastX - prevX, rec.lastY - prevY, minDim);
        return;
      }
    }

    const brain = host.getLeadBrain();
    if (host.isTabletScanningRoom() || host.isTabletPlacingNest() || !brain.isHatchedAndReady()) return;

    if (tool === 'tug_rope' && this.tabletTugDragging && this.tabletTouches.size === 1) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      this.computeTugAnchorFromRay(raycaster, host.nestPos.y, scratchPos);
      host.toys.updateTugPlayerAnchor(scratchPos, host.nestPos.y);
      return;
    }

    if (tool === 'bubbles' && this.tabletTouches.size === 1) {
      const nowMs = this.getNowMs();
      if (nowMs - this.lastTabletBubblePaintMs >= 150) {
        this.lastTabletBubblePaintMs = nowMs;
        this.setRayFromTabletScreen(e.clientX, e.clientY);
        scratchHits.length = 0;
        raycaster.intersectObjects(host.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
        const pt =
          scratchHits.length > 0
            ? scratchHits[0].point
            : scratchCarryPos.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, 1.25);
        host.spawnBubbleFountain(
          pt.x,
          Math.max(host.nestPos.y + 0.28, pt.y + 0.24),
          pt.z,
          2,
          0,
          0.16,
          0,
          false,
        );
        if (nowMs - this.lastBubbleWandAudioMs >= 220) {
          this.lastBubbleWandAudioMs = nowMs;
          host.audio.playBubbleWandShimmer();
        }
      }
      return;
    }

    if (tool === 'firefly' && host.toys.isFireflyActive()) {
      this.setRayFromTabletScreen(e.clientX, e.clientY);
      scratchHits.length = 0;
      raycaster.intersectObjects(host.roomWorld.getSurfaceRaycastTargets(), false, scratchHits);
      const pt = this.resolveTabletFloorPoint(scratchHits, scratchCarryPos, 4.2);
      host.roomWorld.ensureArPlaypenIncludes(pt.x, pt.z, brain.x, brain.z);
      scratchPos.set(pt.x, pt.y + 0.16, pt.z);
      host.toys.setFireflyTarget(scratchPos);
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
    if (!host.isTabletOverlayActive() || cancelled || !rec || wasOrbiting) return;

    const dx = e.clientX - rec.startX;
    const dy = e.clientY - rec.startY;
    const dist = Math.hypot(dx, dy);
    const durationMs = Math.max(16, this.getNowMs() - rec.startTime);
    const viewportHeight = host.handheldHud.overlayRoot.clientHeight || window.innerHeight;
    const flickInput = { dxPx: dx, dyPx: dy, durationMs, viewportHeight };

    if (host.isTabletScanningRoom()) return;

    // 0b. Nest Placement Mode
    if (host.isTabletPlacingNest()) {
      if (dist <= 28) {
        if (host.isPhotoPlayroomActive()) {
          this.setRayFromTabletScreen(e.clientX, e.clientY);
          scratchHits.length = 0;
          raycaster.intersectObject(host.roomWorld.floorHitPlane, false, scratchHits);
          if (scratchHits.length > 0) {
            const pt = scratchHits[0].point;
            const a = host.roomWorld.playArea;
            const nx = Math.max(
              a.centerX - a.halfWidth + a.margin,
              Math.min(a.centerX + a.halfWidth - a.margin, pt.x),
            );
            const nz = Math.max(
              a.centerZ - a.halfDepth + a.margin,
              Math.min(a.centerZ + a.halfDepth - a.margin, pt.z),
            );
            host.nestPos.x = nx;
            host.nestPos.y = a.floorY;
            host.nestPos.z = nz;
            host.roomWorld.setNestAnchorXZ(nx, nz);
            host.eggNest.setPosition(nx, a.floorY, nz);
            const activeSlots = host.getActiveSlots();
            for (let i = 0; i < activeSlots.length; i++) {
              activeSlots[i].brain.setNestPosition(nx, a.floorY, nz);
            }
            const curCal = host.photoPlayroom.getCalibration();
            const curImg = host.photoPlayroom.getImageDataUrl();
            if (curCal && curImg) {
              const uv = worldToPhotoUv(curCal, nx, a.floorY, nz);
              if (uv.inFront) {
                const updatedCal: PhotoRoomCalibration = { ...curCal, nestU: uv.u, nestV: uv.v };
                host.photoPlayroom.updateCalibration(updatedCal);
                const savedPhotoRoom = host.getSavedPhotoRoom();
                const persisted = upsertPhotoRoom(host.storage, curImg, updatedCal, {
                  roomId: savedPhotoRoom?.id ?? null,
                  name: savedPhotoRoom?.name,
                });
                if (persisted) {
                  host.syncPhotoRoomLibraryState(persisted.library);
                }
              }
            }
            host.particles.burstSparkles(
              scratchPos.set(nx, a.floorY + 0.1, nz),
              [0x62d9cb, 0xffe37d, 0xffffff],
              14,
            );
            host.audio.playChirp(0.9);
          }
          host.setTabletPlacingNest(false);
          host.handheldHud.setPlacementMode(false, false, 'place');
          host.updateTabletHint();
        } else {
          host.confirmTabletNestPlacement();
        }
      }
      return;
    }

    const brain = host.getLeadBrain();
    if (brain.state === 'EGG_IDLE') {
      if (dist <= 32) {
        this.setRayFromTabletScreen(e.clientX, e.clientY);
        scratchHits.length = 0;
        raycaster.intersectObject(host.eggNest.eggTapTarget, false, scratchHits);
        scratchEggCenter.set(host.nestPos.x, host.nestPos.y + 0.15, host.nestPos.z);
        scratchEggSphere.set(scratchEggCenter, 0.24);
        if (scratchHits.length > 0 || raycaster.ray.intersectsSphere(scratchEggSphere)) {
          brain.tapEgg();
          host.persistActiveRoster();
          host.updateTabletHint();
        }
      }
      return;
    }

    if (!brain.isHatchedAndReady()) return;

    if (brain.perchedOnHand && isUpwardFlick(flickInput)) {
      host.clearTabletScreenPerchOffer();
      brain.commandTakeoff(host.roomWorld.playArea);
      host.updateTabletHint();
      return;
    }

    const tool = host.handheldHud.getActiveTool();

    if (isFlickThrowableTool(tool) && isUpwardFlick(flickInput)) {
      if (tool === 'snowball' && !host.isWinterSeasonActive()) return;
      host.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const landingApprox = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, host.nestPos.y, 2.6);
      host.roomWorld.ensureArPlaypenIncludes(landingApprox.x, landingApprox.z, brain.x, brain.z);
      scratchPos
        .copy(scratchCamPos)
        .addScaledVector(scratchCamFwd, 0.28)
        .addScaledVector(scratchCamUp, -0.12);
      const launch = computeFlickLaunchVelocity(tool, scratchCamFwd, scratchCamRight, flickInput);
      scratchVel.set(launch.x, launch.y, launch.z);

      switch (tool) {
        case 'ball':
          host.gimmicks.activate('fetch_ball', host.getGimmickCtx(), { phase: 'active' });
          host.toys.throwBall(scratchPos, scratchVel);
          host.audio.playThrowWhoosh();
          break;
        case 'snowball':
          host.gimmicks.activate('snowball', host.getGimmickCtx(), { phase: 'active', uses: 4 });
          host.snowballSim.throwSnowball(
            scratchPos.x,
            scratchPos.y,
            scratchPos.z,
            scratchVel.x,
            scratchVel.y,
            scratchVel.z,
          );
          host.particles.burstSnowFlurry(scratchPos, 8, false);
          host.audio.playSnowFling();
          break;
        case 'amber':
          host.gimmicks.activate('amber_treasure', host.getGimmickCtx(), { phase: 'active' });
          host.toys.throwTreasure(scratchPos, scratchVel);
          host.particles.burstSparkles(scratchPos, [0xffd466, 0xf5a623, 0xffffff], 12);
          host.audio.playTreasureGlint();
          break;
        case 'melon':
          host.gimmicks.activate('melon_bowling', host.getGimmickCtx(), { phase: 'active' });
          host.toys.throwMelon(scratchPos, scratchVel, host.roomWorld.playArea);
          host.particles.burstSparkles(scratchPos, [0x8ce076, 0xf0c975, 0xffffff], 12);
          host.audio.playMelonRollNudge();
          break;
        case 'flower_ring':
          host.gimmicks.activate('flower_ring', host.getGimmickCtx(), { phase: 'active', uses: 1 });
          host.toys.releaseFlowerRing(scratchPos, scratchVel);
          host.particles.burstSparkles(scratchPos, [0xff8ec4, 0x7dc4ff, 0xffe46b], 12);
          host.audio.playThrowWhoosh();
          break;
        case 'fish':
        case 'berry':
        case 'biscuit':
        case 'pepper':
        case 'fern':
        case 'leaf_branch':
          host.gimmicks.activate('treat', host.getGimmickCtx(), { phase: 'active', uses: 1 });
          host.toys.tossTreat(tool, scratchPos, scratchVel);
          host.particles.burstSparkles(
            scratchPos,
            tool === 'fish'
              ? [0xa6f0ff, 0xe8fbff, 0x62d9cb]
              : tool === 'pepper'
                ? [0xff5722, 0xffd166]
                : tool === 'fern' || tool === 'leaf_branch'
                  ? [0x45b85a, 0x8ce06c, 0xffe37d]
                  : [0xffe37d, 0x62d9cb],
            10,
          );
          host.audio.playThrowWhoosh();
          break;
      }
      host.updateTabletHint();
      return;
    }

    if (dist > 26 || (wasPetting && (dist > 12 || durationMs >= 320))) return;

    this.setRayFromTabletScreen(e.clientX, e.clientY);
    this.handleToolOrHandTap('tablet', tool);
  }
}
