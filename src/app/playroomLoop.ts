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
 * stimulus containers, primitive readout dirty-check state, and offscreen buffers are
 * pre-allocated once on construction.
 */

import * as THREE from 'three';
import type { BubbleTarget } from '../core/sims/bubbleSim.ts';
import type { GimmickCoordinator } from '../core/gameplay/gimmickCoordinator.ts';
import type { GrownUpPrefs } from '../core/persistence/grownUpPrefsStore.ts';
import type { CozyBreakTimer } from '../core/platform/sessionState.ts';
import { getDesireActionTarget, getPortraitMicroBadge, type DesktopTool } from '../core/hud/kidMenu.ts';
import { LIVING_ROOM_SHADOW_BOUNDS } from '../core/gameplay/livingRoom.ts';
import {
  deriveOffscreenCharm,
  type CameraBasis,
  type OffscreenDinoTarget,
  type ViewportSafeInsets,
} from '../core/hud/offscreenIndicator.ts';
import { createMindEnvironmentSnapshot } from '../core/mind/types.ts';
import {
  getPlaydateEventToast,
  isBlockTowerClearOfActiveDinos,
  populateMindEnvForFrame,
  stepLivingRoomBlockTowerContacts,
} from './mindBridge.ts';
import {
  createBrainFrameInputs,
  type BrainFrameInputs,
  type BrainSnapshot,
  type HandPerchStimulus,
  type HoopStimulus,
} from '../core/brain/petBrain.ts';
import { isSparkleTrailUnlocked } from '../core/domain/bondProgression.ts';
import {
  getPetDisplayName,
  getPetScale,
  type PetMood,
  type ThoughtBubbleKind,
  type ThoughtBubbleSource,
} from '../core/domain/petState.ts';
import type { DinoColliderInfo, SnowballEvent } from '../core/sims/snowballSim.ts';
import { ALL_SPECIES_IDS, getSpeciesConfig, type SpeciesId } from '../core/domain/species.ts';
import {
  resolveBasketStimulusForSlot,
  stepToyBasketWithFeedback,
  syncToyBasketPlacement,
} from './toyBasketBridge.ts';
import { computeScreenPerchPose } from '../core/input/tabletGestures.ts';
import type { DinoActor } from '../render/dino/dinoActor.ts';
import type { OffscreenBubble3D } from '../render/xrUi/offscreenBubble3D.ts';
import type { QuickRingAction } from '../render/xrUi/quickRing3D.ts';
import type { OffscreenBubbleHud } from '../ui/offscreenBubbleHud.ts';
import type { PlayroomHud } from '../ui/playroomHud.ts';
import {
  BUBBLE_RAINBOW_COLORS,
  fillPerspectiveCameraBasis,
  type ArHardwarePort,
  type BandJamPort,
  type BrainEventRouterPort,
  type CompanionPoolPort,
  type HeldItem,
  type InputDirectorPort,
  type LivingRoomPort,
  type PlayroomActionsPort,
  type RenderContextPort,
  type SessionPort,
  type ShowcaseFrameState,
  type WorldSubsystemsPort,
  type XrInteractionsPort,
} from './playroomRuntime.ts';

export {
  createPerchAndSparGuides,
  type DesktopPerchHandRig,
  type PerchAndSparGuides,
} from './playroomRuntime.ts';

const EMPTY_HOOP_STIMS: readonly HoopStimulus[] = [];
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
  play_toy_basket: 'toy_basket',
  play_sky_hoops: 'hoop',
  play_snowball: 'snowball',
  wearable_hat: 'wearable',
  trick_star: 'trick',
  music_note: 'trick',
};

export interface PlayroomLoopHost {
  readonly render: Pick<
    RenderContextPort,
    'renderer' | 'scene' | 'camera' | 'controls' | 'container' | 'desktopBg'
  >;
  readonly world: WorldSubsystemsPort;
  readonly livingRoom: LivingRoomPort;
  readonly ar: Pick<
    ArHardwarePort,
    'lightingRig' | 'quickRing' | 'xrInput' | 'xrLightEstimator' | 'cameraAr' | 'photoPlayroom' | 'guides'
  >;
  readonly gimmicks: GimmickCoordinator;
  readonly pool: Pick<
    CompanionPoolPort,
    | 'roster'
    | 'brain'
    | 'actor'
    | 'activeSlots'
    | 'activeMembers'
    | 'getActiveSlotBySpecies'
    | 'isPlaydateActive'
    | 'getGimmickCtx'
    | 'syncBondVisuals'
    | 'callDinosToBedtime'
    | 'persistActiveRoster'
  >;
  readonly bandJam: Pick<BandJamPort, 'isActive' | 'stepFrame'>;
  readonly session: Pick<
    SessionPort,
    | 'getMode'
    | 'isActivePlay'
    | 'isWebXrActive'
    | 'isQuestXrActive'
    | 'isHandheldOverlayActive'
    | 'hasInteractive2dHud'
    | 'isDesktopPhotoBackdropActive'
    | 'is3DLivingRoomVisible'
    | 'usesPhotoBackdrop'
    | 'isLockingFloorForScan'
    | 'isTabletScanningRoom'
    | 'isTabletPlacingNest'
    | 'shouldHideEntitiesForPlacement'
    | 'canOfferScreenPerch'
    | 'isScreenPerchOffered'
    | 'getActiveTabletCamera'
    | 'getActiveCameraBasis'
    | 'stepShowcaseFrame'
    | 'stepXrFrame'
    | 'syncLivingRoomHudState'
  >;
  readonly actions: Pick<
    PlayroomActionsPort,
    | 'isDesktopRightHandOffered'
    | 'isDesktopLeftHandOffered'
    | 'triggerFrostEdgeSplash'
    | 'stepPlayroomToysWithFeedback'
    | 'showBondToast'
    | 'updateHintForState'
    | 'updateTabletHint'
  >;
  readonly input: Pick<InputDirectorPort, 'stepPettingStrokes' | 'resolveTabletFloorPoint'>;
  readonly xr: Pick<XrInteractionsPort, 'getHeldItem' | 'processFrame'>;
  readonly brainEvents: BrainEventRouterPort;
  readonly hud: Pick<
    PlayroomHud,
    | 'setPlacementMode'
    | 'setGatherPhotoReady'
    | 'setDesireTarget'
    | 'setRoomActionAvailability'
    | 'setPortraitMicroBadge'
    | 'getActiveTool'
    | 'getHandheldOverlayRoot'
  >;
}

export interface PlayroomLoopOptions {
  readonly warmRoomEnvTex: THREE.Texture;
  readonly arEnvTex: THREE.Texture;
  readonly offscreenBubbleHud: Pick<OffscreenBubbleHud, 'mountInto' | 'update' | 'hideAll'>;
  readonly offscreenBubble3D: Pick<OffscreenBubble3D, 'update' | 'hideAll'>;
  readonly cozyBreakTimer: CozyBreakTimer;
  readonly grownUpPrefs: GrownUpPrefs;
  readonly onBeforeRender?: (frameDeltaMs: number) => void;
  readonly nowMs?: () => number;
}

export class PlayroomLoop {
  public tugFloorIdleTimer = 0;

  public frameMetricsObserver: ((frameDeltaMs: number, cpuMs: number) => void) | null = null;
  private lastRawDtMs = 16.67;
  private readonly frameTimer = new THREE.Timer();
  private lastBoutShimmerMs = 0;
  private readonly lastReadout = {
    initialized: false,
    handheldOverlay: false,
    speciesId: null as SpeciesId | null,
    nickname: null as string | null,
    activeSlotCount: -1,
    state: null as BrainSnapshot['state'] | null,
    mood: null as PetMood | null,
    currentSurfaceId: null as string | null,
    roostLabel: null as string | null,
    isWallClinging: false,
    isHandPerched: false,
    perchedHandSide: null as string | null,
    groomZone: null as string | null,
    hoopCombo: -1,
    desktopRightOffered: false,
    desktopLeftOffered: false,
    screenPerchOffered: false,
    lockingFloorForScan: false,
    tabletScanningRoom: false,
    tabletPlacingNest: false,
    thermalActive: false,
    bondLevel: -1,
    bondXp: -1,
    equippedHat: null as string | null,
    equippedNeck: null as string | null,
    equippedFace: null as string | null,
    stampsTodayCount: -1,
    pendingMilestoneId: null as string | null,
    thoughtBubble: null as ThoughtBubbleKind | null,
    activeTool: null as DesktopTool | null,
  };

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
  private readonly mindEnvScratch = createMindEnvironmentSnapshot();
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
  private readonly scratchShowcaseFrame: ShowcaseFrameState = {
    clip: 'idle',
    clipNonce: 1,
    hoverLift: 0,
    isPteroHover: false,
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
    carryingBasketToyKind: null,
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
    fishCatchAnimScale: 1,
    fishCatchImpactNonce: 0,
    playFlourish: 'none',
    slowPetCalm01: 0,
    buddyFarewellProgress01: 0,
    beatMorphMood: null,
    activeMindActivityId: null,
    contactReaction: null,
    lookAtPlayer: true,
    lookAtWorldPoint: null,
  };
  constructor(
    private readonly host: PlayroomLoopHost,
    private readonly opts: PlayroomLoopOptions,
  ) {
    if (typeof document !== 'undefined') {
      this.frameTimer.connect(document);
    }
  }

  private getNowMs(): number {
    return this.opts.nowMs ? this.opts.nowMs() : performance.now();
  }

  public start(): void {
    this.host.render.renderer.setAnimationLoop(this.onAnimationFrame);
  }

  public stop(): void {
    this.host.render.renderer.setAnimationLoop(null);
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
    const rawDt = this.frameTimer.getDelta();
    const obs = this.frameMetricsObserver;
    const t0 = obs ? performance.now() : 0;
    this.stepFrame(rawDt, xrFrame);
    if (obs) obs(rawDt * 1000, performance.now() - t0);
  };

  public stepFrame(rawDt: number, xrFrame?: XRFrame): void {
    this.lastRawDtMs = Number.isFinite(rawDt) ? rawDt * 1000 : 16.67;
    const dt = Number.isFinite(rawDt) ? Math.max(0, Math.min(rawDt, 0.05)) : 0;
    const { host, scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp } = this;

    // Spatial audio listener pose
    host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
    host.world.audio.setListenerPose(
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
    const currentHeldItem = host.xr.getHeldItem();
    this.stepPhase2BubblesPlaydateAndGimmicks(dt);

    // Phase 3: Companion Brains, Events, Actors, ThoughtBubbles & Nest Rim Ferns
    const hidingNestAndDinos = host.session.shouldHideEntitiesForPlacement();

    const phase3 = this.stepPhase3Companions(dt, currentHeldItem, hidingNestAndDinos);
    const leadSnap = phase3.leadSnap ?? host.pool.brain.getSnapshot(host.world.roomWorld.playArea);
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
    const { session, pool, hud } = host;
    const { roomWorld, eggNest } = host.world;
    const { renderer, camera, controls } = host.render;
    const { lightingRig, quickRing } = host.ar;
    const brain = pool.brain;
    const dinoActor = pool.actor;

    const mode = session.getMode();

    if (session.isWebXrActive() && xrFrame) {
      const xrLight = host.ar.xrLightEstimator.update(xrFrame, dt);
      if (xrLight) {
        lightingRig.setTargetLighting(xrLight, false);
      }
      lightingRig.setSphericalHarmonics(host.ar.xrLightEstimator.getSphericalHarmonics());
      const refSpace = renderer.xr.getReferenceSpace();
      renderer.xr.getCamera().getWorldPosition(host.world.playerHeadWorld);
      if (refSpace) {
        const xrStep = session.stepXrFrame(xrFrame, refSpace, dt, host.world.playerHeadWorld);
        if (xrStep === 'handheld') {
          this.syncScreenPerchOffer(session.canOfferScreenPerch(), false);
        } else if (xrStep === 'quest') {
          host.xr.processFrame(xrFrame, refSpace, dt);
        }
      }
      return false;
    }

    if (mode.kind === 'camera_ar') {
      host.ar.cameraAr.updateCamera(camera, dt);
      const camLight = host.ar.cameraAr.sampleRoomLighting(camera, dt);
      if (camLight) {
        lightingRig.setTargetLighting(camLight, false);
      }
      camera.getWorldPosition(host.world.playerHeadWorld);
      roomWorld.syncFloorHitPlaneCenter(host.world.playerHeadWorld.x, host.world.playerHeadWorld.z);

      if (mode.placingNest) {
        this.raycaster.setFromCamera(this.cameraArCenterNdc, camera);
        scratchHits.length = 0;
        this.raycaster.intersectObject(roomWorld.floorHitPlane, false, scratchHits);
        const pt = host.input.resolveTabletFloorPoint(
          scratchHits,
          scratchReticle,
          3.2,
          this.raycaster.ray.direction,
        );
        const dx = pt.x - host.world.playerHeadWorld.x;
        const dz = pt.z - host.world.playerHeadWorld.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.65 && dist > 1e-4) {
          pt.x = host.world.playerHeadWorld.x + (dx / dist) * 0.65;
          pt.z = host.world.playerHeadWorld.z + (dz / dist) * 0.65;
        }
        roomWorld.setManualReticlePosition(pt.x, 0.004, pt.z, true);
        hud.setPlacementMode(true, true);
      } else {
        roomWorld.setManualReticlePosition(0, 0, 0, false);
      }

      this.syncScreenPerchOffer(!mode.placingNest, true);
      host.ar.guides.arLeftPerchRing.visible = false;
      host.ar.guides.desktopRightHand.group.visible = false;
      host.ar.guides.desktopLeftHand.group.visible = false;
      quickRing.setTargetPose(false);
      return false;
    }

    if (mode.kind === 'photo_playroom') {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      host.ar.photoPlayroom.updateCamera(camera, vw, vh);
      camera.getWorldPosition(host.world.playerHeadWorld);
      this.syncScreenPerchOffer(!mode.placingNest, true);
      host.ar.guides.arLeftPerchRing.visible = false;
      host.ar.guides.desktopRightHand.group.visible = false;
      host.ar.guides.desktopLeftHand.group.visible = false;
      quickRing.setTargetPose(false);
      return false;
    }

    if (mode.kind === 'menu_showcase') {
      controls.update();
      camera.getWorldPosition(host.world.playerHeadWorld);
      host.ar.guides.desktopRightHand.group.visible = false;
      host.ar.guides.desktopLeftHand.group.visible = false;
      host.ar.guides.arRightPerchRing.visible = false;
      host.ar.guides.arLeftPerchRing.visible = false;
      quickRing.setTargetPose(false);

      const showcaseFrame = this.scratchShowcaseFrame;
      session.stepShowcaseFrame(dt, pool.roster.activeSpeciesId, this.getNowMs(), showcaseFrame);

      const snap = this.menuShowcaseSnap;
      snap.clip = showcaseFrame.clip;
      snap.clipNonce = showcaseFrame.clipNonce;
      snap.x = 0;
      snap.y = host.world.nestPos.y + showcaseFrame.hoverLift;
      snap.z = 0;
      snap.yaw = 0.22;
      snap.pitch = showcaseFrame.isPteroHover ? -0.1 : 0;
      snap.roll = 0;
      snap.scale = getPetScale(brain.profile);
      snap.airborneHeight = showcaseFrame.hoverLift;
      snap.isFlying = showcaseFrame.isPteroHover;
      snap.lookAtPlayer = true;

      pool.syncBondVisuals();
      const show3dShowcase = session.is3DLivingRoomVisible();
      host.livingRoom.livingRoomActor.setRoomVisible(show3dShowcase);
      const winter = host.world.isWinterSeasonActive();
      if (show3dShowcase) {
        lightingRig.setQualityTier('living_room');
        lightingRig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);
        void host.livingRoom.livingRoomActor.ensureLoaded();
        host.livingRoom.livingRoomActor.setEarnedDailyStampCount(
          brain.profile.bondV3?.stampsToday?.length ?? 0,
        );
        host.livingRoom.livingRoomController.step(dt, winter);
        const roomFrame = host.livingRoom.livingRoomActor.update(
          dt,
          this.getNowMs() * 0.001,
          host.livingRoom.livingRoomController,
          winter,
        );
        host.render.desktopBg.copy(roomFrame.bgColor);
        if (host.render.scene.environment !== this.opts.warmRoomEnvTex)
          host.render.scene.environment = this.opts.warmRoomEnvTex;
        host.render.scene.environmentIntensity = roomFrame.envIntensity;
        host.render.scene.environmentRotation.set(0, 0, 0);
      } else {
        lightingRig.setFixedShadowFrustum(null);
        if (session.usesPhotoBackdrop()) {
          lightingRig.setQualityTier('high');
        }
        if (host.render.scene.environment !== this.opts.arEnvTex)
          host.render.scene.environment = this.opts.arEnvTex;
        host.render.scene.environmentIntensity = 0.44;
        host.render.scene.environmentRotation.set(0, lightingRig.getKeyLightAzimuthRad(), 0);
      }
      host.world.nestInteractions.update(dt);
      eggNest.update(dt, host.world.nestInteractions);
      dinoActor.update(dt, snap, host.world.playerHeadWorld);
      host.world.particles.update(dt);
      lightingRig.update(dt, 0, host.world.nestPos.y, 0, 0.85);
      if (roomWorld.shadowCatcherGroup.visible) {
        const shStyle = lightingRig.getShadowCatcherStyle();
        roomWorld.setShadowCatcherStyle(shStyle.tintHex, shStyle.opacity);
        roomWorld.syncShadowCatcherCenter(0, host.world.nestPos.y, 0);
      }
      this.opts.offscreenBubbleHud.hideAll();
      this.opts.offscreenBubble3D.hideAll();
      this.opts.onBeforeRender?.(this.lastRawDtMs);
      renderer.render(host.render.scene, camera);
      return true;
    }

    // Desktop Preview / Touch 3D Living Room
    if (session.isDesktopPhotoBackdropActive()) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      host.ar.photoPlayroom.updateCamera(camera, vw, vh);
    } else {
      controls.update();
    }
    camera.getWorldPosition(host.world.playerHeadWorld);
    const canPerchDesktop = getSpeciesConfig(brain.profile.speciesId).canPerchOnHand;
    if (
      session.isHandheldOverlayActive() &&
      canPerchDesktop &&
      session.isScreenPerchOffered() &&
      brain.isHatchedAndReady()
    ) {
      this.syncScreenPerchOffer(true, true);
      host.ar.guides.desktopRightHand.group.visible = false;
      host.ar.guides.desktopLeftHand.group.visible = false;
    } else {
      host.ar.guides.arRightPerchRing.visible = false;
      let rightOffer: HandPerchStimulus | null = null;
      if (canPerchDesktop && host.actions.isDesktopRightHandOffered()) {
        const rp = this.desktopRightPerchStim;
        const pos = host.ar.guides.desktopRightHand.group.position;
        rp.x = pos.x;
        rp.y = pos.y;
        rp.z = pos.z;
        rp.facingYaw = Math.atan2(host.world.playerHeadWorld.x - pos.x, host.world.playerHeadWorld.z - pos.z);
        rightOffer = rp;
      }
      let leftOffer: HandPerchStimulus | null = null;
      if (canPerchDesktop && host.actions.isDesktopLeftHandOffered()) {
        const lp = this.desktopLeftPerchStim;
        const pos = host.ar.guides.desktopLeftHand.group.position;
        lp.x = pos.x;
        lp.y = pos.y;
        lp.z = pos.z;
        lp.facingYaw = Math.atan2(host.world.playerHeadWorld.x - pos.x, host.world.playerHeadWorld.z - pos.z);
        leftOffer = lp;
      }
      host.ar.guides.desktopRightHand.group.visible = Boolean(rightOffer);
      host.ar.guides.desktopRightHand.halo.visible = Boolean(
        rightOffer && !(brain.perchedOnHand && brain.perchedHandSide === 'right'),
      );
      host.ar.guides.desktopLeftHand.group.visible = Boolean(leftOffer);
      host.ar.guides.desktopLeftHand.halo.visible = Boolean(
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
    if (canPerch && host.session.isScreenPerchOffered() && allowedByPlacement && brain.isHatchedAndReady()) {
      host.session.getActiveCameraBasis(scratchCamPos, scratchCamFwd, scratchCamRight, scratchCamUp);
      const perchPose = computeScreenPerchPose(
        scratchCamPos,
        scratchCamFwd,
        scratchCamUp,
        host.world.nestPos.y,
      );
      tabletPerchStim.x = perchPose.x;
      tabletPerchStim.y = perchPose.y;
      tabletPerchStim.z = perchPose.z;
      tabletPerchStim.facingYaw = perchPose.facingYaw;
      this.hasPendingPerchFromLoop = true;
      this.pendingPerchSpecies = brain.profile.speciesId;
      this.pendingPerchLeft = null;
      this.pendingPerchRight = tabletPerchStim;
      host.ar.guides.arRightPerchRing.visible = !brain.perchedOnHand;
      if (host.ar.guides.arRightPerchRing.visible) {
        host.ar.guides.arRightPerchRing.position.set(perchPose.x, perchPose.y + 0.005, perchPose.z);
        if (pulseRing) {
          host.ar.guides.arRightPerchRing.scale.setScalar(1.0 + Math.sin(this.getNowMs() * 0.0068) * 0.09);
        }
      }
    } else {
      this.hasPendingPerchFromLoop = true;
      this.pendingPerchSpecies = brain.profile.speciesId;
      this.pendingPerchLeft = null;
      this.pendingPerchRight = null;
      host.ar.guides.arRightPerchRing.visible = false;
    }
  }

  // ---- Phase 2: Soap Bubbles, Playdate Director & GimmickCoordinator ----

  private stepPhase2BubblesPlaydateAndGimmicks(dt: number): void {
    const { host, scratchPos } = this;
    const { toySims, bubbleRenderer, roomWorld, particles, playdateDirector } = host.world;
    const { gimmicks, pool } = host;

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
      const pdEvent = playdateDirector.step(dt, pool.activeMembers, roomWorld.playArea, true);
      const toast = getPlaydateEventToast(pdEvent);
      if (toast) host.actions.showBondToast(toast.msg, toast.ms, toast.opts);
    }
    gimmicks.step(dt, pool.getGimmickCtx());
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
    const { pool, gimmicks } = host;
    const { toySims, playdateDirector, roomWorld, eggNest, particles } = host.world;
    const { xrInput } = host.ar;
    const activeSlots = pool.activeSlots;
    const activeMembers = pool.activeMembers;
    const winter = host.world.isWinterSeasonActive();
    const playdateActive = pool.isPlaydateActive();

    const thermalStim = gimmicks.canEmitStimulus('thermal') ? toySims.aerial.getThermalStimulus() : null;
    const hoopStims = gimmicks.canEmitStimulus('sky_hoops')
      ? toySims.aerial.getHoopStimuli()
      : EMPTY_HOOP_STIMS;
    const treasureStim = gimmicks.canEmitStimulus('amber_treasure')
      ? toySims.aerial.getTreasureStimulus()
      : null;
    const ballStim = gimmicks.canEmitStimulus('fetch_ball') ? toySims.fetchBall.getStimulus() : null;
    const fireflyStim = gimmicks.canEmitStimulus('firefly') ? toySims.aerial.getFireflyStimulus() : null;
    const melonStim = gimmicks.canEmitStimulus('melon_bowling') ? toySims.bowling.getMelonStimulus() : null;
    const flowerRingStim = gimmicks.canEmitStimulus('flower_ring') ? toySims.flowerRing.getStimulus() : null;
    const tugRopeStim = gimmicks.canEmitStimulus('tug_rope') ? toySims.tugRope.getStimulus() : null;
    const xyloStim = gimmicks.canEmitStimulus('xylophone') ? toySims.keepsakes.getXylophoneStimulus() : null;
    const basketStim = gimmicks.canEmitStimulus('toy_basket')
      ? (toySims.basket?.getStimulus() ?? null)
      : null;
    syncToyBasketPlacement(host, hidingNestAndDinos);
    const ballChaserId = ballStim?.active
      ? playdateDirector.pickBallChaser(activeMembers, ballStim.x, ballStim.z, pool.roster.activeSpeciesId)
      : null;
    if (!ballStim?.active) playdateDirector.clearBallClaim();

    let heldToyTarget: { x: number; y: number; z: number } | null = null;
    const heldKind = currentHeldItem?.kind;
    if (
      heldKind === 'ball' ||
      heldKind === 'amber' ||
      heldKind === 'melon' ||
      heldKind === 'flower_ring' ||
      heldKind === 'tug_rope' ||
      heldKind === 'snowball'
    ) {
      const activeHeldHand =
        currentHeldItem!.side === 'left' ? xrInput.left.snapshot : xrInput.right.snapshot;
      if (activeHeldHand.tracked) {
        scratchHeldToyTarget.x = activeHeldHand.tipPos.x;
        scratchHeldToyTarget.y = activeHeldHand.tipPos.y;
        scratchHeldToyTarget.z = activeHeldHand.tipPos.z;
        heldToyTarget = scratchHeldToyTarget;
      }
    }

    const nowBoutMs = this.getNowMs();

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
      host.world.nestPos.x,
      host.world.nestPos.z,
      maxNestBondLevel,
      !hidingNestAndDinos && host.session.isActivePlay(),
    );

    host.input.stepPettingStrokes(dt, nowBoutMs);
    const leadMindEnv = populateMindEnvForFrame(this.mindEnvScratch, host, maxNestBondLevel);
    const peerBodies =
      !hidingNestAndDinos && activeMembers.length > 1
        ? playdateDirector.syncPeerBodies(activeMembers, roomWorld.playArea)
        : undefined;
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
        ? toySims.treats.getTreatStimulusForSpecies(slot.speciesId)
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
      inputs.playerPos.x = host.world.playerHeadWorld.x;
      inputs.playerPos.z = host.world.playerHeadWorld.z;
      inputs.heldToyLookTarget = heldToyTarget;
      if (this.hasPendingPerchFromLoop && this.pendingPerchSpecies === slot.speciesId) {
        inputs.leftHandPerch = this.pendingPerchLeft;
        inputs.rightHandPerch = this.pendingPerchRight;
      } else {
        inputs.leftHandPerch = undefined;
        inputs.rightHandPerch = undefined;
      }
      inputs.sparOffer = undefined;
      const sid = slot.speciesId;
      inputs.treat = allowTreat;
      inputs.thermal = gimmicks.canEmitStimulusForSpecies('thermal', sid) ? thermalStim : null;
      inputs.hoops = gimmicks.canEmitStimulusForSpecies('sky_hoops', sid) ? hoopStims : EMPTY_HOOP_STIMS;
      inputs.treasure = gimmicks.canEmitStimulusForSpecies('amber_treasure', sid) ? treasureStim : null;
      inputs.ball = ballStim && (!ballChaserId || ballChaserId === sid) ? ballStim : null;
      inputs.firefly = fireflyStim;
      inputs.melon = gimmicks.canEmitStimulusForSpecies('melon_bowling', sid) ? melonStim : null;
      inputs.flowerRing = gimmicks.canEmitStimulusForSpecies('flower_ring', sid) ? flowerRingStim : null;
      inputs.tugRope = gimmicks.canEmitStimulusForSpecies('tug_rope', sid) ? tugRopeStim : null;
      inputs.xylophone = xyloStim;
      inputs.basketToy = resolveBasketStimulusForSlot(
        basketStim,
        sid,
        pool.roster.activeSpeciesId,
        playdateActive,
      );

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
      inputs.mindEnv = leadMindEnv;
      inputs.peers = peerBodies;
      sb.update(dt, roomWorld.playArea, inputs);
      const evs = sb.drainEvents();
      if (evs.length > 0) host.brainEvents.dispatch(slot, evs);
    }

    // Post-brain hard multi-zone separation & anatomical touch tracking BEFORE snapshots & actor render!
    if (!hidingNestAndDinos && activeMembers.length > 1) {
      playdateDirector.resolveCollisions(activeMembers, roomWorld.playArea);
      for (let i = 0; i < activeSlots.length; i++) {
        const contactEvs = activeSlots[i].brain.drainEvents();
        if (contactEvs.length > 0) host.brainEvents.dispatch(activeSlots[i], contactEvs);
      }
    }

    for (let i = 0; i < activeSlots.length; i++) {
      const slot = activeSlots[i];
      if (hidingNestAndDinos) continue;
      const sb = slot.brain;
      const isPtero = slot.speciesId === 'ptero_mini';
      const slotSnap = sb.getSnapshot(roomWorld.playArea);
      slot.lastSnapshot = slotSnap;
      slot.actor.update(dt, slotSnap, host.world.playerHeadWorld);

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
          eggNest.nudgePassingFernRustle(host.world.nestInteractions, 0.32);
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
    const { pool, bandJam, gimmicks } = host;
    const { eggNest, nestInteractions, toys, roomWorld, playdateDirector, audio, particles, toySims } =
      host.world;
    const { snowballRenderer } = host.world;
    const { xrInput } = host.ar;
    const activeSlots = pool.activeSlots;

    pool.syncBondVisuals();
    nestInteractions.update(dt);
    eggNest.update(dt, nestInteractions);
    ballCarrierActor.getMouthWorldPosition(scratchMouth);
    pteroTalonActor.getTalonWorldPosition(scratchTalon);
    host.actions.stepPlayroomToysWithFeedback(dt, scratchMouth, scratchTalon);

    let tugRexMouthVec: THREE.Vector3 | null = null;
    let tugRexYaw = pool.brain.yaw;
    if (toySims.tugRope.isActive()) {
      const rexSlot = pool.getActiveSlotBySpecies('rex_baby');
      if (rexSlot) {
        rexSlot.actor.getMouthWorldPosition(scratchTugMouth);
        tugRexMouthVec = scratchTugMouth;
        tugRexYaw = rexSlot.brain.yaw;
      }
      const tugBuddySid = toySims.tugRope.buddySpecies;
      const tugBuddySlot = tugBuddySid ? pool.getActiveSlotBySpecies(tugBuddySid) : undefined;
      let buddyMouthVec: THREE.Vector3 | null = null;
      if (tugBuddySlot) {
        tugBuddySlot.actor.getMouthWorldPosition(scratchTugBuddyMouth);
        buddyMouthVec = scratchTugBuddyMouth;
      }

      if (pool.isPlaydateActive() && toySims.tugRope.isBuddyEligible() && tugRexMouthVec) {
        this.tugFloorIdleTimer += dt;
        if (this.tugFloorIdleTimer >= 1.4 && gimmicks.tryConsumeAutonomousRestTrigger('tug_rope')) {
          this.tugFloorIdleTimer = 0;
          const fp = toySims.tugRope.floorPos;
          const pickedBuddy = playdateDirector.tryStartBuddyTug(pool.activeMembers, fp.x, fp.z);
          if (pickedBuddy) {
            const bSlot = pool.getActiveSlotBySpecies(pickedBuddy);
            if (bSlot) {
              gimmicks.activate('tug_rope', pool.getGimmickCtx(), { phase: 'active' });
              bSlot.actor.getMouthWorldPosition(scratchTugBuddyMouth);
              toySims.tugRope.startBuddyTug(tugRexMouthVec, scratchTugBuddyMouth, pickedBuddy, 4.0);
              audio.toys.playTugBite();
              host.actions.showBondToast(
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

      const tugEvents = toySims.stepTugRope(dt, roomWorld.playArea.floorY, tugRexMouthVec, buddyMouthVec);
      for (let ti = 0; ti < tugEvents.length; ti++) {
        const tev = tugEvents[ti];
        switch (tev.type) {
          case 'tug_creak':
            audio.toys.playTugGrowlCreak(tev.tension01);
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

    bandJam.stepFrame(dt);
    stepToyBasketWithFeedback(host, dt);

    for (let i = 0; i < activeSlots.length; i++) {
      const s = activeSlots[i];
      if (s.lastSnapshot?.state !== 'EATING') toySims.treats.finishEatenTreatsBy(s.speciesId, false);
      s.actor.getMouthWorldPosition(scratchPos);
      s.actor.getForwardDirection(scratchDir);
      toySims.treats.syncEatenTreatMouthAnchor(
        s.speciesId,
        scratchPos.x,
        scratchPos.y,
        scratchPos.z,
        scratchDir.x,
        scratchDir.y,
        scratchDir.z,
        dt,
      );
    }
    toys.sync(dt, roomWorld.playArea.floorY, tugRexMouthVec, tugRexYaw);

    if (
      host.world.isWinterSeasonActive() &&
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
        host.world.playerHeadWorld,
      );
      for (let ei = 0; ei < snowEvs.length; ei++) {
        const sev = snowEvs[ei];
        switch (sev.type) {
          case 'poof':
            scratchPos.set(sev.x, sev.y, sev.z);
            if (sev.fromShred) particles.burstSnowCurtain(scratchPos);
            else particles.burstSnowFlurry(scratchPos, sev.big ? 22 : 14, sev.big);
            audio.pushWorldSource(sev.x, sev.y, sev.z, false);
            try {
              audio.toys.playSnowPoof(sev.big);
            } finally {
              audio.popWorldSource();
            }
            break;
          case 'player_splash':
            audio.toys.playSnowPoof(false);
            audio.world.playSleighBellJingle(true);
            host.actions.triggerFrostEdgeSplash();
            host.actions.showBondToast(
              sev.fromBomber ? '❄️🦅 Snowball Bomber got you!!' : '❄️ Snowball SPLASH!!',
              1800,
              { tone: 'action', iconText: sev.fromBomber ? '🦅 ❄️ 💥' : '❄️ 💥' },
            );
            break;
          case 'dino_direct_hit':
            pool
              .getActiveSlotBySpecies(sev.speciesId)
              ?.brain.onSnowballDirectHit(sev.snowballId, sev.highAirborne);
            break;
          case 'giant_pop':
            scratchPos.set(sev.x, sev.y, sev.z);
            particles.burstSnowFlurry(scratchPos, 30, true);
            audio.pushWorldSource(sev.x, sev.y, sev.z, false);
            try {
              audio.toys.playSnowPoof(true);
              audio.world.playSleighBellJingle(true);
            } finally {
              audio.popWorldSource();
            }
            host.actions.showBondToast('❄️💥 GIANT SNOWBALL POP!!', 2100, {
              tone: 'celebration',
              iconText: '❄️ 💥 ✨',
            });
            break;
          case 'snowman_stack':
            audio.pushWorldSource(sev.x, sev.y, sev.z, false);
            try {
              audio.toys.playSnowmanBuildChime(sev.stage);
            } finally {
              audio.popWorldSource();
            }
            scratchPos.set(sev.x, sev.y + 0.16, sev.z);
            particles.burstSnowFlurry(scratchPos, sev.stage >= 3 ? 24 : 12, sev.stage >= 3);
            host.actions.showBondToast(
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
            audio.pushWorldSource(sev.x, sev.y, sev.z, false);
            try {
              audio.toys.playSnowCrunchRoll();
            } finally {
              audio.popWorldSource();
            }
            break;
          case 'buddy_splash':
            pool.getActiveSlotBySpecies(sev.speciesId)?.brain.onSnowBuddySplash();
            break;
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
    const { session, pool, hud } = host;
    const { quickRing } = host.ar;
    const { particles, audio, playdateDirector, roomWorld } = host.world;
    const { renderer, container } = host.render;
    const { cozyBreakTimer, grownUpPrefs, offscreenBubbleHud, offscreenBubble3D } = this.opts;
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
      audio.vocals.playContentedHum();
      host.actions.showBondToast('🌙 Sleepy dino! Great time for a 15-min eye break!', 5500, {
        tone: 'info',
        iconText: '🌙 💤 ✨',
      });
    }

    const handheldOverlay = session.isHandheldOverlayActive();
    const interactive2dHud = session.hasInteractive2dHud();

    if (interactive2dHud) {
      const poseReady = pool.isPlaydateActive() && playdateDirector.isGatherPoseReady(pool.activeMembers);
      hud.setGatherPhotoReady(poseReady && !session.isWebXrActive() && !handheldOverlay);

      this.scratchDesireOpts.speciesId = pool.roster.activeSpeciesId;
      this.scratchDesireOpts.bondLevel = brain.profile.bondLevel;
      const desireTarget = getDesireActionTarget(
        snap.thoughtBubble,
        snap.thoughtBubbleSource,
        this.scratchDesireOpts,
      );
      hud.setDesireTarget(desireTarget);
      this.scratchRoomActionAvail.hasCouch = roomWorld.playArea.hopSurfaces.length > 0;
      this.scratchRoomActionAvail.hasHighRoost = roomWorld.playArea.highRoosts.length > 0;
      this.scratchRoomActionAvail.hasWallCling = roomWorld.playArea.wallClings.length > 0;
      hud.setRoomActionAvailability(this.scratchRoomActionAvail);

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
        hud.setPortraitMicroBadge(s.speciesId, badge);
      }

      if (this.checkAndCommitReadoutDirty(snap, handheldOverlay, hud.getActiveTool())) {
        if (handheldOverlay) {
          host.actions.updateTabletHint();
        } else {
          host.actions.updateHintForState();
        }
      }
    }

    const show2dBubbles = !hidingNestAndDinos && !session.isTabletPlacingNest() && interactive2dHud;
    const showQuest3dBubbles = !hidingNestAndDinos && session.isQuestXrActive();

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
          entry.worldX = host.world.nestPos.x;
          entry.worldY = host.world.nestPos.y + 0.22;
          entry.worldZ = host.world.nestPos.z;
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
        offscreenBubbleHud.mountInto(handheldOverlay ? hud.getHandheldOverlayRoot() : container);
        const activeCam = session.getActiveTabletCamera();
        fillPerspectiveCameraBasis(
          activeCam,
          scratchCamPos,
          scratchCamFwd,
          scratchCamRight,
          scratchCamUp,
          offscreenCamBasis,
          true,
        );

        const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
        offscreenViewport.width = vw;
        offscreenViewport.height = vh;
        offscreenViewport.top = handheldOverlay ? (vw < 520 ? 112 : 94) : 132;
        offscreenViewport.bottom = handheldOverlay ? (vw < 520 ? 104 : 114) : 118;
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

  /** Zero-GC primitive dirty check replacing the former 27-field template-string allocation. */
  private checkAndCommitReadoutDirty(
    snap: BrainSnapshot,
    handheldOverlay: boolean,
    activeTool: DesktopTool,
  ): boolean {
    const { pool, session, actions, world } = this.host;
    const prof = pool.brain.profile;
    const r = this.lastReadout;
    const nickname = prof.nickname ?? null;
    const activeSlotCount = pool.activeSlots.length;
    const surfaceId = snap.currentSurfaceId ?? null;
    const roostLabel = snap.roostLabel ?? null;
    const perchedSide = snap.perchedHandSide ?? null;
    const groomZone = snap.groomZone ?? null;
    const rightOffered = actions.isDesktopRightHandOffered();
    const leftOffered = actions.isDesktopLeftHandOffered();
    const screenPerch = session.isScreenPerchOffered();
    const lockingFloor = session.isLockingFloorForScan();
    const tabletScanning = session.isTabletScanningRoom();
    const tabletPlacing = session.isTabletPlacingNest();
    const thermalActive = world.toySims.aerial.isThermalActive();
    const hat = prof.equippedHat ?? null;
    const neck = prof.equippedNeck ?? null;
    const face = prof.equippedFace ?? null;
    const stampsCount = prof.bondV3?.stampsToday?.length ?? 0;
    const milestoneId = snap.pendingMilestone?.id ?? null;
    const thoughtBubble = snap.thoughtBubble ?? null;

    if (
      r.initialized &&
      r.handheldOverlay === handheldOverlay &&
      r.speciesId === prof.speciesId &&
      r.nickname === nickname &&
      r.activeSlotCount === activeSlotCount &&
      r.state === snap.state &&
      r.mood === snap.mood &&
      r.currentSurfaceId === surfaceId &&
      r.roostLabel === roostLabel &&
      r.isWallClinging === snap.isWallClinging &&
      r.isHandPerched === snap.isHandPerched &&
      r.perchedHandSide === perchedSide &&
      r.groomZone === groomZone &&
      r.hoopCombo === snap.hoopCombo &&
      r.desktopRightOffered === rightOffered &&
      r.desktopLeftOffered === leftOffered &&
      r.screenPerchOffered === screenPerch &&
      r.lockingFloorForScan === lockingFloor &&
      r.tabletScanningRoom === tabletScanning &&
      r.tabletPlacingNest === tabletPlacing &&
      r.thermalActive === thermalActive &&
      r.bondLevel === prof.bondLevel &&
      r.bondXp === prof.bondXp &&
      r.equippedHat === hat &&
      r.equippedNeck === neck &&
      r.equippedFace === face &&
      r.stampsTodayCount === stampsCount &&
      r.pendingMilestoneId === milestoneId &&
      r.thoughtBubble === thoughtBubble &&
      r.activeTool === activeTool
    ) {
      return false;
    }

    r.initialized = true;
    r.handheldOverlay = handheldOverlay;
    r.speciesId = prof.speciesId;
    r.nickname = nickname;
    r.activeSlotCount = activeSlotCount;
    r.state = snap.state;
    r.mood = snap.mood;
    r.currentSurfaceId = surfaceId;
    r.roostLabel = roostLabel;
    r.isWallClinging = snap.isWallClinging;
    r.isHandPerched = snap.isHandPerched;
    r.perchedHandSide = perchedSide;
    r.groomZone = groomZone;
    r.hoopCombo = snap.hoopCombo;
    r.desktopRightOffered = rightOffered;
    r.desktopLeftOffered = leftOffered;
    r.screenPerchOffered = screenPerch;
    r.lockingFloorForScan = lockingFloor;
    r.tabletScanningRoom = tabletScanning;
    r.tabletPlacingNest = tabletPlacing;
    r.thermalActive = thermalActive;
    r.bondLevel = prof.bondLevel;
    r.bondXp = prof.bondXp;
    r.equippedHat = hat;
    r.equippedNeck = neck;
    r.equippedFace = face;
    r.stampsTodayCount = stampsCount;
    r.pendingMilestoneId = milestoneId;
    r.thoughtBubble = thoughtBubble;
    r.activeTool = activeTool;
    return true;
  }

  // ---- Phase 6: Adaptive Shadow Frustum, Living Room / Record Player & Render ----

  private stepPhase6LightingAndRender(dt: number): void {
    const { host, scratchPos } = this;
    const { pool, bandJam, session } = host;
    const { roomWorld, audio, particles } = host.world;
    const { livingRoomActor, livingRoomController } = host.livingRoom;
    const { lightingRig } = host.ar;
    const { scene, camera, renderer, desktopBg } = host.render;
    const { warmRoomEnvTex, arEnvTex } = this.opts;
    const activeSlots = pool.activeSlots;
    const winter = host.world.isWinterSeasonActive();

    let shadowMinX = host.world.nestPos.x;
    let shadowMaxX = host.world.nestPos.x;
    let shadowMinZ = host.world.nestPos.z;
    let shadowMaxZ = host.world.nestPos.z;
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
      : host.world.nestPos.y;
    const show3dLivingRoom = session.is3DLivingRoomVisible();
    livingRoomActor.setRoomVisible(show3dLivingRoom);

    if (show3dLivingRoom) {
      lightingRig.setQualityTier('living_room');
      lightingRig.setFixedShadowFrustum(LIVING_ROOM_SHADOW_BOUNDS);
      void livingRoomActor.ensureLoaded();
      livingRoomActor.setEarnedDailyStampCount(pool.brain.profile.bondV3?.stampsToday?.length ?? 0);
      const towerClearForRestack = isBlockTowerClearOfActiveDinos(activeSlots, shadowFloorY);
      livingRoomController.step(dt, winter, towerClearForRestack);
      stepLivingRoomBlockTowerContacts(host, shadowFloorY, scratchPos);
      if (!bandJam.isActive() && livingRoomController.recordTrack !== 'off') {
        const beatNotes = livingRoomController.advanceRecordPlayerStep(dt, winter);
        if (beatNotes) {
          audio.pushWorldSource(-1.46, 0.62, -1.88, false);
          try {
            for (let ni = 0; ni < beatNotes.length; ni++) {
              const bn = beatNotes[ni];
              audio.band.playRecordBeatNote(bn.instrument, bn.freqHz, bn.duration, bn.gain);
            }
          } finally {
            audio.popWorldSource();
          }
        }
        if (livingRoomController.consumeRecordNoteParticlePulse(dt)) {
          scratchPos.set(-1.46, 0.72, -1.88);
          particles.burstMusicalNotes(scratchPos, 2, true);
        }
      }
      const roomFrame = livingRoomActor.update(dt, this.getNowMs() * 0.001, livingRoomController, winter);
      desktopBg.copy(roomFrame.bgColor);
      if (scene.environment !== warmRoomEnvTex) scene.environment = warmRoomEnvTex;
      scene.environmentIntensity = roomFrame.envIntensity;
      scene.environmentRotation.set(0, 0, 0);
    } else {
      if (livingRoomController.recordTrack !== 'off') {
        livingRoomController.stopRecordPlayer();
      }
      lightingRig.setFixedShadowFrustum(null);
      if (session.usesPhotoBackdrop()) {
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

    this.opts.onBeforeRender?.(this.lastRawDtMs);
    renderer.render(scene, camera);
  }
}
