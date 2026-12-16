import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { PlayroomLoop, type PlayroomLoopHost, type PlayroomLoopOptions } from '../../src/app/playroomLoop.ts';
import type { CompanionSlot, HeldItem } from '../../src/app/playroomRuntime.ts';
import {
  PetBrain,
  type BrainEvent,
  type BrainFrameInputs,
  type BrainSnapshot,
} from '../../src/core/brain/petBrain.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import type { SpeciesId } from '../../src/core/domain/species.ts';
import {
  ALL_GIMMICK_IDS,
  GimmickCoordinator,
  type DismissReason,
  type GimmickId,
} from '../../src/core/gameplay/gimmickCoordinator.ts';
import { LIVING_ROOM_SHADOW_BOUNDS, LivingRoomController } from '../../src/core/gameplay/livingRoom.ts';
import { PlaydateDirector } from '../../src/core/gameplay/playdateDirector.ts';
import type { DesktopTool } from '../../src/core/hud/kidMenu.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';
import type { GrownUpPrefs } from '../../src/core/persistence/grownUpPrefsStore.ts';
import { CozyBreakTimer, type PlaySessionMode } from '../../src/core/platform/sessionState.ts';
import { PlayroomToySims } from '../../src/core/sims/playroomToysSim.ts';

function makeSlot(
  speciesId: SpeciesId,
  x = 0,
  z = 0,
): {
  slot: CompanionSlot;
  actorUpdate: ReturnType<typeof vi.fn>;
  thoughtUpdate: ReturnType<typeof vi.fn>;
  capturedInputs: Array<{
    ball: BrainFrameInputs['ball'];
    winterActive: boolean;
    snowball: BrainFrameInputs['snowball'];
    heldToyLookTarget: { x: number; y: number; z: number } | null;
  }>;
  updateSpy: ReturnType<typeof vi.spyOn>;
} {
  const profile = createInitialProfileForSpecies(speciesId);
  profile.hatched = true;
  const brain = new PetBrain(profile, { x: 0, z: 0 }, 0, () => 0.4);
  brain.state = 'IDLE';
  brain.x = x;
  brain.y = 0;
  brain.z = z;

  const capturedInputs: Array<{
    ball: BrainFrameInputs['ball'];
    winterActive: boolean;
    snowball: BrainFrameInputs['snowball'];
    heldToyLookTarget: { x: number; y: number; z: number } | null;
  }> = [];

  const origUpdate = brain.update.bind(brain);
  const updateSpy = vi.spyOn(brain, 'update').mockImplementation((dt, area, inputs) => {
    if (inputs && 'playerPos' in inputs) {
      capturedInputs.push({
        ball: inputs.ball,
        winterActive: inputs.winterActive,
        snowball: inputs.snowball,
        heldToyLookTarget: inputs.heldToyLookTarget ? { ...inputs.heldToyLookTarget } : null,
      });
    }
    origUpdate(dt, area, inputs);
  });

  const actorRoot = new THREE.Group();
  const actorUpdate = vi.fn<(_dt: number, _snap: BrainSnapshot, _head: THREE.Vector3) => void>();
  const thoughtUpdate = vi.fn<() => void>();

  const slot = {
    speciesId,
    brain,
    actor: {
      root: actorRoot,
      update: actorUpdate,
      getHeadWorldPosition: (out: THREE.Vector3) => out.set(brain.x, brain.y + 0.35, brain.z),
      getMouthWorldPosition: (out: THREE.Vector3) => out.set(brain.x, brain.y + 0.28, brain.z + 0.1),
      getTalonWorldPosition: (out: THREE.Vector3) => out.set(brain.x, brain.y + 0.05, brain.z),
      getForwardDirection: (out: THREE.Vector3) => out.set(0, 0, 1),
      getThoughtBubbleClearanceMeters: () => 0.45,
    },
    thoughtBubble: {
      root: new THREE.Group(),
      update: thoughtUpdate,
    },
    lastSnapshot: null,
  } as unknown as CompanionSlot;

  return { slot, actorUpdate, thoughtUpdate, capturedInputs, updateSpy };
}

function createLoopHarness(opts?: {
  mode?: PlaySessionMode;
  withPlaydateBuddy?: boolean;
  winter?: boolean;
  hideEntitiesForPlacement?: boolean;
  livingRoomVisible?: boolean;
  handheldOverlay?: boolean;
  breakTimerMin?: 0 | 15 | 20 | 30;
  omitNowMs?: boolean;
}) {
  let mode: PlaySessionMode = opts?.mode ?? { kind: 'desktop_3d', photoBackdrop: false };
  let winter = opts?.winter ?? false;
  let hideEntities = opts?.hideEntitiesForPlacement ?? false;
  let livingRoomVisible = opts?.livingRoomVisible ?? true;
  let handheldOverlay = opts?.handheldOverlay ?? false;
  let activeTool: DesktopTool = 'hand';
  let heldItem: HeldItem = null;
  let ballStim: { active: boolean; x: number; y: number; z: number; heldByPlayer: boolean } | null = null;
  let clockMs = 1000;

  const rex = makeSlot('rex_baby', 0.2, 0.2);
  const trike = opts?.withPlaydateBuddy ? makeSlot('trike_baby', -0.4, 0.3) : null;
  const activeSlots = trike ? [rex.slot, trike.slot] : [rex.slot];
  const activeMembers = activeSlots.map((s) => ({ speciesId: s.speciesId, brain: s.brain }));

  const playArea = createDefaultPlaypen();
  const toySims = new PlayroomToySims();
  const playdateDirector = new PlaydateDirector();
  const livingRoomController = new LivingRoomController('morning');
  const cozyBreakTimer = new CozyBreakTimer();
  const grownUpPrefs: GrownUpPrefs = {
    volume01: 0.85,
    breakTimerMin: opts?.breakTimerMin ?? 0,
    littleExplorerMode: false,
    preferredPlayMode: 'auto',
  };

  const teardown = {} as Record<GimmickId, (reason: DismissReason) => void>;
  for (const id of ALL_GIMMICK_IDS) {
    teardown[id] = () => {};
  }
  const gimmicks = new GimmickCoordinator({ teardown });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.05, 30);
  camera.position.set(0, 1.1, 1.8);
  camera.lookAt(0, 0.2, 0);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();

  const warmRoomEnvTex = new THREE.Texture();
  const arEnvTex = new THREE.Texture();

  const renderFn = vi.fn<() => void>();
  const setAnimationLoop = vi.fn<() => void>();
  const setListenerPose = vi.fn<() => void>();
  const setFixedShadowFrustum = vi.fn<(bounds: unknown) => void>();
  const setQualityTier = vi.fn<(tier: string) => void>();
  const lightingUpdate = vi.fn<() => void>();
  const bandJamStepFrame = vi.fn<(dt: number) => void>();
  const updateHintForState = vi.fn<() => void>();
  const updateTabletHint = vi.fn<() => void>();
  const showBondToast = vi.fn<(msg: string) => void>();
  const callDinosToBedtime = vi.fn<() => void>();
  const dispatchBrainEvents = vi.fn<(slot: CompanionSlot, events: readonly BrainEvent[]) => void>();
  const offscreenHudUpdate = vi.fn<() => void>();
  const offscreenHudHideAll = vi.fn<() => void>();
  const offscreen3dUpdate = vi.fn<() => void>();
  const offscreen3dHideAll = vi.fn<() => void>();
  const toysSync = vi.fn<() => void>();
  const stepPlayroomToysWithFeedback = vi.fn<() => void>();
  const startBuddyTugSpy = vi.spyOn(toySims.tugRope, 'startBuddyTug');
  const stepBubblesSpy = vi.spyOn(toySims, 'stepBubbles');

  const eggNestRoot = new THREE.Group();
  const livingRoomRoot = new THREE.Group();

  const host: PlayroomLoopHost = {
    render: {
      renderer: {
        render: renderFn,
        setAnimationLoop,
        xr: { getCamera: () => camera, getReferenceSpace: () => null },
      } as unknown as PlayroomLoopHost['render']['renderer'],
      scene,
      camera,
      controls: { update: vi.fn<() => void>() } as unknown as PlayroomLoopHost['render']['controls'],
      container: {} as unknown as HTMLElement,
      desktopBg: new THREE.Color(0xdbe8e6),
    },
    world: {
      roomWorld: {
        playArea,
        shadowCatcherGroup: { visible: false },
        floorHitPlane: new THREE.Object3D(),
        syncNestZone: vi.fn<() => void>(),
        syncFloorHitPlaneCenter: vi.fn<() => void>(),
        setManualReticlePosition: vi.fn<() => void>(),
        setShadowCatcherStyle: vi.fn<() => void>(),
        syncShadowCatcherCenter: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['world']['roomWorld'],
      eggNest: {
        root: eggNestRoot,
        update: vi.fn<() => void>(),
        nudgePassingFernRustle: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['world']['eggNest'],
      nestInteractions: {
        update: vi.fn<() => void>(),
        nudgeFernRustle: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['world']['nestInteractions'],
      toys: {
        sync: toysSync,
      } as unknown as PlayroomLoopHost['world']['toys'],
      toySims,
      bubbleRenderer: { sync: vi.fn<() => void>() } as unknown as PlayroomLoopHost['world']['bubbleRenderer'],
      snowballRenderer: {
        sync: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['world']['snowballRenderer'],
      particles: {
        update: vi.fn<() => void>(),
        burstSparkles: vi.fn<() => void>(),
        burstMusicalNotes: vi.fn<() => void>(),
        burstSnowFlurry: vi.fn<() => void>(),
        burstSnowCurtain: vi.fn<() => void>(),
        emitStarlightTrailMote: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['world']['particles'],
      audio: {
        setListenerPose,
        pushWorldSource: vi.fn<() => void>(),
        popWorldSource: vi.fn<() => void>(),
        toys: {
          playTugBite: vi.fn<() => void>(),
          playTugGrowlCreak: vi.fn<() => void>(),
          playSnowPoof: vi.fn<() => void>(),
          playSnowmanBuildChime: vi.fn<() => void>(),
          playSnowCrunchRoll: vi.fn<() => void>(),
        },
        vocals: {
          playContentedHum: vi.fn<() => void>(),
        },
        world: {
          playSleighBellJingle: vi.fn<() => void>(),
        },
        band: {
          playRecordBeatNote: vi.fn<() => void>(),
        },
      } as unknown as PlayroomLoopHost['world']['audio'],
      playdateDirector,
      nestPos: { x: 0, y: 0, z: 0 },
      playerHeadWorld: new THREE.Vector3(0, 1.2, 1.8),
      isWinterSeasonActive: () => winter,
    },
    livingRoom: {
      livingRoomActor: {
        root: livingRoomRoot,
        setRoomVisible: (visible: boolean) => {
          livingRoomRoot.visible = visible;
        },
        ensureLoaded: async () => {},
        setEarnedDailyStampCount: vi.fn<() => void>(),
        update: () => ({ bgColor: new THREE.Color(0xdbe8e6), envIntensity: 0.5 }),
      } as unknown as PlayroomLoopHost['livingRoom']['livingRoomActor'],
      livingRoomController,
    },
    ar: {
      lightingRig: {
        setQualityTier,
        setFixedShadowFrustum,
        setTargetLighting: vi.fn<() => void>(),
        setSphericalHarmonics: vi.fn<() => void>(),
        getKeyLightAzimuthRad: () => 0.4,
        getShadowCatcherStyle: () => ({ tintHex: 0x222222, opacity: 0.4 }),
        update: lightingUpdate,
      } as unknown as PlayroomLoopHost['ar']['lightingRig'],
      quickRing: {
        setTargetPose: vi.fn<() => void>(),
        setDesireBeacon: vi.fn<() => void>(),
        setActiveTool: vi.fn<() => void>(),
        update: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['ar']['quickRing'],
      xrInput: {
        left: { snapshot: { tracked: false, tipPos: new THREE.Vector3() } },
        right: { snapshot: { tracked: true, tipPos: new THREE.Vector3(0.35, 0.95, -0.45) } },
        pulseHaptics: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['ar']['xrInput'],
      xrLightEstimator: {
        update: () => null,
        getSphericalHarmonics: () => null,
      } as unknown as PlayroomLoopHost['ar']['xrLightEstimator'],
      cameraAr: {
        updateCamera: vi.fn<() => void>(),
        sampleRoomLighting: () => null,
      } as unknown as PlayroomLoopHost['ar']['cameraAr'],
      photoPlayroom: {
        updateCamera: vi.fn<() => void>(),
      } as unknown as PlayroomLoopHost['ar']['photoPlayroom'],
      guides: {
        arRightPerchRing: new THREE.Mesh(),
        arLeftPerchRing: new THREE.Mesh(),
        arSparShieldRing: new THREE.Mesh(
          new THREE.RingGeometry(0.04, 0.05, 8),
          new THREE.MeshBasicMaterial(),
        ),
        desktopRightHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
        desktopLeftHand: { group: new THREE.Group(), halo: new THREE.Object3D() },
      },
    },
    gimmicks,
    pool: {
      roster: {
        activeSpeciesId: 'rex_baby',
        displayMode: trike ? 'all' : 'single',
        profiles: {
          rex_baby: rex.slot.brain.profile,
          ptero_mini: createInitialProfileForSpecies('ptero_mini'),
          trike_baby: trike ? trike.slot.brain.profile : createInitialProfileForSpecies('trike_baby'),
          brachio_baby: createInitialProfileForSpecies('brachio_baby'),
        },
      },
      brain: rex.slot.brain,
      actor: rex.slot.actor,
      activeSlots,
      activeMembers,
      getActiveSlotBySpecies: (sid) => activeSlots.find((s) => s.speciesId === sid) ?? null,
      isPlaydateActive: () => activeSlots.length > 1,
      getGimmickCtx: () => ({
        activeBrains: activeSlots.map((s) => s.brain),
        activeSpeciesIds: activeSlots.map((s) => s.speciesId),
        leadSpeciesId: 'rex_baby',
        isPlaydateActive: activeSlots.length > 1,
      }),
      syncBondVisuals: vi.fn<() => void>(),
      callDinosToBedtime,
      persistActiveRoster: vi.fn<() => void>(),
    },
    bandJam: {
      isActive: () => false,
      stepFrame: bandJamStepFrame,
    },
    session: {
      getMode: () => mode,
      isActivePlay: () => mode.kind !== 'menu_showcase',
      isWebXrActive: () => mode.kind === 'xr_quest' || mode.kind === 'xr_handheld',
      isQuestXrActive: () => mode.kind === 'xr_quest',
      isHandheldOverlayActive: () => handheldOverlay,
      hasInteractive2dHud: () => mode.kind === 'desktop_3d' || handheldOverlay,
      isDesktopPhotoBackdropActive: () => false,
      is3DLivingRoomVisible: () => livingRoomVisible,
      usesPhotoBackdrop: () => mode.kind === 'photo_playroom',
      isLockingFloorForScan: () => false,
      isTabletScanningRoom: () => false,
      isTabletPlacingNest: () => false,
      shouldHideEntitiesForPlacement: () => hideEntities,
      canOfferScreenPerch: () => true,
      isScreenPerchOffered: () => false,
      getActiveTabletCamera: () => camera,
      getActiveCameraBasis: (p, f, r, u) => {
        p.set(0, 1.1, 1.8);
        f.set(0, 0, -1);
        r.set(1, 0, 0);
        u.set(0, 1, 0);
      },
      stepShowcaseFrame: (_dt, _sid, _nowMs, out) => {
        out.clip = 'happy_hop';
        out.clipNonce = 2;
        out.hoverLift = 0;
        out.isPteroHover = false;
      },
      stepXrFrame: () => 'none',
      syncLivingRoomHudState: vi.fn<() => void>(),
    },
    actions: {
      isDesktopRightHandOffered: () => false,
      isDesktopLeftHandOffered: () => false,
      triggerFrostEdgeSplash: vi.fn<() => void>(),
      stepPlayroomToysWithFeedback,
      showBondToast,
      updateHintForState,
      updateTabletHint,
    },
    input: {
      stepPettingStrokes: vi.fn<() => void>(),
      resolveTabletFloorPoint: (_hits, out) => out.set(0, 0, -1),
    },
    xr: {
      getHeldItem: () => heldItem,
      processFrame: vi.fn<() => void>(),
    },
    brainEvents: {
      dispatch: dispatchBrainEvents,
    },
    hud: {
      setPlacementMode: vi.fn<() => void>(),
      setGatherPhotoReady: vi.fn<() => void>(),
      setDesireTarget: vi.fn<() => void>(),
      setRoomActionAvailability: vi.fn<() => void>(),
      setPortraitMicroBadge: vi.fn<() => void>(),
      getActiveTool: () => activeTool,
      getHandheldOverlayRoot: () => ({}) as HTMLDivElement,
    },
  };

  const loopOpts: PlayroomLoopOptions = {
    warmRoomEnvTex,
    arEnvTex,
    offscreenBubbleHud: {
      mountInto: vi.fn<() => void>(),
      update: offscreenHudUpdate,
      hideAll: offscreenHudHideAll,
    },
    offscreenBubble3D: {
      update: offscreen3dUpdate,
      hideAll: offscreen3dHideAll,
    },
    cozyBreakTimer,
    grownUpPrefs,
    ...(opts?.omitNowMs ? {} : { nowMs: () => clockMs }),
  };

  const loop = new PlayroomLoop(host, loopOpts);

  return {
    loop,
    host,
    rex,
    trike,
    scene,
    gimmicks,
    toySims,
    eggNestRoot,
    livingRoomRoot,
    warmRoomEnvTex,
    arEnvTex,
    renderFn,
    setAnimationLoop,
    setListenerPose,
    setFixedShadowFrustum,
    setQualityTier,
    lightingUpdate,
    bandJamStepFrame,
    updateHintForState,
    updateTabletHint,
    showBondToast,
    callDinosToBedtime,
    dispatchBrainEvents,
    offscreenHudUpdate,
    offscreenHudHideAll,
    offscreen3dUpdate,
    offscreen3dHideAll,
    toysSync,
    stepPlayroomToysWithFeedback,
    startBuddyTugSpy,
    stepBubblesSpy,
    setMode: (next: PlaySessionMode) => {
      mode = next;
    },
    setWinter: (w: boolean) => {
      winter = w;
    },
    setHideEntities: (h: boolean) => {
      hideEntities = h;
    },
    setLivingRoomVisible: (v: boolean) => {
      livingRoomVisible = v;
    },
    setHandheldOverlay: (h: boolean) => {
      handheldOverlay = h;
    },
    setActiveTool: (t: DesktopTool) => {
      activeTool = t;
    },
    setHeldItem: (next: HeldItem) => {
      heldItem = next;
    },
    setBallStim: (next: typeof ballStim) => {
      ballStim = next;
      if (next && next.active) {
        toySims.fetchBall.throwBall(next.x, next.y, next.z, 0, 0, 0);
      } else {
        toySims.fetchBall.hide();
      }
    },
    setTugState: (active: boolean, buddyEligible: boolean) => {
      if (active) {
        toySims.tugRope.placeOnFloor({ x: 0.1, y: 0, z: 0.1 }, 0, 0, buddyEligible);
      } else {
        toySims.tugRope.reset();
      }
    },
    advanceClockMs: (delta: number) => {
      clockMs += delta;
    },
  };
}

describe('PlayroomLoop 6-phase behavioral contract (src/app/playroomLoop.ts)', () => {
  it('short-circuits on menu_showcase fast-path without stepping Phase 2-5 gameplay', () => {
    const h = createLoopHarness({ mode: { kind: 'menu_showcase' } });
    h.loop.stepFrame(0.016);

    expect(h.setListenerPose).toHaveBeenCalledTimes(1);
    expect(h.rex.actorUpdate).toHaveBeenCalledTimes(1);
    expect(h.offscreenHudHideAll).toHaveBeenCalledTimes(1);
    expect(h.offscreen3dHideAll).toHaveBeenCalledTimes(1);
    expect(h.renderFn).toHaveBeenCalledTimes(1);

    // Phase 2-5 gameplay systems must NOT tick during menu showcase
    expect(h.stepBubblesSpy).not.toHaveBeenCalled();
    expect(h.rex.updateSpy).not.toHaveBeenCalled();
    expect(h.toysSync).not.toHaveBeenCalled();
    expect(h.stepPlayroomToysWithFeedback).not.toHaveBeenCalled();
    expect(h.bandJamStepFrame).not.toHaveBeenCalled();
    expect(h.updateHintForState).not.toHaveBeenCalled();
  });

  it('routes BrainFrameInputs stimuli through GimmickCoordinator gates, winter flags, and held XR toys', () => {
    const h = createLoopHarness({ winter: false });
    const stim = { active: true, x: 0.6, y: 0.05, z: -0.4, heldByPlayer: false };
    h.setBallStim(stim);

    // Fetch ball is NOT active in GimmickCoordinator -> ball stimulus must be gated out!
    h.loop.stepFrame(0.016);
    expect(h.rex.capturedInputs).toHaveLength(1);
    expect(h.rex.capturedInputs[0].ball).toBeNull();
    expect(h.rex.capturedInputs[0].winterActive).toBe(false);
    expect(h.rex.capturedInputs[0].heldToyLookTarget).toBeNull();

    // Activate fetch_ball + winter snowball + held right-hand ball -> all 3 flow into BrainFrameInputs!
    h.gimmicks.activate('fetch_ball', h.host.pool.getGimmickCtx(), { phase: 'active' });
    h.setWinter(true);
    h.setHeldItem({
      kind: 'ball',
      side: 'right',
      mode: 'pinch',
      heldElapsed: 0.2,
      lostTrackTime: 0,
      bubbleEmitTimer: 0,
    });
    h.loop.stepFrame(0.016);

    const second = h.rex.capturedInputs[1];
    expect(second.ball).toEqual({ active: true, carried: false, x: 0.6, y: 0.05, z: -0.4 });
    expect(second.winterActive).toBe(true);
    expect(second.heldToyLookTarget).toEqual({ x: 0.35, y: 0.95, z: -0.45 });
    expect(h.bandJamStepFrame).toHaveBeenCalledTimes(2);
    expect(h.toysSync).toHaveBeenCalledTimes(2);
    expect(h.stepPlayroomToysWithFeedback).toHaveBeenCalledTimes(2);
  });

  it('hides nest, companions, and offscreen bubbles during placement and switches 3D Living Room vs AR environment', () => {
    const h = createLoopHarness({ hideEntitiesForPlacement: true, livingRoomVisible: true });
    h.loop.stepFrame(0.016);

    expect(h.eggNestRoot.visible).toBe(false);
    expect(h.rex.slot.actor.root.visible).toBe(false);
    expect(h.rex.updateSpy).not.toHaveBeenCalled();
    expect(h.offscreenHudHideAll).toHaveBeenCalledTimes(1);
    expect(h.offscreen3dHideAll).toHaveBeenCalledTimes(1);
    expect(h.livingRoomRoot.visible).toBe(true);
    expect(h.scene.environment).toBe(h.warmRoomEnvTex);
    expect(h.setFixedShadowFrustum).toHaveBeenLastCalledWith(LIVING_ROOM_SHADOW_BOUNDS);

    // Exit placement & switch to AR backdrop -> nest visible, brains update, AR env & dynamic shadow frustum active
    h.setHideEntities(false);
    h.setLivingRoomVisible(false);
    h.loop.stepFrame(0.016);

    expect(h.eggNestRoot.visible).toBe(true);
    expect(h.rex.updateSpy).toHaveBeenCalledTimes(1);
    expect(h.livingRoomRoot.visible).toBe(false);
    expect(h.scene.environment).toBe(h.arEnvTex);
    expect(h.setFixedShadowFrustum).toHaveBeenLastCalledWith(null);
  });

  it('tracks Playdate tugFloorIdleTimer, supports resetTugIdleTimer(), and launches buddy tug at 1.4s', () => {
    const h = createLoopHarness({ withPlaydateBuddy: true });
    const ctx = h.host.pool.getGimmickCtx();
    h.gimmicks.activate('tug_rope', ctx, { phase: 'active' });
    h.gimmicks.enterRest('tug_rope', { allowAutonomousTrigger: true });
    h.setTugState(true, true);

    // Step 20 frames (1.0s) -> timer builds up without firing yet
    for (let i = 0; i < 20; i++) h.loop.stepFrame(0.05);
    expect(h.loop.tugFloorIdleTimer).toBeCloseTo(1.0, 2);
    expect(h.startBuddyTugSpy).not.toHaveBeenCalled();

    // Resetting clears the idle accumulator
    h.loop.resetTugIdleTimer();
    expect(h.loop.tugFloorIdleTimer).toBe(0);

    // Step 30 frames (1.5s >= 1.4s) keeping both dinos calmly near the floor rope ->
    // consumes autonomous rest trigger & launches real Playdate buddy tug!
    for (let i = 0; i < 30; i++) {
      h.rex.slot.brain.state = 'IDLE';
      h.rex.slot.brain.x = 0.25;
      h.rex.slot.brain.z = 0.1;
      h.trike!.slot.brain.state = 'IDLE';
      h.trike!.slot.brain.x = -0.25;
      h.trike!.slot.brain.z = 0.1;
      h.loop.stepFrame(0.05);
    }
    expect(h.startBuddyTugSpy).toHaveBeenCalledTimes(1);
    expect(h.showBondToast).toHaveBeenCalledWith(
      expect.stringContaining('Tug-of-War!'),
      2400,
      expect.objectContaining({ tone: 'action' }),
    );
  });

  it('dirty-checks HUD readout with primitive fields (zero redundant hint updates on steady frames)', () => {
    const h = createLoopHarness();

    // Frame 1 commits initial readout and updates desktop hint once
    h.loop.stepFrame(0.016);
    expect(h.updateHintForState).toHaveBeenCalledTimes(1);
    expect(h.updateTabletHint).not.toHaveBeenCalled();

    // Steady-state frames with identical profile/state/tool must NOT trigger extra hint updates
    h.loop.stepFrame(0.016);
    h.loop.stepFrame(0.016);
    expect(h.updateHintForState).toHaveBeenCalledTimes(1);

    // Changing bondXp invalidates dirty-check -> updates once
    h.rex.slot.brain.profile.bondXp += 15;
    h.loop.stepFrame(0.016);
    expect(h.updateHintForState).toHaveBeenCalledTimes(2);

    // Changing active tool invalidates dirty-check -> updates once
    h.setActiveTool('bubbles');
    h.loop.stepFrame(0.016);
    expect(h.updateHintForState).toHaveBeenCalledTimes(3);

    // Switching to handheld overlay routes to updateTabletHint once and stops on steady frames
    h.setHandheldOverlay(true);
    h.loop.stepFrame(0.016);
    h.loop.stepFrame(0.016);
    expect(h.updateTabletHint).toHaveBeenCalledTimes(1);
  });

  it('routes offscreen bubbles to 2D HUD vs Quest 3D and triggers CozyBreakTimer bedtime', () => {
    const h = createLoopHarness({ breakTimerMin: 15 });

    // 2D Desktop play -> 2D offscreen HUD updates, Quest 3D offscreen hides
    h.loop.stepFrame(0.016);
    expect(h.offscreenHudUpdate).toHaveBeenCalledTimes(1);
    expect(h.offscreen3dHideAll).toHaveBeenCalledTimes(1);

    // Quest 3 XR play -> Quest 3D offscreen updates, 2D offscreen HUD hides
    h.setMode({ kind: 'xr_quest', scanPhase: 'ready', nestPlaced: true });
    h.loop.stepFrame(0.016);
    expect(h.offscreen3dUpdate).toHaveBeenCalledTimes(1);
    expect(h.offscreenHudHideAll).toHaveBeenCalledTimes(1);

    // Advance CozyBreakTimer past 15 min (900s = 18000 steps of 0.05s) -> calls dinos to bedtime
    // Directly step the break timer close to threshold, then let stepFrame trigger the final tick
    h.setMode({ kind: 'desktop_3d', photoBackdrop: false });
    const breakTimer = new CozyBreakTimer();
    breakTimer.step(899.98, true, 15);
    // Replace timer via direct step of existing loop's timer using 0.05s steps in a tiny loop would be 18k calls;
    // instead verify PlayroomLoop calls callDinosToBedtime on the exact tick CozyBreakTimer returns true:
    const stepSpy = vi.spyOn(CozyBreakTimer.prototype, 'step').mockReturnValueOnce(true);
    h.loop.stepFrame(0.016);
    stepSpy.mockRestore();

    expect(h.callDinosToBedtime).toHaveBeenCalledTimes(1);
    expect(h.showBondToast).toHaveBeenCalledWith(
      expect.stringContaining('15-min eye break'),
      5500,
      expect.objectContaining({ tone: 'info' }),
    );

    // start / stop / dispose wire renderer animation loop cleanly
    h.loop.start();
    expect(h.setAnimationLoop).toHaveBeenLastCalledWith(expect.any(Function));
    h.loop.dispose();
    expect(h.setAnimationLoop).toHaveBeenLastCalledWith(null);
  });

  it('uses performance.now() when opts.nowMs is omitted across menu_showcase, active play, and 3D Living Room', () => {
    const h = createLoopHarness({
      mode: { kind: 'menu_showcase' },
      livingRoomVisible: true,
      omitNowMs: true,
    });

    // Menu showcase with 3D Living Room visible (calls getNowMs() in showcase + livingRoomActor.update)
    expect(() => h.loop.stepFrame(0.016)).not.toThrow();
    expect(h.renderFn).toHaveBeenCalledTimes(1);

    // Active play with 3D Living Room visible (calls getNowMs() in Phase 3 petting + Phase 6 livingRoomActor.update)
    h.setMode({ kind: 'desktop_3d', photoBackdrop: false });
    expect(() => h.loop.stepFrame(0.016)).not.toThrow();
    expect(h.rex.updateSpy).toHaveBeenCalledTimes(1);
    expect(h.renderFn).toHaveBeenCalledTimes(2);
  });

  it('resolves multi-dino collisions post-brain BEFORE actor.update() and delivers contactReaction snapshots', () => {
    const h = createLoopHarness({ withPlaydateBuddy: true });
    // Force Rex and Trike directly overlapping before the frame tick
    h.rex.slot.brain.x = 0;
    h.rex.slot.brain.z = 0;
    h.rex.slot.brain.yaw = 0;
    h.trike!.slot.brain.x = 0;
    h.trike!.slot.brain.z = 0.08;
    h.trike!.slot.brain.yaw = Math.PI;

    h.loop.stepFrame(0.016);

    const rexSnap = h.rex.slot.lastSnapshot!;
    const trikeSnap = h.trike!.slot.lastSnapshot!;
    // Rendered actor snapshots must already be separated on that very frame (zero 1-frame clipping!)
    expect(Math.hypot(trikeSnap.x - rexSnap.x, trikeSnap.z - rexSnap.z)).toBeGreaterThan(0.32);
    expect(rexSnap.contactReaction).not.toBeNull();
    expect(rexSnap.contactReaction?.source).toBe('dino');
    expect(trikeSnap.contactReaction).not.toBeNull();
  });
});
