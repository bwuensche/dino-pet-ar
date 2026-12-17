import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { CompanionSlot, CompanionZoneHit } from '../../src/app/playroomRuntime.ts';
import { XrInteractionController, type XrInteractionHost } from '../../src/app/xrInteractionController.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import { XR_DROP_REGRAB_COOLDOWN_SEC, XR_OCCLUSION_GRACE_SEC } from '../../src/core/input/xrHeldItem.ts';
import type { QuickRingAction } from '../../src/render/xrUi/quickRing3D.ts';
import type { HandSnapshot } from '../../src/xr/inputAdapter.ts';

function createHandSnapshot(side: 'left' | 'right', overrides?: Partial<HandSnapshot>): HandSnapshot {
  return {
    side,
    tracked: true,
    isController: false,
    pinching: false,
    pinchJustStarted: false,
    pinchJustEnded: false,
    palmUpHeld: false,
    perchOfferHeld: false,
    sparOfferHeld: false,
    updraftJustSwiped: false,
    menuButtonPressed: false,
    tipPos: new THREE.Vector3(0.2, 1.0, -0.4),
    palmPos: new THREE.Vector3(0.2, 0.98, -0.42),
    perchPos: new THREE.Vector3(0.2, 1.0, -0.4),
    palmNormal: new THREE.Vector3(0, 1, 0),
    rayOrigin: new THREE.Vector3(0.2, 1.0, -0.4),
    rayDir: new THREE.Vector3(0, 0, -1),
    velocity: new THREE.Vector3(0, 0, 0),
    speed: 0,
    ...overrides,
  };
}

function createXrHarness(opts?: {
  winter?: boolean;
  scanningRoom?: boolean;
  scanLockUntilMs?: number;
  ringVisible?: boolean;
  ringHitSlot?: QuickRingAction | null;
  playdateActive?: boolean;
  sparSlot?: CompanionSlot | null;
  ballNearHand?: boolean;
}) {
  const rightSnap = createHandSnapshot('right', { pinching: false, speed: 0.1 });
  const leftSnap = createHandSnapshot('left');
  let clockMs = 5000;
  let scanningRoom = opts?.scanningRoom ?? false;
  let ballNearHand = opts?.ballNearHand ?? false;
  let ringHitSlot: QuickRingAction | null = opts?.ringHitSlot ?? null;

  const holdBall = vi.fn<() => void>();
  const throwBall = vi.fn<() => void>();
  const activateGimmick = vi.fn<() => void>();
  const triggerMenuAnticipation = vi.fn<(item: string) => void>();
  const finishQuestRoomScan = vi.fn<() => void>(() => {
    scanningRoom = false;
  });
  const switchSpecies = vi.fn<() => Promise<void>>(async () => {});
  const trySparPlayerJumpIn = vi.fn<() => boolean>(() => true);
  const pulseHaptics = vi.fn<() => void>();

  const profile = createInitialProfileForSpecies('rex_baby');
  profile.hatched = true;

  const host = {
    world: {
      roomWorld: {
        playArea: { floorY: 0 },
        getSurfaceRaycastTargets: () => [],
        getAerialRaycastTargets: () => [],
      },
      eggNest: { resolveHandPokeHotspot: () => null },
      toys: {
        setBallHighlight: vi.fn<() => void>(),
        isTambourineActive: () => false,
        hitTestXylophonePoint: () => null,
      },
      toySims: {
        bubbles: { popNearPoint: () => null },
        snowball: { holdSnowball: vi.fn<() => void>(), throwSnowball: vi.fn<() => void>() },
        fetchBall: {
          pos: { x: 0.2, y: 0.1, z: -0.4 },
          hold: holdBall,
          throwBall,
          hitTestPoint: () => ballNearHand,
          hitTestRay: () => false,
          getStimulus: () => null,
        },
        aerial: {
          amberPos: { x: 0, y: 0.1, z: 0 },
          isFireflyActive: () => false,
          setFireflyActive: vi.fn<() => void>(),
          setFireflyTarget: vi.fn<() => void>(),
          spawnHoop: vi.fn<() => void>(),
          spawnThermal: vi.fn<() => void>(),
          holdTreasure: vi.fn<() => void>(),
          throwTreasure: vi.fn<() => void>(),
          hitTestTreasurePoint: () => false,
        },
        tugRope: {
          hitTestFloorRay: () => false,
          startPlayerInvite: vi.fn<() => void>(),
          setPlayerAnchor: vi.fn<() => void>(),
        },
        treats: {
          slots: [{ pos: { x: 0, y: 0.1, z: 0 } }],
          hitTestTreatPoint: () => false,
          getActiveTreatType: () => 'berry',
          holdTreat: vi.fn<() => void>(),
          tossTreat: vi.fn<() => void>(),
        },
        bowling: {
          holdMelon: vi.fn<() => void>(),
          throwMelon: vi.fn<() => void>(),
        },
        flowerRing: {
          hold: vi.fn<() => void>(),
          release: vi.fn<() => void>(),
        },
        keepsakes: {
          getXylophoneStimulus: () => null,
          tryCollectWelcomeGiftPoint: () => false,
        },
      },
      particles: {
        burstSparkles: vi.fn<() => void>(),
        burstSnowFlurry: vi.fn<() => void>(),
      },
      audio: {
        unlock: vi.fn<() => void>(),
        pushSpecies: vi.fn<() => void>(),
        popSpecies: vi.fn<() => void>(),
        world: {
          playUiPop: vi.fn<() => void>(),
          playSleighBellJingle: vi.fn<() => void>(),
        },
        toys: {
          playThrowWhoosh: vi.fn<() => void>(),
          playSnowCrunchRoll: vi.fn<() => void>(),
          playSnowFling: vi.fn<() => void>(),
          playWelcomeGiftDrop: vi.fn<() => void>(),
          playFireflyChime: vi.fn<() => void>(),
          playBubbleWandShimmer: vi.fn<() => void>(),
        },
        vocals: {
          playChirp: vi.fn<() => void>(),
        },
        gimmicks: {
          playHoopWhooshChime: vi.fn<() => void>(),
          playTreasureGlint: vi.fn<() => void>(),
          playClapSound: vi.fn<() => void>(),
          playThermalWhoosh: vi.fn<() => void>(),
        },
      },
      playdateDirector: { trySparPlayerJumpIn },
      playerHeadWorld: new THREE.Vector3(0, 1.5, 0),
      nestPos: { x: 0, y: 0, z: -1 },
      isWinterSeasonActive: () => opts?.winter ?? false,
    },
    ar: {
      xrInput: {
        left: { snapshot: leftSnap },
        right: { snapshot: rightSnap },
        pulseHaptics,
        closeControllerRing: vi.fn<() => void>(),
        isQuickRingRequested: () => opts?.ringVisible ?? false,
        clapJustDetected: false,
      },
      quickRing: {
        setTargetPose: vi.fn<() => void>(),
        isVisible: () => opts?.ringVisible ?? false,
        hitTestSlotWithDist: () => (ringHitSlot ? { kind: ringHitSlot, dist: 0.02 } : null),
        setTouchDwellProgress: vi.fn<() => void>(),
      },
      roomScanPanel3D: {
        isPointTouchingDone: () => true,
        isRayHittingDone: () => false,
        setHovered: vi.fn<() => void>(),
      },
      guides: {
        arRightPerchRing: {
          visible: false,
          position: new THREE.Vector3(),
          scale: new THREE.Vector3(),
          material: {},
        },
        arLeftPerchRing: {
          visible: false,
          position: new THREE.Vector3(),
          scale: new THREE.Vector3(),
          material: {},
        },
        arSparShieldRing: { visible: false },
      },
    },
    gimmicks: { activate: activateGimmick },
    hotspots: {
      activateNestHotspot: () => false,
      tryInteractNestByRay: () => false,
      tryInteractNestCushionByRay: () => false,
      tryInteractToyBasketByRay: () => false,
      tryInteractToyBasketByPoint: () => false,
    },
    pool: {
      roster: { activeSpeciesId: 'rex_baby', displayMode: 'single' },
      brain: {
        state: 'IDLE',
        profile,
        perchedOnHand: false,
        isHatchedAndReady: () => true,
        isFlyingSpecies: () => false,
        triggerMenuAnticipation,
      },
      actor: {},
      activeSlots: opts?.sparSlot ? [opts.sparSlot] : [],
      activeMembers: [],
      getActiveSlotBySpecies: () => null,
      findByPoint: (_pt: THREE.Vector3, out?: CompanionZoneHit) => {
        if (!opts?.sparSlot) return null;
        if (out) {
          out.slot = opts.sparSlot;
          out.zone = 'head';
          return out;
        }
        return { slot: opts.sparSlot, zone: 'head' };
      },
      findByPetRay: () => null,
      findByHitRay: () => null,
      isPlaydateActive: () => opts?.playdateActive ?? false,
      getGimmickCtx: () => ({}),
      focusLeadSpecies: vi.fn<() => void>(),
      switchSpecies,
      togglePlaydateMode: vi.fn<() => Promise<boolean>>(async () => false),
      togglePlaydateMemberInRoom: vi.fn<() => Promise<void>>(async () => {}),
      triggerPicnicScatter: vi.fn<() => void>(),
      triggerGatherPose: vi.fn<() => void>(),
      persistActiveRoster: vi.fn<() => void>(),
    },
    bandJam: {
      trigger: vi.fn<() => void>(),
      hitBeat: vi.fn<() => void>(),
    },
    session: {
      isQuestScanningRoom: () => scanningRoom,
      getQuestPanelPokeLockUntilMs: () => opts?.scanLockUntilMs ?? 6000,
      finishQuestRoomScan,
      markQuestEggAnchorPlaced: vi.fn<() => void>(),
    },
    actions: {
      toggleXylophoneAction: vi.fn<() => void>(),
      spawnMelonBowlingAction: vi.fn<() => void>(),
      triggerBrachioStompDanceAction: vi.fn<() => void>(),
      popBubbleWithJuice: vi.fn<() => void>(),
      spawnBubbleFountain: vi.fn<() => void>(),
      showBondToast: vi.fn<() => void>(),
    },
    input: {
      handleTugPlayerRelease: vi.fn<() => void>(),
    },
    nowMs: () => clockMs,
  } as unknown as XrInteractionHost;

  return {
    controller: new XrInteractionController(host),
    rightSnap,
    leftSnap,
    holdBall,
    throwBall,
    activateGimmick,
    triggerMenuAnticipation,
    finishQuestRoomScan,
    switchSpecies,
    trySparPlayerJumpIn,
    setClockMs: (ms: number) => {
      clockMs = ms;
    },
    setBallNearHand: (near: boolean) => {
      ballNearHand = near;
    },
    setRingHitSlot: (slot: QuickRingAction | null) => {
      ringHitSlot = slot;
    },
  };
}

describe('XrInteractionController (src/app/xrInteractionController.ts)', () => {
  it('promotes quick slow pinch release to carry, flick-launches on brisk wave, and ignores off-season snowball', () => {
    const h = createXrHarness({ winter: false });
    h.rightSnap.pinching = true;

    // Off-season snowball slot is cleanly ignored without setting heldItem
    h.controller.activateQuickRingSlot('snowball', new THREE.Vector3(0.2, 1, -0.4), 'pinch');
    expect(h.controller.getHeldItem()).toBeNull();

    // Activate ball -> brief slow release promotes to carry -> brisk flick throws it
    h.controller.activateQuickRingSlot('ball', new THREE.Vector3(0.2, 1, -0.4), 'pinch');
    expect(h.controller.getHeldItem()?.kind).toBe('ball');
    expect(h.triggerMenuAnticipation).toHaveBeenCalledWith('ball');

    h.rightSnap.pinching = false;
    h.rightSnap.speed = 0.15;
    h.controller.processCurrentSnapshots(0.08);
    expect(h.controller.getHeldItem()?.mode).toBe('carry');
    expect(h.throwBall).not.toHaveBeenCalled();

    h.rightSnap.speed = 1.8;
    h.rightSnap.velocity.set(0, 0.8, -1.6);
    h.controller.processCurrentSnapshots(0.35);
    expect(h.controller.getHeldItem()).toBeNull();
    expect(h.throwBall).toHaveBeenCalledTimes(1);

    // clearHeldItemForGimmick only clears matching gimmick
    h.controller.activateQuickRingSlot('ball', new THREE.Vector3(0.2, 1, -0.4), 'carry');
    h.controller.clearHeldItemForGimmick('bubbles');
    expect(h.controller.getHeldItem()?.kind).toBe('ball');
    h.controller.clearHeldItemForGimmick('fetch_ball');
    expect(h.controller.getHeldItem()).toBeNull();
  });

  it('enforces 280 ms tracking-loss grace before dropping and blocks immediate floor re-grab during cooldown', () => {
    const h = createXrHarness({ ballNearHand: true });
    h.controller.activateQuickRingSlot('ball', new THREE.Vector3(0.2, 1, -0.4), 'pinch');

    // Hand temporarily occluded (< 280 ms): stays held!
    h.rightSnap.tracked = false;
    h.controller.processCurrentSnapshots(XR_OCCLUSION_GRACE_SEC * 0.5);
    expect(h.controller.getHeldItem()?.kind).toBe('ball');
    expect(h.throwBall).not.toHaveBeenCalled();

    // Exceeding 280 ms grace drops the ball and starts XR_DROP_REGRAB_COOLDOWN_SEC
    h.controller.processCurrentSnapshots(XR_OCCLUSION_GRACE_SEC * 0.7);
    expect(h.controller.getHeldItem()).toBeNull();
    expect(h.throwBall).toHaveBeenCalledTimes(1);

    // Hand returns immediately with pinchJustStarted -> blocked while cooldown > 0
    h.rightSnap.tracked = true;
    h.rightSnap.pinchJustStarted = true;
    h.controller.processCurrentSnapshots(0.05);
    expect(h.controller.getHeldItem()).toBeNull();

    // After cooldown expires -> floor ball grab succeeds
    h.controller.processCurrentSnapshots(XR_DROP_REGRAB_COOLDOWN_SEC);
    expect(h.controller.getHeldItem()?.kind).toBe('ball');
  });

  it('requires longer 0.38s dwell on Quick Ring species slot than 0.16s regular slot and honors Room Scan poke lock', () => {
    // 1. Room Scan poke lock blocks accidental touches before scanLockUntilMs
    const scanH = createXrHarness({ scanningRoom: true, scanLockUntilMs: 6000 });
    scanH.setClockMs(5500);
    scanH.controller.processCurrentSnapshots(0.016);
    expect(scanH.finishQuestRoomScan).not.toHaveBeenCalled();

    scanH.setClockMs(6050);
    scanH.controller.processCurrentSnapshots(0.016);
    expect(scanH.finishQuestRoomScan).toHaveBeenCalledTimes(1);

    // 2. Quick Ring dwell: 0.20s triggers 'ball' (>= 0.16s) but does NOT yet trigger 'species' (< 0.38s)
    const ringH = createXrHarness({ ringVisible: true, ringHitSlot: 'species' });
    ringH.controller.processCurrentSnapshots(0.016); // initial touch registers slot
    ringH.controller.processCurrentSnapshots(0.2); // 0.20s < 0.38s
    expect(ringH.switchSpecies).not.toHaveBeenCalled();
    ringH.controller.processCurrentSnapshots(0.2); // 0.40s >= 0.38s
    expect(ringH.switchSpecies).toHaveBeenCalledTimes(1);
  });

  it('routes Quest 3 Playdate BUDDY_SPAR fingertip jump-ins through resolveDinoTapBehavior', () => {
    const sparSlot = {
      speciesId: 'trike_baby' as const,
      brain: {
        state: 'BUDDY_SPAR' as const,
        carryingBall: false,
        isAwaitingHighFive: () => false,
        isFlyingSpecies: () => false,
        applyPetting: vi.fn<() => void>(),
      },
      actor: {},
    } as unknown as CompanionSlot;

    const h = createXrHarness({ playdateActive: true, sparSlot });
    h.rightSnap.speed = 0.2;
    h.controller.processCurrentSnapshots(0.016);
    expect(h.trySparPlayerJumpIn).toHaveBeenCalledTimes(1);
  });
});
