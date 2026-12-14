/**
 * 6-Phase Zero-GC Playroom Simulation & Render Loop (`src/app/playroomLoop.ts`).
 *
 * Deep module owning the per-frame orchestration cleanly partitioned into 6 explicit phases:
 *  1. Session / XR Pose, Spatial Ingest, Perch Offers & Showcase Fast-Path
 *  2. Soap Bubbles, Multi-Dino Playdate Director & GimmickCoordinator Arbitration
 *  3. Companion Brain Updates, BrainEventRouter Dispatch, Actor & ThoughtBubble Sync
 *  4. Toys, Tug-of-War, Band Jam 120 BPM Sequencer, Mouth Anchors & Winter Snowballs
 *  5. Quick Ring Desire Beacon, Particles, CozyBreakTimer, HUD Sync & Offscreen Bubbles
 *  6. Adaptive Shadow Frustum, 3D Living Room / Record Player & Final WebGL Render
 *
 * Strict Quest 3 72-90 FPS budget: all scratch vectors, raycaster buffers, collider pools,
 * stimulus containers, and offscreen buffers are pre-allocated once on construction.
 */

import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BubbleTarget } from '../core/sims/bubbleSim.ts';
import type { PlayroomToySims } from '../core/sims/playroomToysSim.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import type { CozyBreakTimer, GrownUpPrefs } from '../core/persistence/grownUpPrefsStore.ts';
import {
  getDesireActionTarget,
  getPortraitMicroBadge,
  type CelebrationToastOptions,
} from '../core/hud/kidMenu.ts';
import { LIVING_ROOM_SHADOW_BOUNDS, type LivingRoomController } from '../core/gameplay/livingRoom.ts';
import {
  shouldHideNestBeforeInitialPlacement,
  shouldSnapQuestInitialFloor,
  type NestVisibilityInput,
  type QuestInitialFloorSnapInput,
} from '../core/spatial/nestAnchorPolicy.ts';
import {
  deriveOffscreenCharm,
  type CameraBasis,
  type OffscreenDinoTarget,
  type ViewportSafeInsets,
} from '../core/hud/offscreenIndicator.ts';
import {
  createBrainFrameInputs,
  type BrainFrameInputs,
  type BrainSnapshot,
  type HandPerchStimulus,
  type HoopStimulus,
} from '../core/brain/petBrain.ts';
import {
  getPetDisplayName,
  getPetScale,
  isSparkleTrailUnlocked,
  type PetMood,
  type ThoughtBubbleKind,
  type ThoughtBubbleSource,
} from '../core/domain/petState.ts';
import type { PlaydateDirector } from '../core/gameplay/playdateDirector.ts';
import type { DinoColliderInfo, SnowballEvent } from '../core/sims/snowballSim.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import { computeForwardFloorSpot, computeScreenPerchPose } from '../core/input/tabletGestures.ts';
import type { AudioEngine } from '../render/audio/audioEngine.ts';
import type { BubbleRenderer } from '../render/toys/bubbleRenderer.ts';
import type { DinoActor } from '../render/dino/dinoActor.ts';
import type { EggNestActor } from '../render/scene/eggNestActor.ts';
import type { SceneLightingRig } from '../render/scene/lightingRig.ts';
import type { LivingRoomActor } from '../render/scene/livingRoomActor.ts';
import type { ParticlePool } from '../render/scene/particlePool.ts';
import type { SnowballRenderer } from '../render/toys/snowballRenderer.ts';
import type { ToyManager } from '../render/toys/toyManager.ts';
import type { OffscreenBubble3D } from '../render/xrUi/offscreenBubble3D.ts';
import type { QuickRing3D, QuickRingAction } from '../render/xrUi/quickRing3D.ts';
import type { RoomScanPanel3D } from '../render/xrUi/roomScanPanel3D.ts';
import type { OffscreenBubbleHud } from '../ui/offscreenBubbleHud.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import type { CameraArSession } from '../xr/sessions/cameraArSession.ts';
import type { XrInputAdapter } from '../xr/inputAdapter.ts';
import type { PhotoPlayroomSession } from '../xr/sessions/photoPlayroomSession.ts';
import type { RoomWorld } from '../xr/spatial/roomWorld.ts';
import type { XrLightEstimator } from '../xr/sessions/xrLightEstimator.ts';
import { BUBBLE_RAINBOW_COLORS, type BrainEventRouter } from './brainEventRouter.ts';
import type { CompanionPool } from './companionPool.ts';
import type { InputDirector } from './inputDirector.ts';
import type { SessionController } from './sessionController.ts';
import type { HeldItem, XrInteractionController } from './xrInteractionController.ts';

const EMPTY_HOOP_STIMS: HoopStimulus[] = [];
const BOUT_SHIMMER_COLORS: number[] = [0xffb4c8, 0xffe066, 0xffffff];

const THOUGHT_TO_QUICK_RING_DESIRE: Partial<Record<ThoughtBubbleKind, QuickRingAction>> = {
  food_berry: 'berry',
  food_fish: 'fish',
  food_fern: 'fern',
  food_leaves: 'leaf_branch',
  play_ball: 'ball',
  play_bubbles: 'bubbles',
  play_firefly: 'firefly',
  play_melon: 'melon',
  play_ring: 'flower_ring',
  play_tug_rope: 'tug_rope',
  play_sky_hoops: 'hoop',
  play_snowball: 'snowball',
  wearable_hat: 'wearable',
  trick_star: 'trick',
  music_note: 'trick',
};

export interface DesktopPerchHandRig {
  readonly group: THREE.Group;
  readonly halo: THREE.Object3D;
}

export interface PerchAndSparGuides {
  readonly arRightPerchRing: THREE.Mesh;
  readonly arLeftPerchRing: THREE.Mesh;
  readonly arSparShieldRing: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly desktopRightHand: DesktopPerchHandRig;
  readonly desktopLeftHand: DesktopPerchHandRig;
}

export function createPerchAndSparGuides(scene: THREE.Scene): PerchAndSparGuides {
  const makeArPerchRing = (): THREE.Mesh => {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.032, 0.044, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf4c97a,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    scene.add(m);
    return m;
  };
  const arRightPerchRing = makeArPerchRing();
  const arLeftPerchRing = makeArPerchRing();

  const arSparShieldRing = new THREE.Mesh(
    new THREE.RingGeometry(0.042, 0.058, 32),
    new THREE.MeshBasicMaterial({
      color: 0xe8835b,
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  arSparShieldRing.visible = false;
  scene.add(arSparShieldRing);

  const makeDesktopPerchHand = (name: string, x: number, y: number, z: number): DesktopPerchHandRig => {
    const group = new THREE.Group();
    group.name = name;
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.72, metalness: 0.05 });
    const palmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.12), gloveMat);
    palmMesh.position.set(0, -0.014, 0);
    const wristMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.14, 14), gloveMat);
    wristMesh.rotation.x = Math.PI * 0.5;
    wristMesh.position.set(0, -0.016, 0.11);
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.052, 0.064, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf4c97a,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(0, 0.004, 0);
    group.add(palmMesh, wristMesh, halo);
    group.position.set(x, y, z);
    group.visible = false;
    scene.add(group);
    return { group, halo };
  };

  return {
    arRightPerchRing,
    arLeftPerchRing,
    arSparShieldRing,
    desktopRightHand: makeDesktopPerchHand('desktop_virtual_perch_hand_right', 0.38, 0.9, 0.48),
    desktopLeftHand: makeDesktopPerchHand('desktop_virtual_perch_hand_left', -0.42, 0.9, 0.48),
  };
}

export interface PlayroomLoopHost {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly container: HTMLElement;
  readonly desktopBg: THREE.Color;
  readonly warmRoomEnvTex: THREE.Texture;
  readonly arEnvTex: THREE.Texture;
  readonly roomWorld: RoomWorld;
  readonly lightingRig: SceneLightingRig;
  readonly livingRoomActor: LivingRoomActor;
  readonly livingRoomController: LivingRoomController;
  readonly eggNest: EggNestActor;
  readonly toys: ToyManager;
  readonly toySims: PlayroomToySims;
  readonly bubbleRenderer: BubbleRenderer;
  readonly snowballRenderer: SnowballRenderer;
  readonly particles: ParticlePool;
  readonly audio: AudioEngine;
  readonly gimmicks: GimmickCoordinator;
  readonly playdateDirector: PlaydateDirector;
  readonly quickRing: QuickRing3D;
  readonly roomScanPanel3D: RoomScanPanel3D;
  readonly offscreenBubbleHud: OffscreenBubbleHud;
  readonly offscreenBubble3D: OffscreenBubble3D;
  readonly desktopHud: PlayroomHud;
  readonly handheldHud: PlayroomHud;
  readonly xrInput: XrInputAdapter;
  readonly xrLightEstimator: XrLightEstimator;
  readonly cameraAr: CameraArSession;
  readonly photoPlayroom: PhotoPlayroomSession;
  readonly pool: CompanionPool;
  readonly session: SessionController;
  readonly inputDirector: InputDirector;
  readonly xrInteractions: XrInteractionController;
  readonly brainEventRouter: BrainEventRouter;
  readonly cozyBreakTimer: CozyBreakTimer;
  readonly grownUpPrefs: GrownUpPrefs;
  readonly desktopRightHand: DesktopPerchHandRig;
  readonly desktopLeftHand: DesktopPerchHandRig;
  readonly arRightPerchRing: THREE.Mesh;
  readonly arLeftPerchRing: THREE.Mesh;
  readonly playerHeadWorld: THREE.Vector3;
  readonly nestPos: { x: number; y: number; z: number };

  readonly isDesktopRightHandOffered: () => boolean;
  readonly isDesktopLeftHandOffered: () => boolean;
  readonly isWinterSeasonActive: () => boolean;
  readonly triggerFrostEdgeSplash: () => void;
  readonly showBondToast: (msg: string, durationMs?: number, opts?: CelebrationToastOptions) => void;
  readonly updateHintForState: () => void;
  readonly updateTabletHint: () => void;
}

export class PlayroomLoop {
  public tugFloorIdleTimer = 0;

  private readonly frameTimer = new THREE.Timer();
  private lastBoutShimmerMs = 0;
  private lastReadoutKey = '';

  // Pre-allocated zero-GC scratch containers
  private readonly raycaster = new THREE.Raycaster();
  private readonly cameraArCenterNdc = new THREE.Vector2(0, 0);
  private readonly scratchHits: THREE.Intersection[] = [];
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchDir = new THREE.Vector3();
  private readonly scratchMouth = new THREE.Vector3();
  private readonly scratchTalon = new THREE.Vector3();
  private readonly scratchReticle = new THREE.Vector3();
  private readonly scratchTugMouth = new THREE.Vector3();
  private readonly scratchTugBuddyMouth = new THREE.Vector3();
  private readonly scratchHeadBubblePos = new THREE.Vector3();
  private readonly scratchOffscreenHead = new THREE.Vector3();
  private readonly scratchCamPos = new THREE.Vector3();
  private readonly scratchCamFwd = new THREE.Vector3();
  private readonly scratchCamRight = new THREE.Vector3();
  private readonly scratchCamUp = new THREE.Vector3();
  private readonly frameInputsBySpecies: Record<SpeciesId, BrainFrameInputs> = {
    rex_baby: createBrainFrameInputs(),
    ptero_mini: createBrainFrameInputs(),
    trike_baby: createBrainFrameInputs(),
    brachio_baby: createBrainFrameInputs(),
  };
  private hasPendingPerchFromLoop = false;
  private pendingPerchSpecies: SpeciesId | null = null;
  private pendingPerchLeft: HandPerchStimulus | null = null;
  private pendingPerchRight: HandPerchStimulus | null = null;
  private readonly scratchHeldToyTarget = { x: 0, y: 0, z: 0 };
  private readonly scratchBomberTarget = { x: 0, z: 0 };
  private readonly scratchNestVisibilityInput: NestVisibilityInput = {
    hidingForRoomScan: false,
    arNestPlaced: false,
    tabletPlacingNest: false,
    isArActive: false,
    isCameraArActive: false,
    questAwaitingInitialPlacement: false,
  };
  private readonly scratchQuestFloorSnapInput: QuestInitialFloorSnapInput = {
    isArActive: false,
    isHandheldAr: false,
    arNestPlaced: false,
    questFloorSnapped: false,
    hasQuestNativeFloor: false,
    currentNestY: 0,
    playAreaFloorY: 0,
  };
  private readonly scratchScanPanelSummary: Parameters<RoomScanPanel3D['update']>[3] = {
    mode: 'quest_native',
    obstacleCount: 0,
    hopSurfaceCount: 0,
    roostCount: 0,
    isQuestNative: true,
    canSaveFallback: false,
  };
  private readonly scratchPhase3Result: {
    leadSnap: BrainSnapshot | null;
    ballCarrierActor: DinoActor | null;
    pteroTalonActor: DinoActor | null;
  } = {
    leadSnap: null,
    ballCarrierActor: null,
    pteroTalonActor: null,
  };
  private readonly scratchDesireOpts: { speciesId: SpeciesId; bondLevel: number } = {
    speciesId: 'rex_baby',
    bondLevel: 1,
  };
  private readonly scratchRoomActionAvail = {
    hasCouch: false,
    hasHighRoost: false,
    hasWallCling: false,
  };
  private readonly scratchMicroBadgeInput: {
    hatched: boolean;
    state: string;
    mood: PetMood;
    thoughtBubble: ThoughtBubbleKind | null;
    thoughtBubbleSource: ThoughtBubbleSource | null;
    tummyFullness01: number;
  } = {
    hatched: false,
    state: 'IDLE',
    mood: 'playful',
    thoughtBubble: null,
    thoughtBubbleSource: null,
    tummyFullness01: 0,
  };
  private readonly scratchOffscreenCharmInput: {
    hatched: boolean;
    state: string;
    mood: PetMood;
    carryingBall: boolean;
    carryingTreasure: boolean;
    isFlying: boolean;
    roostLabel: string | null;
    isWallClinging: boolean;
    thoughtBubble: ThoughtBubbleKind | null;
    thoughtBubbleSource: ThoughtBubbleSource | null;
  } = {
    hatched: false,
    state: 'IDLE',
    mood: 'playful',
    carryingBall: false,
    carryingTreasure: false,
    isFlying: false,
    roostLabel: null,
    isWallClinging: false,
    thoughtBubble: null,
    thoughtBubbleSource: null,
  };

  private readonly tabletPerchStim: HandPerchStimulus = {
    side: 'right',
    offered: true,
    x: 0,
    y: 0,
    z: 0,
    facingYaw: 0,
    handSpeed: 0,
    handVelY: 0,
  };
  private readonly desktopRightPerchStim: HandPerchStimulus = {
    side: 'right',
    offered: true,
    x: 0,
    y: 0,
    z: 0,
    facingYaw: 0,
    handSpeed: 0,
    handVelY: 0,
  };
  private readonly desktopLeftPerchStim: HandPerchStimulus = {
    side: 'left',
    offered: true,
    x: 0,
    y: 0,
    z: 0,
    facingYaw: 0,
    handSpeed: 0,
    handVelY: 0,
  };

  private readonly snowDinoCollidersPool: DinoColliderInfo[] = ALL_SPECIES_IDS.map((sid) => ({
    speciesId: sid,
    x: 0,
    y: 0,
    z: 0,
    scale: 1,
    isFlying: false,
    hatched: false,
  }));
  private readonly snowActiveColliders: DinoColliderInfo[] = [];

  private readonly offscreenTargetsPool: OffscreenDinoTarget[] = ALL_SPECIES_IDS.map((sid) => ({
    speciesId: sid,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    hatched: false,
    nickname: null,
    charmEmoji: null,
    lively: false,
    suppressed: false,
  }));
  private readonly offscreenActiveTargets: OffscreenDinoTarget[] = [];
  private readonly offscreenCamBasis: CameraBasis = {
    pos: { x: 0, y: 0, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    right: { x: 1, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    tanHalfFovX: 0.72,
    tanHalfFovY: 0.48,
  };
  private readonly offscreenViewport: ViewportSafeInsets = {
    width: 1280,
    height: 720,
    top: 86,
    bottom: 108,
    left: 48,
    right: 48,
  };

  private readonly menuShowcaseSnap: BrainSnapshot = {
    state: 'IDLE',
    clip: 'idle',
    clipNonce: 0,
    mood: 'playful',
    x: 0,
    y: 0,
    z: 0,
    yaw: 0.24,
    pitch: 0,
    roll: 0,
    scale: 1,
    eggTapProgress: 0,
    carryingBall: false,
    carryingTugRope: false,
    tugTension01: 0,
    tugLift01: 0,
    carryingTreasure: false,
    carryingSnowballInTalons: false,
    snoutSnowVisible: false,
    hornSnowVisible: false,
    neckSnowVisible: false,
    stackedRingsCount: 0,
    currentSurfaceId: null,
    airborneHeight: 0,
    isFlying: false,
    isHandPerched: false,
    perchedHandSide: null,
    roostLabel: null,
    isWallClinging: false,
    wallNormalX: 0,
    wallNormalZ: 1,
    groomZone: null,
    hoopCombo: 0,
    isUnderTable: false,
    underTableCrouch: 0,
    overheadCeilingY: null,
    hideoutLabel: null,
    thoughtBubble: null,
    thoughtBubbleIsGolden: false,
    thoughtBubbleSource: null,
    activeDesireCategory: null,
    pendingMilestone: null,
    moodIntensity: 0.72,
    tummyFullness01: 0,
    boutProgress01: 0,
    waitingForHeldTreat: false,
    awaitingHighFive: false,
    carryingGiftKind: null,
    quirk: null,
    hasReunionSpark: false,
    isSlowChewing: false,
    eatingTreatType: null,
    eatingTreatId: null,
    eatingBiteStage: 0,
    eatingGulping: false,
    fullTummyDeclineActive: false,
    menuAnticipationActive: false,
    activeTrick: null,
    activeSurprise: null,
    sneezeInhaling: false,
    snowReactKind: null,
    snowReactPhase: 0,
    snowmanSmashPhase: null,
    xylophoneNoteNonce: 0,
    bandBeatNonce: 0,
    slowPetCalm01: 0,
    buddyFarewellProgress01: 0,
    lookAtPlayer: true,
    lookAtWorldPoint: null,
  };

  constructor(private readonly host: PlayroomLoopHost) {
    if (typeof document !== 'undefined') {
      this.frameTimer.connect(document);
    }
  }

  public start(): void {
    this.host.renderer.setAnimationLoop(this.onAnimationFrame);
  }

  public stop(): void {
    this.host.renderer.setAnimationLoop(null);
  }

  public dispose(): void {
    this.stop();
    this.frameTimer.disconnect();
  }

  public resetTugIdleTimer(): void {
    this.tugFloorIdleTimer = 0;
  }

  private readonly onAnimationFrame = (_time: number, xrFrame?: XRFrame): void => {
    this.frameTimer.update();
    this.stepFrame(this.frameTimer.getDelta(), xrFrame);
  };

  public stepFrame(rawDt: number, xrFrame?: XRFrame): void {
    const dt = Number.isFinite(rawDt) ? Math.max(0, Math.min(rawDt, 0.05)) : 0;
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;

    // Spatial audio listener pose
    host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    host.audio.setListenerPose(
      scratchCamPos.x,
      scratchCamPos.y,
      scratchCamPos.z,
      scratchCamFwd.x,
      scratchCamFwd.y,
      scratchCamFwd.z,
      scratchCamRight.x,
      scratchCamRight.y,
      scratchCamRight.z,
    );

    // Phase 1: Session / XR Pose, Spatial Ingest, Perch Offers (returns true if Showcase rendered & finished)
    if (this.stepPhase1SessionAndPose(dt, xrFrame)) {
      return;
    }

    // Phase 2: Soap Bubbles, Multi-Dino Playdate Director & GimmickCoordinator Arbitration
    const currentHeldItem = host.xrInteractions.getHeldItem();
    this.stepPhase2BubblesPlaydateAndGimmicks(dt);

    // Phase 3: Companion Brains, Events, Actors, ThoughtBubbles & Nest Rim Ferns
    const vis = this.scratchNestVisibilityInput;
    vis.hidingForRoomScan =
      host.session.tabletLockingFloorForScan ||
      host.session.tabletScanningRoom ||
      host.session.questScanningRoom;
    vis.arNestPlaced = host.session.arNestPlaced;
    vis.tabletPlacingNest = host.session.tabletPlacingNest;
    vis.isArActive = host.session.isArActive;
    vis.isCameraArActive = host.session.isCameraArActive;
    vis.questAwaitingInitialPlacement =
      host.session.isArActive &&
      !host.session.isHandheldAr &&
      host.session.questNeedsInitialPlacement &&
      !host.session.arNestPlaced;
    const hidingNestAndDinos = shouldHideNestBeforeInitialPlacement(vis);

    const phase3 = this.stepPhase3Companions(dt, currentHeldItem, hidingNestAndDinos);
    const leadSnap = phase3.leadSnap ?? host.pool.brain.getSnapshot(host.roomWorld.playArea);
    const ballCarrierActor = phase3.ballCarrierActor ?? host.pool.actor;
    const pteroTalonActor = phase3.pteroTalonActor ?? host.pool.actor;

    // Phase 4: Toys, Tug-of-War, Band Jam 120 BPM Sequencer, Mouth Anchors & Winter Snowballs
    this.stepPhase4ToysAndWinter(dt, currentHeldItem, ballCarrierActor, pteroTalonActor);

    // Phase 5: QuickRing, Particles, CozyBreakTimer, HUD Sync & Offscreen Indicators
    this.stepPhase5HudAndOffscreen(dt, leadSnap, currentHeldItem, hidingNestAndDinos);

    // Phase 6: Adaptive Shadow Frustum, 3D Living Room / Record Player & Render
    this.stepPhase6LightingAndRender(dt);
  }

  // ---- Phase 1: Session / XR / Camera / Showcase / Desktop Pose ----

  private stepPhase1SessionAndPose(dt: number, xrFrame?: XRFrame): boolean {
    const { host, scratchReticle, scratchHits } = this;
    this.hasPendingPerchFromLoop = false;
    this.pendingPerchSpecies = null;
    this.pendingPerchLeft = null;
    this.pendingPerchRight = null;
    const {
      session,
      pool,
      roomWorld,
      renderer,
      camera,
      controls,
      lightingRig,
      eggNest,
      quickRing,
      handheldHud,
    } = host;
    const brain = pool.brain;
    const dinoActor = pool.actor;

    if (session.isArActive && xrFrame) {
      const xrLight = host.xrLightEstimator.update(xrFrame, dt);
      if (xrLight) {
        lightingRig.setTargetLighting(xrLight, false);
      }
      lightingRig.setSphericalHarmonics(host.xrLightEstimator.getSphericalHarmonics());
      const refSpace = renderer.xr.getReferenceSpace();
      renderer.xr.getCamera().getWorldPosition(host.playerHeadWorld);
      if (refSpace) {
        if (session.isHandheldAr) {
          this.stepHandheldArFrame(xrFrame, refSpace);
        } else {
          this.stepQuestArFrame(xrFrame, refSpace, dt);
        }
      }
      return false;
    }

    if (session.isCameraArActive) {
      host.cameraAr.updateCamera(camera, dt);
      const camLight = host.cameraAr.sampleRoomLighting(camera, dt);
      if (camLight) {
        lightingRig.setTargetLighting(camLight, false);
      }
      camera.getWorldPosition(host.playerHeadWorld);
      roomWorld.syncFloorHitPlaneCenter(host.playerHeadWorld.x, host.playerHeadWorld.z);

      if (session.tabletPlacingNest) {
        this.raycaster.setFromCamera(this.cameraArCenterNdc, camera);
        scratchHits.length = 0;
        this.raycaster.intersectObject(roomWorld.floorHitPlane, false, scratchHits);
        const pt = host.inputDirector.resolveTabletFloorPoint(
          scratchHits,
          scratchReticle,
          3.2,
          this.raycaster.ray.direction,
        );
        const dx = pt.x - host.playerHeadWorld.x;
        const dz = pt.z - host.playerHeadWorld.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.65 && dist > 1e-4) {
          pt.x = host.playerHeadWorld.x + (dx / dist) * 0.65;
          pt.z = host.playerHeadWorld.z + (dz / dist) * 0.65;
        }
        roomWorld.setManualReticlePosition(pt.x, 0.004, pt.z, true);
        handheldHud.setPlacementMode(true, true);
      } else {
        roomWorld.setManualReticlePosition(0, 0, 0, false);
      }

      this.syncScreenPerchOffer(!session.tabletPlacingNest, true);
      host.arLeftPerchRing.visible = false;
      host.desktopRightHand.group.visible = false;
      host.desktopLeftHand.group.visible = false;
      quickRing.setTargetPose(false);
      return false;
    }

    if (session.isPhotoPlayroomActive) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      host.photoPlayroom.updateCamera(camera, vw, vh);
      camera.getWorldPosition(host.playerHeadWorld);
      this.syncScreenPerchOffer(!session.tabletPlacingNest, true);
      host.arLeftPerchRing.visible = false;
      host.desktopRightHand.group.visible = false;
      host.desktopLeftHand.group.visible = false;
      quickRing.setTargetPose(false);
      return false;
    }

    if (session.menuShowcaseActive) {
      controls.update();
      camera.getWorldPosition(host.playerHeadWorld);
      host.desktopRightHand.group.visible = false;
      host.desktopLeftHand.group.visible = false;
      host.arRightPerchRing.visible = false;
      host.arLeftPerchRing.visible = false;
      quickRing.setTargetPose(false);

      if (session.showcaseEmoteTimer > 0) {
        session.showcaseEmoteTimer = Math.max(0, session.showcaseEmoteTimer - dt);
        if (session.showcaseEmoteTimer === 0) {
          session.showcaseEmoteClip = 'idle';
        }
      } else {
        session.showcaseAutoEmoteTimer -= dt;
        if (session.showcaseAutoEmoteTimer <= 0) {
          session.showcaseAutoEmoteTimer = 4.6 + Math.random() * 2.2;
          const sid = pool.roster.activeSpeciesId;
          session.showcaseEmoteClip =
            sid === 'trike_baby' ? 'spar_paw' : Math.random() < 0.55 ? 'curious_tilt' : 'happy_hop';
          session.showcaseEmoteTimer = session.showcaseEmoteClip === 'happy_hop' ? 0.95 : 1.25;
          session.showcaseClipNonce += 1;
        }
      }

      const isPteroHover =
        pool.roster.activeSpeciesId === 'ptero_mini' && session.showcaseEmoteClip === 'fly_flap';
      if (isPteroHover) {
        session.showcaseHoverPhase = Math.min(1, session.showcaseHoverPhase + dt * 3.8);
      } else {
        session.showcaseHoverPhase = Math.max(0, session.showcaseHoverPhase - dt * 3.2);
      }
      const hoverLift =
        session.showcaseHoverPhase > 0.001
          ? Math.sin(session.showcaseHoverPhase * Math.PI * 0.5) *
            (0.16 + Math.sin(performance.now() * 0.01) * 0.025)
          : 0;

      const snap = this.menuShowcaseSnap;
      snap.clip = session.showcaseEmoteClip;
      snap.clipNonce = session.showcaseClipNonce;
      snap.x = 0;
      snap.y = host.nestPos.y + hoverLift;
      snap.z = 0;
      snap.yaw = 0.22;
      snap.pitch = isPteroHover ? -0.1 : 0;
      snap.roll = 0;
      snap.scale = getPetScale(brain.profile);
      snap.airborneHeight = hoverLift;
      snap.isFlying = isPteroHover;
      snap.lookAtPlayer = true;

      pool.syncBondVisuals();
      const show3dShowcase =
        roomWorld.mockRoomGroup.visible &&
        !session.isArActive &&
        !session.isCameraArActive &&
        !session.isPhotoPlayroomActive;
      host.livingRoomActor.root.visible = show3dShowcase;
      const winter = host.isWinterSeasonActive();
      if (show3dShowcase) {
        lightingRig.setQualityTier('living_room');
        lightingRig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);
        void host.livingRoomActor.ensureLoaded();
        host.livingRoomActor.setEarnedDailyStampCount(brain.profile.bondV3?.stampsToday?.length ?? 0);
        host.livingRoomController.step(dt, winter);
        const roomFrame = host.livingRoomActor.update(
          dt,
          performance.now() * 0.001,
          host.livingRoomController,
          winter,
        );
        host.desktopBg.copy(roomFrame.bgColor);
        if (host.scene.environment !== host.warmRoomEnvTex) host.scene.environment = host.warmRoomEnvTex;
        host.scene.environmentIntensity = roomFrame.envIntensity;
        host.scene.environmentRotation.set(0, 0, 0);
      } else {
        lightingRig.setFixedShadowFrustum(null);
        if (session.isPhotoPlayroomActive || session.desktopPhotoBackdropActive) {
          lightingRig.setQualityTier('high');
        }
        if (host.scene.environment !== host.arEnvTex) host.scene.environment = host.arEnvTex;
        host.scene.environmentIntensity = 0.44;
        host.scene.environmentRotation.set(0, lightingRig.getKeyLightAzimuthRad(), 0);
      }
      eggNest.update(dt);
      dinoActor.update(dt, snap, host.playerHeadWorld);
      host.particles.update(dt);
      lightingRig.update(dt, 0, host.nestPos.y, 0, 0.85);
      if (roomWorld.shadowCatcherGroup.visible) {
        const shStyle = lightingRig.getShadowCatcherStyle();
        roomWorld.setShadowCatcherStyle(shStyle.tintHex, shStyle.opacity);
        roomWorld.syncShadowCatcherCenter(0, host.nestPos.y, 0);
      }
      host.offscreenBubbleHud.hideAll();
      host.offscreenBubble3D.hideAll();
      renderer.render(host.scene, camera);
      return true;
    }

    // Desktop Preview / Touch 3D Living Room
    if (session.desktopPhotoBackdropActive) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      host.photoPlayroom.updateCamera(camera, vw, vh);
    } else {
      controls.update();
    }
    camera.getWorldPosition(host.playerHeadWorld);
    const canPerchDesktop = getSpeciesConfig(brain.profile.speciesId).canPerchOnHand;
    if (
      session.tabletOverlayActive &&
      canPerchDesktop &&
      session.tabletScreenPerchOffered &&
      brain.isHatchedAndReady()
    ) {
      this.syncScreenPerchOffer(true, true);
      host.desktopRightHand.group.visible = false;
      host.desktopLeftHand.group.visible = false;
    } else {
      host.arRightPerchRing.visible = false;
      let rightOffer: HandPerchStimulus | null = null;
      if (canPerchDesktop && host.isDesktopRightHandOffered()) {
        const rp = this.desktopRightPerchStim;
        const pos = host.desktopRightHand.group.position;
        rp.x = pos.x;
        rp.y = pos.y;
        rp.z = pos.z;
        rp.facingYaw = Math.atan2(host.playerHeadWorld.x - pos.x, host.playerHeadWorld.z - pos.z);
        rightOffer = rp;
      }
      let leftOffer: HandPerchStimulus | null = null;
      if (canPerchDesktop && host.isDesktopLeftHandOffered()) {
        const lp = this.desktopLeftPerchStim;
        const pos = host.desktopLeftHand.group.position;
        lp.x = pos.x;
        lp.y = pos.y;
        lp.z = pos.z;
        lp.facingYaw = Math.atan2(host.playerHeadWorld.x - pos.x, host.playerHeadWorld.z - pos.z);
        leftOffer = lp;
      }
      host.desktopRightHand.group.visible = Boolean(rightOffer);
      host.desktopRightHand.halo.visible = Boolean(
        rightOffer && !(brain.perchedOnHand && brain.perchedHandSide === 'right'),
      );
      host.desktopLeftHand.group.visible = Boolean(leftOffer);
      host.desktopLeftHand.halo.visible = Boolean(
        leftOffer && !(brain.perchedOnHand && brain.perchedHandSide === 'left'),
      );
      this.hasPendingPerchFromLoop = true;
      this.pendingPerchSpecies = brain.profile.speciesId;
      this.pendingPerchLeft = leftOffer;
      this.pendingPerchRight = rightOffer;
    }
    return false;
  }

  private syncScreenPerchOffer(allowedByPlacement: boolean, pulseRing: boolean): void {
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp, tabletPerchStim } = this;
    const brain = host.pool.brain;
    const canPerch = getSpeciesConfig(brain.profile.speciesId).canPerchOnHand;
    if (
      canPerch &&
      host.session.tabletScreenPerchOffered &&
      allowedByPlacement &&
      brain.isHatchedAndReady()
    ) {
      host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const perchPose = computeScreenPerchPose(scratchCamPos, scratchCamFwd, scratchCamUp, host.nestPos.y);
      tabletPerchStim.x = perchPose.x;
      tabletPerchStim.y = perchPose.y;
      tabletPerchStim.z = perchPose.z;
      tabletPerchStim.facingYaw = perchPose.facingYaw;
      this.hasPendingPerchFromLoop = true;
      this.pendingPerchSpecies = brain.profile.speciesId;
      this.pendingPerchLeft = null;
      this.pendingPerchRight = tabletPerchStim;
      host.arRightPerchRing.visible = !brain.perchedOnHand;
      if (host.arRightPerchRing.visible) {
        host.arRightPerchRing.position.set(perchPose.x, perchPose.y + 0.005, perchPose.z);
        if (pulseRing) {
          host.arRightPerchRing.scale.setScalar(1.0 + Math.sin(performance.now() * 0.0068) * 0.09);
        }
      }
    } else {
      this.hasPendingPerchFromLoop = true;
      this.pendingPerchSpecies = brain.profile.speciesId;
      this.pendingPerchLeft = null;
      this.pendingPerchRight = null;
      host.arRightPerchRing.visible = false;
    }
  }

  private stepHandheldArFrame(xrFrame: XRFrame, refSpace: XRReferenceSpace): void {
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp, scratchReticle } = this;
    const { session, pool, roomWorld, renderer, handheldHud, quickRing } = host;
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
      if (fbW !== session.lastXrFbWidth || fbH !== session.lastXrFbHeight) {
        session.lastXrFbWidth = fbW;
        session.lastXrFbHeight = fbH;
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
      const winW =
        handheldHud.overlayRoot.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
      const winH =
        handheldHud.overlayRoot.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
      const mismatchNow = Math.abs(winW - winH) > 60 && Math.abs(fbW - fbH) > 60 && winW > winH !== fbW > fbH;
      if (mismatchNow !== session.xrOrientationMismatch) {
        session.xrOrientationMismatch = mismatchNow;
        host.updateTabletHint();
      }
    }

    roomWorld.syncFloorHitPlaneCenter(host.playerHeadWorld.x, host.playerHeadWorld.z);
    if (session.arNestPlaced || session.tabletScanningRoom) {
      session.syncNestFromXrAnchor(xrFrame, refSpace);
    }
    if (session.tabletScanningRoom) {
      roomWorld.updateHandheldSpatialData(
        xrFrame,
        refSpace,
        undefined,
        undefined,
        host.nestPos.x,
        host.nestPos.z,
        false,
        true,
      );
      const stats = roomWorld.getHandheldScanStats();
      const scanText = stats.hasData
        ? `Found ${stats.obstacleCount} obstacles • ${stats.hopSurfaceCount} hop spots • ${stats.floorTileCount} floor tiles`
        : 'Floor locked! Slowly pan around couches, tables & walls…';
      handheldHud.setRoomScanPhase(true, scanText);
      roomWorld.clearSavedRoomPreview();
      roomWorld.updateArHitTest(xrFrame, refSpace, false);
    } else {
      if (!session.tabletPlacingNest) {
        roomWorld.updateHandheldSpatialData(
          xrFrame,
          refSpace,
          brain.x,
          brain.z,
          host.nestPos.x,
          host.nestPos.z,
          false,
          false,
          session.fillSpatialExcludes(pool.roster.activeSpeciesId),
        );
        roomWorld.clearSavedRoomPreview();
      }
      const reticleLocked = roomWorld.updateArHitTest(xrFrame, refSpace, session.tabletPlacingNest);
      if (session.tabletPlacingNest) {
        const placeVariant = session.tabletLockingFloorForScan
          ? 'lock_floor_for_scan'
          : session.savedRoomScan && !session.savedRoomAppliedInSession
            ? 'align_saved_room'
            : 'place';
        handheldHud.setPlacementMode(true, reticleLocked, placeVariant);

        if (placeVariant === 'align_saved_room' && session.savedRoomScan) {
          session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
          const camYaw =
            Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
              ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
              : 0;
          if (reticleLocked && roomWorld.getReticlePosition(scratchReticle)) {
            roomWorld.updateSavedRoomPreview(
              session.savedRoomScan,
              scratchReticle.x,
              scratchReticle.y,
              scratchReticle.z,
              camYaw,
            );
          } else {
            const previewSpot = computeForwardFloorSpot(scratchCamPos, scratchCamFwd, 0, 1.25);
            roomWorld.updateSavedRoomPreview(
              session.savedRoomScan,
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
    this.syncScreenPerchOffer(!session.tabletScanningRoom && !session.tabletPlacingNest, false);
    host.arLeftPerchRing.visible = false;
    quickRing.setTargetPose(false);
  }

  private stepQuestArFrame(xrFrame: XRFrame, refSpace: XRReferenceSpace, dt: number): void {
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;
    const { session, pool, roomWorld, eggNest, roomScanPanel3D } = host;
    const brain = pool.brain;

    session.questSessionElapsed += dt;
    const questDinoExcludes = session.fillSpatialExcludes();
    roomWorld.updateArSpatialData(xrFrame, refSpace, questDinoExcludes, brain.x, brain.z);
    if (session.questNeedsInitialPlacement && !session.questScanningRoom && !session.arNestPlaced) {
      session.placeQuestNestOnceInFront();
    } else if (!session.questFloorSnapped) {
      const snapIn = this.scratchQuestFloorSnapInput;
      snapIn.isArActive = session.isArActive;
      snapIn.isHandheldAr = session.isHandheldAr;
      snapIn.arNestPlaced = session.arNestPlaced;
      snapIn.questFloorSnapped = session.questFloorSnapped;
      snapIn.hasQuestNativeFloor = roomWorld.hasQuestNativeFloorPlane();
      snapIn.currentNestY = host.nestPos.y;
      snapIn.playAreaFloorY = roomWorld.playArea.floorY;
      if (shouldSnapQuestInitialFloor(snapIn)) {
        session.questFloorSnapped = true;
        host.nestPos.y = roomWorld.playArea.floorY;
        eggNest.setPosition(host.nestPos.x, host.nestPos.y, host.nestPos.z);
        roomWorld.syncShadowCatcherCenter(host.nestPos.x, host.nestPos.y, host.nestPos.z);
        for (let i = 0; i < pool.activeSlots.length; i++) {
          pool.activeSlots[i].brain.updateNestAnchor(host.nestPos.x, host.nestPos.y, host.nestPos.z);
        }
        roomWorld.scheduleNestAnchor(host.nestPos.x, host.nestPos.y, host.nestPos.z);
      } else if (session.arNestPlaced && snapIn.hasQuestNativeFloor) {
        session.questFloorSnapped = true;
      }
    }
    if (session.arNestPlaced) {
      session.syncNestFromXrAnchor(xrFrame, refSpace);
    }
    const hasQuestNative = roomWorld.hasQuestNativeSpatialData();

    if (!hasQuestNative) {
      if (
        !session.questScanningRoom &&
        !session.questFallbackAutoLoaded &&
        session.savedRoomScan &&
        session.questSessionElapsed >= 1.1
      ) {
        session.questFallbackAutoLoaded = true;
        session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
        const qYaw =
          Math.hypot(scratchCamFwd.x, scratchCamFwd.z) > 1e-3
            ? Math.atan2(scratchCamFwd.x, scratchCamFwd.z)
            : 0;
        roomWorld.importLocalRoomScan(
          session.savedRoomScan,
          host.nestPos.x,
          host.nestPos.y,
          host.nestPos.z,
          qYaw,
        );
      }
      roomWorld.updateHandheldSpatialData(
        xrFrame,
        refSpace,
        session.questScanningRoom ? undefined : brain.x,
        session.questScanningRoom ? undefined : brain.z,
        host.nestPos.x,
        host.nestPos.z,
        false,
        session.questScanningRoom,
        session.questScanningRoom ? undefined : questDinoExcludes,
      );
    }

    if (session.questScanningRoom) {
      session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const summary = roomWorld.getSpatialScanSummary();
      const panelSummary = this.scratchScanPanelSummary;
      panelSummary.mode = summary.mode;
      panelSummary.obstacleCount = summary.obstacleCount;
      panelSummary.hopSurfaceCount = summary.hopSurfaceCount;
      panelSummary.roostCount = summary.roostCount;
      panelSummary.isQuestNative = summary.isQuestNative;
      panelSummary.canSaveFallback = !summary.isQuestNative && summary.hasData;
      roomScanPanel3D.update(dt, host.playerHeadWorld, scratchCamFwd, panelSummary);
    }

    roomWorld.updateArHitTest(
      xrFrame,
      refSpace,
      !session.questScanningRoom &&
        !session.arNestPlaced &&
        !session.questNeedsInitialPlacement &&
        brain.state === 'EGG_IDLE',
    );
    host.xrInteractions.processFrame(xrFrame, refSpace, dt);
  }

  // ---- Phase 2: Soap Bubbles, Playdate Director & GimmickCoordinator ----

  private stepPhase2BubblesPlaydateAndGimmicks(dt: number): void {
    const { host, scratchPos } = this;
    const { toySims, bubbleRenderer, roomWorld, particles, playdateDirector, gimmicks, pool } = host;

    toySims.stepBubbles(dt, roomWorld.playArea);
    const ambientPops = toySims.bubbles.drainPopEvents();
    for (let i = 0; i < ambientPops.length; i++) {
      const pop = ambientPops[i];
      if (!pop.byPlayer && !pop.bySpecies) {
        scratchPos.set(pop.x, pop.y, pop.z);
        particles.burstSparkles(scratchPos, BUBBLE_RAINBOW_COLORS, 5);
      }
    }
    bubbleRenderer.sync(dt, toySims.bubbles.getSlots());

    if (pool.activeMembers.length > 1) {
      const pdEvent = playdateDirector.step(dt, pool.activeMembers, roomWorld.playArea);
      if (pdEvent) {
        switch (pdEvent.type) {
          case 'buddy_flyby':
            host.showBondToast('🦅 Low Flyby! Chasing Pterodactyl’s shadow!', 2100, {
              tone: 'action',
              iconText: '🦅 🐾 ✨',
            });
            break;
          case 'buddy_sky_boop':
            host.showBondToast('🦒🦅 Sky-High Nose Boop incoming!', 1900, {
              tone: 'action',
              iconText: '🦒 🦅 ✨',
            });
            break;
          case 'gather_pose_wave':
            host.showBondToast('📸 Everyone’s ready! Say rawr!!', 2200, {
              tone: 'celebration',
              iconText: '📸 🐾 ✨',
            });
            break;
          case 'buddy_greet':
          case 'buddy_tag':
          case 'buddy_spar':
          case 'buddy_cheer':
          case 'buddy_parade':
          case 'buddy_yawn':
          case 'buddy_sneeze_startle':
          case 'buddy_highfive':
          case 'buddy_pass':
          case 'buddy_cuddle_join':
          case 'buddy_band_started':
          case 'gather_pose_started':
          case 'chorus_started':
          case 'herd_tier_up':
            break;
        }
      }
    }

    const frameGimmickCtx = pool.getGimmickCtx();
    gimmicks.step(dt, frameGimmickCtx);
  }

  // ---- Phase 3: Companion Brains, Events, Actors & ThoughtBubbles ----

  private stepPhase3Companions(
    dt: number,
    currentHeldItem: HeldItem,
    hidingNestAndDinos: boolean,
  ): {
    leadSnap: BrainSnapshot | null;
    ballCarrierActor: DinoActor | null;
    pteroTalonActor: DinoActor | null;
  } {
    const { host, scratchPos, scratchHeadBubblePos, scratchHeldToyTarget, scratchBomberTarget } = this;
    const { pool, gimmicks, toys, toySims, playdateDirector, roomWorld, eggNest, particles, xrInput } = host;
    const activeSlots = pool.activeSlots;
    const activeMembers = pool.activeMembers;
    const winter = host.isWinterSeasonActive();
    const playdateActive = pool.isPlaydateActive();

    const thermalStim = gimmicks.canEmitStimulus('thermal') ? toys.getThermalStimulus() : null;
    const hoopStims = gimmicks.canEmitStimulus('sky_hoops') ? toys.getHoopStimuli() : EMPTY_HOOP_STIMS;
    const treasureStim = gimmicks.canEmitStimulus('amber_treasure') ? toys.getTreasureStimulus() : null;
    const ballStim = gimmicks.canEmitStimulus('fetch_ball') ? toys.getBallStimulus() : null;
    const fireflyStim = gimmicks.canEmitStimulus('firefly') ? toys.getFireflyStimulus() : null;
    const melonStim = gimmicks.canEmitStimulus('melon_bowling') ? toys.getMelonStimulus() : null;
    const flowerRingStim = gimmicks.canEmitStimulus('flower_ring') ? toys.getFlowerRingStimulus() : null;
    const tugRopeStim = gimmicks.canEmitStimulus('tug_rope') ? toys.getTugRopeStimulus() : null;
    const xyloStim = gimmicks.canEmitStimulus('xylophone') ? toys.getXylophoneStimulus() : null;
    const ballChaserId =
      ballStim && ballStim.active
        ? playdateDirector.pickBallChaser(activeMembers, ballStim.x, ballStim.z, pool.roster.activeSpeciesId)
        : null;
    if (!ballStim || !ballStim.active) {
      playdateDirector.clearBallClaim();
    }

    let heldToyTarget: { x: number; y: number; z: number } | null = null;
    if (
      currentHeldItem &&
      (currentHeldItem.kind === 'ball' ||
        currentHeldItem.kind === 'amber' ||
        currentHeldItem.kind === 'melon' ||
        currentHeldItem.kind === 'flower_ring' ||
        currentHeldItem.kind === 'tug_rope' ||
        currentHeldItem.kind === 'snowball')
    ) {
      const activeHeldHand = currentHeldItem.side === 'left' ? xrInput.left.snapshot : xrInput.right.snapshot;
      if (activeHeldHand.tracked) {
        scratchHeldToyTarget.x = activeHeldHand.tipPos.x;
        scratchHeldToyTarget.y = activeHeldHand.tipPos.y;
        scratchHeldToyTarget.z = activeHeldHand.tipPos.z;
        heldToyTarget = scratchHeldToyTarget;
      }
    }

    const nowBoutMs = performance.now();

    let ballCarrierActor: DinoActor = pool.actor;
    let pteroTalonActor: DinoActor = pool.actor;
    let leadSnap: BrainSnapshot | null = null;

    eggNest.root.visible = !hidingNestAndDinos;
    let maxNestBondLevel = pool.brain.profile.bondLevel;
    for (let i = 0; i < activeSlots.length; i++) {
      const lv = activeSlots[i].brain.profile.bondLevel;
      if (lv > maxNestBondLevel) maxNestBondLevel = lv;
    }
    roomWorld.syncNestZone(
      host.nestPos.x,
      host.nestPos.z,
      maxNestBondLevel,
      !hidingNestAndDinos && !host.session.menuShowcaseActive,
    );

    host.inputDirector.stepPettingStrokes(dt, nowBoutMs);

    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (hidingNestAndDinos) {
        slot.actor.root.visible = false;
        slot.thoughtBubble.update(dt, scratchHeadBubblePos, 1, null);
        continue;
      }
      const sb = slot.brain;
      const isPtero = slot.speciesId === 'ptero_mini';

      const treatStim = gimmicks.canEmitStimulusForSpecies('treat', slot.speciesId)
        ? toys.getTreatStimulusForSpecies(slot.speciesId)
        : null;
      const allowTreat = !treatStim
        ? null
        : treatStim.type === 'fish' &&
            treatStim.airborne &&
            !isPtero &&
            pool.getActiveSlotBySpecies('ptero_mini')
          ? null
          : treatStim;
      const inputs = this.frameInputsBySpecies[slot.speciesId];
      inputs.playerPos.x = host.playerHeadWorld.x;
      inputs.playerPos.z = host.playerHeadWorld.z;
      inputs.heldToyLookTarget = heldToyTarget;
      if (this.hasPendingPerchFromLoop && this.pendingPerchSpecies === slot.speciesId) {
        inputs.leftHandPerch = this.pendingPerchLeft;
        inputs.rightHandPerch = this.pendingPerchRight;
      } else {
        inputs.leftHandPerch = undefined;
        inputs.rightHandPerch = undefined;
      }
      inputs.sparOffer = undefined;
      inputs.treat = allowTreat;
      inputs.thermal = gimmicks.canEmitStimulusForSpecies('thermal', slot.speciesId) ? thermalStim : null;
      inputs.hoops = gimmicks.canEmitStimulusForSpecies('sky_hoops', slot.speciesId)
        ? hoopStims
        : EMPTY_HOOP_STIMS;
      inputs.treasure = gimmicks.canEmitStimulusForSpecies('amber_treasure', slot.speciesId)
        ? treasureStim
        : null;
      inputs.ball = ballStim && (!ballChaserId || ballChaserId === slot.speciesId) ? ballStim : null;
      inputs.firefly = fireflyStim;
      inputs.melon = gimmicks.canEmitStimulusForSpecies('melon_bowling', slot.speciesId) ? melonStim : null;
      inputs.flowerRing = gimmicks.canEmitStimulusForSpecies('flower_ring', slot.speciesId)
        ? flowerRingStim
        : null;
      inputs.tugRope = gimmicks.canEmitStimulusForSpecies('tug_rope', slot.speciesId) ? tugRopeStim : null;
      inputs.xylophone = xyloStim;

      let bubbleTarget: BubbleTarget | null = null;
      if (
        gimmicks.canEmitStimulusForSpecies('bubbles', slot.speciesId) &&
        toySims.bubbles.getActiveCount() > 0 &&
        sb.canTrackOrChaseBubble()
      ) {
        bubbleTarget = toySims.bubbles.findTargetForSpecies(
          slot.speciesId,
          sb.x,
          sb.y,
          sb.z,
          roomWorld.playArea.floorY,
        );
      } else {
        toySims.bubbles.releaseClaimsFor(slot.speciesId);
      }
      inputs.bubble = bubbleTarget;

      inputs.winterActive = winter;
      if (winter) {
        const snowAllowed = gimmicks.canEmitStimulusForSpecies('snowball', slot.speciesId);
        inputs.snowball = snowAllowed
          ? toySims.snowball.getBestSnowballForSpecies(slot.speciesId, sb.x, sb.z)
          : null;
        inputs.snowman = snowAllowed ? toySims.snowball.getSnowmanStimulus() : null;
        let bomberTarget: { x: number; z: number } | null = null;
        if (snowAllowed && isPtero && playdateActive) {
          const picked = playdateDirector.pickSnowBomberBuddyTarget(activeMembers, 'ptero_mini');
          if (picked) {
            scratchBomberTarget.x = picked.x;
            scratchBomberTarget.z = picked.z;
            bomberTarget = scratchBomberTarget;
          }
        }
        inputs.snowBomberTarget = bomberTarget;
      } else {
        inputs.snowball = null;
        inputs.snowman = null;
        inputs.snowBomberTarget = null;
      }
      inputs.playdateActive = playdateActive;

      sb.update(dt, roomWorld.playArea, inputs);

      const evs = sb.drainEvents();
      if (evs.length > 0) {
        host.brainEventRouter.dispatch(slot, evs);
      }

      const slotSnap = sb.getSnapshot(roomWorld.playArea);
      slot.lastSnapshot = slotSnap;
      slot.actor.update(dt, slotSnap, host.playerHeadWorld);

      if (
        slotSnap.boutProgress01 > 0.08 &&
        (slotSnap.state === 'PETTED' ||
          slotSnap.state === 'TICKLED' ||
          slotSnap.state === 'GROOMING_PREEN' ||
          slotSnap.state === 'NECK_HUG') &&
        nowBoutMs - this.lastBoutShimmerMs >= 280
      ) {
        this.lastBoutShimmerMs = nowBoutMs;
        slot.actor.getHeadWorldPosition(scratchPos);
        particles.burstSparkles(scratchPos, BOUT_SHIMMER_COLORS, 3);
      }

      if (
        isSparkleTrailUnlocked(sb.profile.bondLevel) &&
        (slotSnap.isFlying ||
          slotSnap.clip === 'run' ||
          slotSnap.clip === 'happy_hop' ||
          slotSnap.clip === 'jump_up' ||
          slotSnap.clip === 'happy_dance' ||
          slotSnap.clip === 'trick_spin' ||
          slotSnap.state === 'STOMP_DANCE' ||
          slotSnap.state === 'RING_TOSS_CATCH' ||
          slotSnap.state === 'SURPRISE_EMOTE') &&
        Math.random() < dt * 13
      ) {
        particles.emitStarlightTrailMote(slotSnap);
      }

      slot.actor.getHeadWorldPosition(scratchHeadBubblePos);
      slot.thoughtBubble.update(
        dt,
        scratchHeadBubblePos,
        slotSnap.scale,
        slotSnap.thoughtBubble,
        slotSnap.thoughtBubbleIsGolden,
        slot.actor.getThoughtBubbleClearanceMeters(slotSnap.scale),
        slotSnap.thoughtBubbleSource,
      );

      if (sb.carryingBall) ballCarrierActor = slot.actor;
      if (isPtero) pteroTalonActor = slot.actor;
      if (slot.speciesId === pool.roster.activeSpeciesId) {
        leadSnap = slotSnap;
      }

      const nz = roomWorld.playArea.nestZone;
      if (
        nz &&
        sb.isHatchedAndReady() &&
        !sb.isFlyingState() &&
        sb.currentSurfaceId === null &&
        slotSnap.state !== 'SLEEPING' &&
        slotSnap.state !== 'IDLE'
      ) {
        const dNest = Math.hypot(sb.x - nz.x, sb.z - nz.z);
        if (dNest >= nz.radius - 0.02 && dNest <= nz.radius + 0.14) {
          eggNest.nudgePassingFernRustle(0.32);
        }
      }
    }

    this.scratchPhase3Result.leadSnap = leadSnap ?? pool.brain.getSnapshot(roomWorld.playArea);
    this.scratchPhase3Result.ballCarrierActor = ballCarrierActor;
    this.scratchPhase3Result.pteroTalonActor = pteroTalonActor;
    return this.scratchPhase3Result;
  }

  // ---- Phase 4: Toys, Tug-of-War, Band Jam, Mouth Anchors & Winter Snowballs ----

  private stepPhase4ToysAndWinter(
    dt: number,
    currentHeldItem: HeldItem,
    ballCarrierActor: DinoActor,
    pteroTalonActor: DinoActor,
  ): void {
    const {
      host,
      scratchPos,
      scratchDir,
      scratchMouth,
      scratchTalon,
      scratchTugMouth,
      scratchTugBuddyMouth,
    } = this;
    const {
      pool,
      eggNest,
      toys,
      roomWorld,
      gimmicks,
      playdateDirector,
      audio,
      particles,
      xrInput,
      toySims,
      snowballRenderer,
    } = host;
    const activeSlots = pool.activeSlots;

    pool.syncBondVisuals();
    eggNest.update(dt);
    ballCarrierActor.getMouthWorldPosition(scratchMouth);
    pteroTalonActor.getTalonWorldPosition(scratchTalon);
    toys.update(dt, roomWorld.playArea, scratchMouth, scratchTalon);

    if (toys.isTugRopeActive()) {
      const rexSlot = pool.getActiveSlotBySpecies('rex_baby');
      let rexMouthVec: THREE.Vector3 | null = null;
      if (rexSlot) {
        rexSlot.actor.getMouthWorldPosition(scratchTugMouth);
        rexMouthVec = scratchTugMouth;
      }
      const tugBuddySid = toys.getTugBuddySpecies();
      const tugBuddySlot = tugBuddySid ? pool.getActiveSlotBySpecies(tugBuddySid) : undefined;
      let buddyMouthVec: THREE.Vector3 | null = null;
      if (tugBuddySlot) {
        tugBuddySlot.actor.getMouthWorldPosition(scratchTugBuddyMouth);
        buddyMouthVec = scratchTugBuddyMouth;
      }

      if (pool.isPlaydateActive() && toys.isTugBuddyEligible() && rexMouthVec) {
        this.tugFloorIdleTimer += dt;
        if (this.tugFloorIdleTimer >= 1.4 && gimmicks.tryConsumeAutonomousRestTrigger('tug_rope')) {
          this.tugFloorIdleTimer = 0;
          toys.getTugFloorPosition(scratchPos);
          const pickedBuddy = playdateDirector.tryStartBuddyTug(
            pool.activeMembers,
            scratchPos.x,
            scratchPos.z,
          );
          if (pickedBuddy) {
            const bSlot = pool.getActiveSlotBySpecies(pickedBuddy);
            if (bSlot) {
              gimmicks.activate('tug_rope', pool.getGimmickCtx(), { phase: 'active' });
              bSlot.actor.getMouthWorldPosition(scratchTugBuddyMouth);
              toys.startTugBuddyPull(rexMouthVec, scratchTugBuddyMouth, pickedBuddy, 4.0);
              audio.playTugBite();
              host.showBondToast(
                `🪢 ${getPetDisplayName(rexSlot!.brain.profile, true)} & ${getPetDisplayName(bSlot.brain.profile, true)} Tug-of-War!`,
                2400,
                {
                  tone: 'action',
                  iconText: `🪢 🦖 ${getSpeciesConfig(pickedBuddy).emoji}`,
                },
              );
            }
          }
        }
      } else {
        this.tugFloorIdleTimer = 0;
      }

      const tugEvents = toys.updateTugRope(
        dt,
        roomWorld.playArea.floorY,
        rexMouthVec,
        rexSlot?.brain.yaw ?? pool.brain.yaw,
        buddyMouthVec,
      );
      for (let ti = 0; ti < tugEvents.length; ti++) {
        const tev = tugEvents[ti];
        switch (tev.type) {
          case 'tug_creak':
            audio.playTugGrowlCreak(tev.tension01);
            if (currentHeldItem?.kind === 'tug_rope') {
              xrInput.pulseHaptics(currentHeldItem.side, 0.25 + tev.intensity01 * 0.42, 48);
            }
            break;
          case 'tug_player_pop_win':
            rexSlot?.brain.notifyTugPlayerPopWin();
            break;
          case 'tug_buddy_finish':
            rexSlot?.brain.notifyTugRexTumbleWin();
            if (tugBuddySlot) {
              tugBuddySlot.brain.celebrateHop();
              tugBuddySlot.brain.awardBuddyBonus(10, false);
            }
            pool.persistActiveRoster();
            break;
          case 'tug_bite':
          case 'tug_rex_tumble_win':
            break;
        }
      }
    } else {
      this.tugFloorIdleTimer = 0;
    }

    pool.stepBandJamFrame(dt);

    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      if (s.lastSnapshot?.state !== 'EATING') {
        toys.finishEatenTreatsBy(s.speciesId, false);
      }
      s.actor.getMouthWorldPosition(scratchPos);
      s.actor.getForwardDirection(scratchDir);
      toys.syncEatenTreatMouthAnchor(s.speciesId, scratchPos, scratchDir, dt);
    }

    if (
      host.isWinterSeasonActive() &&
      (toySims.snowball.hasActiveSnow() || currentHeldItem?.kind === 'snowball')
    ) {
      toySims.snowball.syncTalonCarried('ptero_mini', scratchTalon.x, scratchTalon.y, scratchTalon.z);
      this.snowActiveColliders.length = 0;
      for (let i = 0; i < activeSlots.length && i < this.snowDinoCollidersPool.length; i++) {
        const s = activeSlots[i];
        const c = this.snowDinoCollidersPool[i];
        c.speciesId = s.speciesId;
        c.x = s.brain.x;
        c.y = s.brain.y;
        c.z = s.brain.z;
        c.scale = getPetScale(s.brain.profile);
        c.isFlying = s.brain.isFlyingState();
        c.hatched = s.brain.isHatchedAndReady();
        this.snowActiveColliders.push(c);
      }
      const snowEvs: readonly SnowballEvent[] = toySims.stepSnowball(
        dt,
        roomWorld.playArea,
        this.snowActiveColliders,
        host.playerHeadWorld,
      );
      for (let ei = 0; ei < snowEvs.length; ei++) {
        const sev = snowEvs[ei];
        switch (sev.type) {
          case 'poof':
            scratchPos.set(sev.x, sev.y, sev.z);
            if (sev.fromShred) {
              particles.burstSnowCurtain(scratchPos);
            } else {
              particles.burstSnowFlurry(scratchPos, sev.big ? 22 : 14, sev.big);
            }
            audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
              audio.playSnowPoof(sev.big);
            });
            break;
          case 'player_splash':
            audio.playSnowPoof(false);
            audio.playSleighBellJingle(true);
            host.triggerFrostEdgeSplash();
            host.showBondToast(
              sev.fromBomber ? '❄️🦅 Snowball Bomber got you!!' : '❄️ Snowball SPLASH!!',
              1800,
              {
                tone: 'action',
                iconText: sev.fromBomber ? '🦅 ❄️ 💥' : '❄️ 💥',
              },
            );
            break;
          case 'dino_direct_hit': {
            const hitSlot = pool.getActiveSlotBySpecies(sev.speciesId);
            if (hitSlot) {
              hitSlot.brain.onSnowballDirectHit(sev.snowballId, sev.highAirborne);
            }
            break;
          }
          case 'giant_pop':
            scratchPos.set(sev.x, sev.y, sev.z);
            particles.burstSnowFlurry(scratchPos, 30, true);
            audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
              audio.playSnowPoof(true);
              audio.playSleighBellJingle(true);
            });
            host.showBondToast('❄️💥 GIANT SNOWBALL POP!!', 2100, {
              tone: 'celebration',
              iconText: '❄️ 💥 ✨',
            });
            break;
          case 'snowman_stack':
            audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
              audio.playSnowmanBuildChime(sev.stage);
            });
            scratchPos.set(sev.x, sev.y + 0.16, sev.z);
            particles.burstSnowFlurry(scratchPos, sev.stage >= 3 ? 24 : 12, sev.stage >= 3);
            host.showBondToast(
              sev.stage === 1
                ? '☃️ Snowman Base (1/3) — toss another snowball here!'
                : sev.stage === 2
                  ? '☃️ Almost there (2/3) — 1 more snowball!'
                  : '☃️ Mini Snowman Built!! Watch out — DINO SMASH incoming!!',
              2400,
              {
                tone: sev.stage >= 3 ? 'celebration' : 'action',
                iconText: sev.stage === 1 ? '⛄ ❄️' : sev.stage === 2 ? '⛄ 🧣' : '☃️ 🥕 ✨',
              },
            );
            break;
          case 'roll_trail':
            scratchPos.set(sev.x, sev.y, sev.z);
            particles.burstSnowFlurry(scratchPos, 4, false);
            audio.withWorldSource(sev.x, sev.y, sev.z, false, () => {
              audio.playSnowCrunchRoll();
            });
            break;
          case 'buddy_splash': {
            const bSlot = pool.getActiveSlotBySpecies(sev.speciesId);
            if (bSlot) {
              bSlot.brain.onSnowBuddySplash();
            }
            break;
          }
          case 'snowman_smash':
            break;
        }
      }
    }
    snowballRenderer.sync(dt, toySims.snowball);
  }

  // ---- Phase 5: QuickRing, Particles, CozyBreakTimer, HUD & Offscreen Bubbles ----

  private stepPhase5HudAndOffscreen(
    dt: number,
    snap: BrainSnapshot,
    currentHeldItem: HeldItem,
    hidingNestAndDinos: boolean,
  ): void {
    const {
      host,
      scratchOffscreenHead,
      scratchCamPos,
      scratchCamFwd,
      scratchCamRight,
      scratchCamUp,
      offscreenTargetsPool,
      offscreenActiveTargets,
      offscreenCamBasis,
      offscreenViewport,
    } = this;
    const {
      session,
      pool,
      quickRing,
      particles,
      cozyBreakTimer,
      grownUpPrefs,
      audio,
      playdateDirector,
      desktopHud,
      handheldHud,
      roomWorld,
      toys,
      offscreenBubbleHud,
      offscreenBubble3D,
      renderer,
      container,
    } = host;
    const brain = pool.brain;
    const activeSlots = pool.activeSlots;

    let ringDesireKind: QuickRingAction | null = null;
    if (
      snap.thoughtBubble &&
      (snap.thoughtBubbleSource === 'desire' || snap.thoughtBubbleSource === 'milestone')
    ) {
      ringDesireKind = THOUGHT_TO_QUICK_RING_DESIRE[snap.thoughtBubble] ?? null;
    }
    quickRing.setDesireBeacon(ringDesireKind);
    quickRing.setActiveTool(currentHeldItem?.kind ?? null);
    quickRing.update(dt);

    const activeParticleCam = session.getActiveTabletCamera();
    particles.update(dt, activeParticleCam.quaternion);

    if (cozyBreakTimer.step(dt, session.isActivePlay(), grownUpPrefs.breakTimerMin)) {
      pool.callDinosToBedtime();
      audio.playContentedHum();
      host.showBondToast('🌙 Sleepy dino! Great time for a 15-min eye break!', 5500, {
        tone: 'info',
        iconText: '🌙 💤 ✨',
      });
    }

    if (session.desktopInteractive || session.tabletOverlayActive) {
      const poseReady = pool.isPlaydateActive() && playdateDirector.isGatherPoseReady(pool.activeMembers);
      desktopHud.setGatherPhotoReady(poseReady && !session.isArActive && !session.tabletOverlayActive);

      this.scratchDesireOpts.speciesId = pool.roster.activeSpeciesId;
      this.scratchDesireOpts.bondLevel = brain.profile.bondLevel;
      const desireTarget = getDesireActionTarget(
        snap.thoughtBubble,
        snap.thoughtBubbleSource,
        this.scratchDesireOpts,
      );
      if (session.tabletOverlayActive) {
        handheldHud.setDesireTarget(desireTarget);
        this.scratchRoomActionAvail.hasCouch = roomWorld.playArea.hopSurfaces.length > 0;
        this.scratchRoomActionAvail.hasHighRoost = roomWorld.playArea.highRoosts.length > 0;
        this.scratchRoomActionAvail.hasWallCling = roomWorld.playArea.wallClings.length > 0;
        handheldHud.setRoomActionAvailability(this.scratchRoomActionAvail);
      } else if (session.desktopInteractive) {
        desktopHud.setDesireTarget(desireTarget);
      }
      const badgeIn = this.scratchMicroBadgeInput;
      for (let i = 0; i < activeSlots.length; i++) {
        const s = activeSlots[i];
        const sSnap = s.lastSnapshot ?? s.brain.getSnapshot(roomWorld.playArea);
        badgeIn.hatched = sSnap.state !== 'EGG_IDLE';
        badgeIn.state = sSnap.state;
        badgeIn.mood = sSnap.mood;
        badgeIn.thoughtBubble = sSnap.thoughtBubble;
        badgeIn.thoughtBubbleSource = sSnap.thoughtBubbleSource;
        badgeIn.tummyFullness01 = sSnap.tummyFullness01;
        const badge = getPortraitMicroBadge(badgeIn);
        if (session.tabletOverlayActive) handheldHud.setPortraitMicroBadge(s.speciesId, badge);
        if (session.desktopInteractive) desktopHud.setPortraitMicroBadge(s.speciesId, badge);
      }

      const activeToolKey = session.tabletOverlayActive
        ? handheldHud.getActiveTool()
        : desktopHud.getActiveTool();
      const key = `${brain.profile.speciesId}:${brain.profile.nickname ?? ''}:${activeSlots.length}:${snap.state}:${snap.mood}:${snap.currentSurfaceId ?? 'floor'}:${snap.roostLabel ?? ''}:${snap.isWallClinging}:${snap.isHandPerched}:${snap.perchedHandSide ?? ''}:${snap.groomZone ?? ''}:${snap.hoopCombo}:${host.isDesktopRightHandOffered()}:${host.isDesktopLeftHandOffered()}:${session.tabletScreenPerchOffered}:${session.tabletLockingFloorForScan}:${session.tabletScanningRoom}:${session.tabletPlacingNest}:${toys.isThermalActive()}:${brain.profile.bondLevel}:${brain.profile.bondXp}:${brain.profile.equippedHat ?? ''}:${brain.profile.equippedNeck ?? ''}:${brain.profile.equippedFace ?? ''}:${brain.profile.bondV3?.stampsToday?.length ?? 0}:${snap.pendingMilestone?.id ?? ''}:${snap.thoughtBubble ?? ''}:${activeToolKey}`;
      if (key !== this.lastReadoutKey) {
        this.lastReadoutKey = key;
        if (session.tabletOverlayActive) {
          host.updateTabletHint();
        } else {
          host.updateHintForState();
        }
      }
    }

    const show2dBubbles =
      !hidingNestAndDinos &&
      !session.tabletPlacingNest &&
      (session.desktopInteractive || session.tabletOverlayActive);
    const showQuest3dBubbles =
      !hidingNestAndDinos && !session.questScanningRoom && session.isArActive && !session.isHandheldAr;

    if (show2dBubbles || showQuest3dBubbles) {
      offscreenActiveTargets.length = 0;
      for (let i = 0; i < activeSlots.length && i < offscreenTargetsPool.length; i++) {
        const slot = activeSlots[i];
        const slotSnap = slot.lastSnapshot ?? slot.brain.getSnapshot(roomWorld.playArea);
        const entry = offscreenTargetsPool[i];
        entry.speciesId = slot.speciesId;
        entry.hatched = slotSnap.state !== 'EGG_IDLE';
        entry.nickname = slot.brain.profile.nickname ?? null;
        entry.suppressed = slotSnap.isHandPerched;

        if (!entry.hatched) {
          entry.worldX = host.nestPos.x;
          entry.worldY = host.nestPos.y + 0.22;
          entry.worldZ = host.nestPos.z;
          entry.charmEmoji = null;
          entry.hasGoldenDesire = false;
          entry.lively = false;
        } else {
          slot.actor.getHeadWorldPosition(scratchOffscreenHead);
          entry.worldX = scratchOffscreenHead.x;
          entry.worldY = scratchOffscreenHead.y;
          entry.worldZ = scratchOffscreenHead.z;

          const charmIn = this.scratchOffscreenCharmInput;
          charmIn.hatched = entry.hatched;
          charmIn.state = slotSnap.state;
          charmIn.mood = slotSnap.mood;
          charmIn.carryingBall = slotSnap.carryingBall;
          charmIn.carryingTreasure = slotSnap.carryingTreasure;
          charmIn.isFlying = slotSnap.isFlying;
          charmIn.roostLabel = slotSnap.roostLabel;
          charmIn.isWallClinging = slotSnap.isWallClinging;
          charmIn.thoughtBubble = slotSnap.thoughtBubble;
          charmIn.thoughtBubbleSource = slotSnap.thoughtBubbleSource;
          const charm = deriveOffscreenCharm(charmIn);
          entry.charmEmoji = charm.charmEmoji ?? null;
          entry.hasGoldenDesire = charm.hasGoldenDesire;
          entry.lively =
            charm.hasGoldenDesire ||
            slotSnap.carryingBall ||
            slotSnap.carryingTreasure ||
            slotSnap.isFlying ||
            slotSnap.state === 'HAPPY_HOP' ||
            slotSnap.state === 'FETCH_CHASE' ||
            slotSnap.state === 'BUDDY_PLAY' ||
            slotSnap.state === 'BUBBLE_CHASE';
        }
        offscreenActiveTargets.push(entry);
      }

      if (show2dBubbles) {
        offscreenBubbleHud.mountInto(session.tabletOverlayActive ? handheldHud.overlayRoot : container);
        const activeCam = session.getActiveTabletCamera();
        activeCam.getWorldPosition(scratchCamPos);
        activeCam.getWorldDirection(scratchCamFwd);
        scratchCamUp.set(0, 1, 0).applyQuaternion(activeCam.quaternion).normalize();
        scratchCamRight.crossVectors(scratchCamFwd, scratchCamUp).normalize();
        if (scratchCamRight.lengthSq() < 1e-4) scratchCamRight.set(1, 0, 0);

        const m = activeCam.projectionMatrix.elements;
        const m0 = Math.abs(m[0]);
        const m5 = Math.abs(m[5]);
        offscreenCamBasis.pos.x = scratchCamPos.x;
        offscreenCamBasis.pos.y = scratchCamPos.y;
        offscreenCamBasis.pos.z = scratchCamPos.z;
        offscreenCamBasis.forward.x = scratchCamFwd.x;
        offscreenCamBasis.forward.y = scratchCamFwd.y;
        offscreenCamBasis.forward.z = scratchCamFwd.z;
        offscreenCamBasis.right.x = scratchCamRight.x;
        offscreenCamBasis.right.y = scratchCamRight.y;
        offscreenCamBasis.right.z = scratchCamRight.z;
        offscreenCamBasis.up.x = scratchCamUp.x;
        offscreenCamBasis.up.y = scratchCamUp.y;
        offscreenCamBasis.up.z = scratchCamUp.z;
        offscreenCamBasis.tanHalfFovX = m0 > 1e-4 ? 1 / m0 : 0.72;
        offscreenCamBasis.tanHalfFovY = m5 > 1e-4 ? 1 / m5 : 0.48;

        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
        offscreenViewport.width = vw;
        offscreenViewport.height = vh;
        offscreenViewport.top = session.tabletOverlayActive ? (vw < 520 ? 112 : 94) : 132;
        offscreenViewport.bottom = session.tabletOverlayActive ? (vw < 520 ? 104 : 114) : 118;
        offscreenViewport.left = vw < 520 ? 40 : 52;
        offscreenViewport.right = vw < 520 ? 40 : 52;

        offscreenBubbleHud.update(dt, true, offscreenActiveTargets, offscreenCamBasis, offscreenViewport);
        offscreenBubble3D.hideAll();
      } else {
        const xrHeadCam = renderer.xr.getCamera();
        xrHeadCam.getWorldPosition(scratchCamPos);
        xrHeadCam.getWorldDirection(scratchCamFwd);
        scratchCamUp.set(0, 1, 0).applyQuaternion(xrHeadCam.quaternion).normalize();
        scratchCamRight.crossVectors(scratchCamFwd, scratchCamUp).normalize();
        if (scratchCamRight.lengthSq() < 1e-4) scratchCamRight.set(1, 0, 0);

        offscreenCamBasis.pos.x = scratchCamPos.x;
        offscreenCamBasis.pos.y = scratchCamPos.y;
        offscreenCamBasis.pos.z = scratchCamPos.z;
        offscreenCamBasis.forward.x = scratchCamFwd.x;
        offscreenCamBasis.forward.y = scratchCamFwd.y;
        offscreenCamBasis.forward.z = scratchCamFwd.z;
        offscreenCamBasis.right.x = scratchCamRight.x;
        offscreenCamBasis.right.y = scratchCamRight.y;
        offscreenCamBasis.right.z = scratchCamRight.z;
        offscreenCamBasis.up.x = scratchCamUp.x;
        offscreenCamBasis.up.y = scratchCamUp.y;
        offscreenCamBasis.up.z = scratchCamUp.z;

        offscreenBubble3D.update(dt, true, offscreenActiveTargets, offscreenCamBasis);
        offscreenBubbleHud.hideAll();
      }
    } else {
      offscreenBubbleHud.hideAll();
      offscreenBubble3D.hideAll();
    }
  }

  // ---- Phase 6: Adaptive Shadow Frustum, Living Room / Record Player & Render ----

  private stepPhase6LightingAndRender(dt: number): void {
    const { host, scratchPos } = this;
    const {
      pool,
      session,
      roomWorld,
      livingRoomActor,
      livingRoomController,
      lightingRig,
      audio,
      particles,
      scene,
      camera,
      renderer,
      desktopBg,
      warmRoomEnvTex,
      arEnvTex,
    } = host;
    const activeSlots = pool.activeSlots;
    const winter = host.isWinterSeasonActive();

    let shadowMinX = host.nestPos.x;
    let shadowMaxX = host.nestPos.x;
    let shadowMinZ = host.nestPos.z;
    let shadowMaxZ = host.nestPos.z;
    for (let i = 0; i < activeSlots.length; i++) {
      const sb = activeSlots[i].brain;
      if (Number.isFinite(sb.x) && Number.isFinite(sb.z)) {
        if (sb.x < shadowMinX) shadowMinX = sb.x;
        if (sb.x > shadowMaxX) shadowMaxX = sb.x;
        if (sb.z < shadowMinZ) shadowMinZ = sb.z;
        if (sb.z > shadowMaxZ) shadowMaxZ = sb.z;
      }
    }
    const shadowCenterX = (shadowMinX + shadowMaxX) * 0.5;
    const shadowCenterZ = (shadowMinZ + shadowMaxZ) * 0.5;
    const shadowFocusRadius = Math.max(
      0.75,
      Math.hypot(shadowMaxX - shadowMinX, shadowMaxZ - shadowMinZ) * 0.5 + 0.55,
    );
    const shadowFloorY = Number.isFinite(roomWorld.playArea.floorY)
      ? roomWorld.playArea.floorY
      : host.nestPos.y;
    const show3dLivingRoom = session.is3DLivingRoomVisible();
    livingRoomActor.root.visible = show3dLivingRoom;

    if (show3dLivingRoom) {
      lightingRig.setQualityTier('living_room');
      lightingRig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);
      void livingRoomActor.ensureLoaded();
      livingRoomActor.setEarnedDailyStampCount(pool.brain.profile.bondV3?.stampsToday?.length ?? 0);
      livingRoomController.step(dt, winter);
      if (!pool.bandJamSequencer.isActive() && livingRoomController.recordTrack !== 'off') {
        const beatNotes = livingRoomController.advanceRecordPlayerStep(dt, winter);
        if (beatNotes) {
          audio.withWorldSource(-1.46, 0.62, -1.88, false, () => {
            for (let ni = 0; ni < beatNotes.length; ni++) {
              const bn = beatNotes[ni];
              audio.playRecordBeatNote(bn.instrument, bn.freqHz, bn.duration, bn.gain);
            }
          });
        }
        if (livingRoomController.consumeRecordNoteParticlePulse(dt)) {
          scratchPos.set(-1.46, 0.72, -1.88);
          particles.burstMusicalNotes(scratchPos, 2, true);
        }
      }
      const roomFrame = livingRoomActor.update(dt, performance.now() * 0.001, livingRoomController, winter);
      desktopBg.copy(roomFrame.bgColor);
      if (scene.environment !== warmRoomEnvTex) scene.environment = warmRoomEnvTex;
      scene.environmentIntensity = roomFrame.envIntensity;
      scene.environmentRotation.set(0, 0, 0);
    } else {
      if (livingRoomController.recordTrack !== 'off') {
        livingRoomController.stopRecordPlayer();
      }
      lightingRig.setFixedShadowFrustum(null);
      if (session.isPhotoPlayroomActive || session.desktopPhotoBackdropActive) {
        lightingRig.setQualityTier('high');
      }
      if (scene.environment !== arEnvTex) scene.environment = arEnvTex;
      scene.environmentIntensity = 0.44;
      scene.environmentRotation.set(0, lightingRig.getKeyLightAzimuthRad(), 0);
    }

    session.syncLivingRoomHudState();
    lightingRig.update(dt, shadowCenterX, shadowFloorY, shadowCenterZ, shadowFocusRadius);
    if (roomWorld.shadowCatcherGroup.visible) {
      const shStyle = lightingRig.getShadowCatcherStyle();
      roomWorld.setShadowCatcherStyle(shStyle.tintHex, shStyle.opacity);
      roomWorld.syncShadowCatcherCenter(shadowCenterX, shadowFloorY, shadowCenterZ);
    }

    renderer.render(scene, camera);
  }
}
