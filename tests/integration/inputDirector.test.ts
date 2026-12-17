import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { InputDirector, type InputDirectorHost } from '../../src/app/inputDirector.ts';
import type { CompanionSlot, CompanionZoneHit } from '../../src/app/playroomRuntime.ts';
import type { SpeciesId } from '../../src/core/domain/species.ts';
import { createInitialProfileForSpecies } from '../../src/core/domain/petState.ts';
import { createDefaultPlaypen } from '../../src/core/navigation/roomGraph.ts';

function createInputHarness(opts?: {
  winter?: boolean;
  hitsNestCushion?: boolean;
  hitXylophoneBar?: number | null;
  hitWelcomeGift?: boolean;
  hitBubbleId?: number | null;
  hitTambourine?: boolean;
  hitBandInstrument?: SpeciesId | null;
  hitFloorBall?: boolean;
  hitFloorTugRope?: boolean;
  hasRexSlot?: boolean;
  hitCompanion?: boolean;
  hitNestHotspot?: boolean;
  hitLivingRoomHotspot?: boolean;
  isFlying?: boolean;
  hasSurfaceTarget?: boolean;
  hasAerialTarget?: boolean;
  tugReleaseResult?: 'rex_tumble_win' | 'dropped' | 'none';
  isBrachio?: boolean;
}) {
  const profile = createInitialProfileForSpecies('rex_baby');
  profile.hatched = true;
  const playArea = createDefaultPlaypen();

  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial(),
  );
  floorMesh.updateMatrixWorld(true);

  const aerialShelfMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
  );
  aerialShelfMesh.position.set(0, 1.5, -2.0);
  aerialShelfMesh.updateMatrixWorld(true);

  const activateNestHotspot = vi.fn<() => boolean>(() => true);
  const hitsNestCushionByRay = vi.fn<() => boolean>(() => opts?.hitsNestCushion ?? false);
  const tryInteractNestByRay = vi.fn<() => boolean>(() => opts?.hitNestHotspot ?? false);
  const tryInteractLivingRoomByRay = vi.fn<() => boolean>(() => opts?.hitLivingRoomHotspot ?? false);
  const strikeXylophoneBar = vi.fn<() => void>();
  const tryCollectWelcomeGiftRay = vi.fn<() => boolean>(() => opts?.hitWelcomeGift ?? false);
  const popBubbleWithJuice = vi.fn<() => void>();
  const hitBandJamBeat = vi.fn<() => void>();
  const getAerialRaycastTargets = vi.fn<() => THREE.Object3D[]>(() =>
    opts?.hasAerialTarget ? [aerialShelfMesh] : [],
  );
  const dismissGimmick = vi.fn<() => void>();
  const enterRest = vi.fn<() => void>();
  const touchActivity = vi.fn<() => void>();
  const recordUse = vi.fn<() => void>();
  const throwSnowball = vi.fn<() => void>();
  const tossTreat = vi.fn<() => void>();
  const beckonTo = vi.fn<() => void>();
  const applyPetting = vi.fn<() => void>();
  const celebrateHop = vi.fn<() => void>();
  const notifyTugRexTumbleWin = vi.fn<() => void>();
  const selectDesktopTool = vi.fn<() => void>();
  const setOverlayActiveTool = vi.fn<() => void>();
  const showBondToast = vi.fn<() => void>();
  const triggerBrachioTablePeekAction = vi.fn<() => void>();

  const capturedPetRaycasters: THREE.Raycaster[] = [];
  let petRayHitActive = opts?.hitCompanion ?? true;

  const rexSlot = {
    speciesId: 'rex_baby' as const,
    brain: {
      state: 'IDLE' as const,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      profile,
      carryingBall: false,
      perchedOnHand: false,
      isHatchedAndReady: () => true,
      isFlyingSpecies: () => opts?.isFlying ?? false,
      isRex: () => true,
      isBrachiosaurus: () => opts?.isBrachio ?? false,
      isTriceratops: () => false,
      beckonTo,
      applyPetting,
      notifyTugRexTumbleWin,
      inviteToXylophone: vi.fn<() => void>(),
      tryCompleteHighFive: () => false,
      registerQuickPat: () => false,
      celebrateHop,
    },
    actor: {
      hitTarget: new THREE.Object3D(),
      pulseLeadFocusHalo: vi.fn<() => void>(),
      getHeadWorldPosition: (out: THREE.Vector3) => out.set(0, 0.3, 0),
    },
  } as unknown as CompanionSlot;

  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 50);
  cam.position.set(0, 1.4, 2.2);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld(true);

  const host = {
    render: {
      renderer: {
        domElement: { addEventListener: vi.fn<() => void>(), removeEventListener: vi.fn<() => void>() },
      },
      camera: cam,
      controls: { enabled: true, target: new THREE.Vector3(), update: vi.fn<() => void>() },
      storage: null,
    },
    world: {
      roomWorld: {
        playArea,
        floorHitPlane: floorMesh,
        getSurfaceRaycastTargets: () => (opts?.hasSurfaceTarget === false ? [] : [floorMesh]),
        getAerialRaycastTargets,
        ensureArPlaypenIncludes: vi.fn<() => void>(),
        isDebugWireframeEnabled: () => false,
        setDebugWireframe: vi.fn<() => void>(),
      },
      eggNest: { eggTapTarget: new THREE.Object3D() },
      toys: {
        hitTestXylophoneRay: () => opts?.hitXylophoneBar ?? null,
        hitTestTambourine: () => opts?.hitTambourine ?? false,
        hitTestBandInstrument: () => opts?.hitBandInstrument ?? null,
        setBallHighlight: vi.fn<() => void>(),
        setFloorTugRopeHighlighted: vi.fn<() => void>(),
        hasActiveBandInstruments: () => false,
        isTambourineActive: () => false,
      },
      toySims: {
        bubbles: {
          popById: (id: number) => ({ id, x: 0, y: 1, z: 0, isPlayer: true, spawnedBy: null }),
        },
        snowball: { throwSnowball },
        fetchBall: {
          pos: { x: 0, y: 0.1, z: 0 },
          hitTestRay: () => opts?.hitFloorBall ?? false,
          getStimulus: () => null,
          throwBall: vi.fn<() => void>(),
        },
        tugRope: {
          mode: 'inactive',
          hitTestFloorRay: () => opts?.hitFloorTugRope ?? false,
          releasePlayerHold: () => opts?.tugReleaseResult ?? 'none',
          setPlayerAnchor: vi.fn<() => void>(),
          startPlayerInvite: vi.fn<() => void>(),
          startPlayerTug: vi.fn<() => void>(),
        },
        keepsakes: {
          getXylophoneStimulus: () => null,
          tryCollectWelcomeGiftRay,
        },
        aerial: {
          isFireflyActive: () => false,
          setFireflyActive: vi.fn<() => void>(),
          setFireflyTarget: vi.fn<() => void>(),
          spawnTreasureInRoom: vi.fn<() => void>(),
          throwTreasure: vi.fn<() => void>(),
        },
        bowling: {
          spawnLane: vi.fn<() => void>(),
          throwMelon: vi.fn<() => void>(),
        },
        flowerRing: {
          tossToward: vi.fn<() => void>(),
          release: vi.fn<() => void>(),
        },
        treats: {
          launchFishArc: vi.fn<() => void>(),
          spawnTreatOnFloor: vi.fn<() => void>(),
          tossTreat,
        },
      },
      bubbleRenderer: { raycastBubbleId: () => opts?.hitBubbleId ?? null },
      particles: {
        burstSparkles: vi.fn<() => void>(),
        burstGoldenHearts: vi.fn<() => void>(),
        burstSnowFlurry: vi.fn<() => void>(),
      },
      audio: {
        pushSpecies: vi.fn<() => void>(),
        popSpecies: vi.fn<() => void>(),
        world: {
          playUiPop: vi.fn<() => void>(),
        },
        vocals: {
          playChirp: vi.fn<() => void>(),
        },
        toys: {
          playThrowWhoosh: vi.fn<() => void>(),
          playSnowFling: vi.fn<() => void>(),
          playWelcomeGiftDrop: vi.fn<() => void>(),
          playFireflyChime: vi.fn<() => void>(),
          playBubbleWandShimmer: vi.fn<() => void>(),
        },
        gimmicks: {
          playTreasureGlint: vi.fn<() => void>(),
          playMelonRollNudge: vi.fn<() => void>(),
        },
      },
      playdateDirector: {
        notifyBuddyPetting: vi.fn<() => void>(),
        notifyLeaderMove: vi.fn<() => void>(),
      },
      playerHeadWorld: new THREE.Vector3(0, 1.4, 2.2),
      nestPos: { x: 0, y: 0, z: -0.5 },
      isWinterSeasonActive: () => opts?.winter ?? false,
    },
    ar: {
      cameraAr: { isGyroActive: () => true, applyTouchLook: vi.fn<() => void>() },
      photoPlayroom: { getCalibration: () => null, getImageDataUrl: () => null },
    },
    hud: {
      getHandheldOverlayRoot: () => ({
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
        clientHeight: 720,
      }),
      getTouchStage: () => ({
        addEventListener: vi.fn<() => void>(),
        removeEventListener: vi.fn<() => void>(),
      }),
      getActiveTool: () => 'hand',
      setActiveTool: setOverlayActiveTool,
      setHint: vi.fn<() => void>(),
      closePopovers: vi.fn<() => void>(),
      setDrawerOpen: vi.fn<() => void>(),
      setHandPerchOffered: vi.fn<() => void>(),
      setRoomDebugActive: vi.fn<() => void>(),
      setPlacementMode: vi.fn<() => void>(),
    },
    gimmicks: {
      activate: vi.fn<() => void>(),
      dismiss: dismissGimmick,
      enterRest,
      touchActivity,
      recordUse,
    },
    hotspots: {
      hitsNestCushionByRay,
      activateNestHotspot,
      tryInteractNestByRay,
      tryInteractToyBasketByRay: () => false,
      tryInteractLivingRoomByRay,
    },
    pool: {
      roster: { activeSpeciesId: 'rex_baby', displayMode: 'single' },
      brain: rexSlot.brain,
      actor: rexSlot.actor,
      activeSlots: [rexSlot],
      activeMembers: [],
      getActiveSlotBySpecies: (sid: string) =>
        sid === 'rex_baby' && opts?.hasRexSlot !== false ? rexSlot : null,
      findByPetRay: (rc: THREE.Raycaster, out?: CompanionZoneHit) => {
        capturedPetRaycasters.push(rc);
        if (!petRayHitActive) return null;
        if (out) {
          out.slot = rexSlot;
          out.zone = 'head';
          return out;
        }
        return { slot: rexSlot, zone: 'head' };
      },
      findByHitRay: () => null,
      isPlaydateActive: () => false,
      getGimmickCtx: () => ({}),
      togglePlaydateMode: vi.fn<() => Promise<boolean>>(async () => false),
      triggerPicnicScatter: vi.fn<() => void>(),
      triggerGatherPose: vi.fn<() => void>(),
      focusLeadSpecies: vi.fn<() => void>(),
      persistActiveRoster: vi.fn<() => void>(),
    },
    bandJam: {
      trigger: vi.fn<() => void>(),
      hitBeat: hitBandJamBeat,
    },
    session: {
      isDesktopInteractive: () => true,
      isMenuShowcaseActive: () => false,
      isWebXrActive: () => false,
      isHandheldOverlayActive: () => false,
      isTouchLivingRoom: () => false,
      isCameraArActive: () => false,
      isPhotoPlayroomActive: () => false,
      isDesktopPhotoBackdropActive: () => false,
      isTabletScanningRoom: () => false,
      isTabletPlacingNest: () => false,
      setTabletPlacingNest: vi.fn<() => void>(),
      getSavedPhotoRoom: () => null,
      syncPhotoRoomLibraryState: vi.fn<() => void>(),
      getActiveTabletCamera: () => cam,
      getActiveCameraBasis: (
        pos: THREE.Vector3,
        fwd: THREE.Vector3,
        right: THREE.Vector3,
        up: THREE.Vector3,
      ) => {
        pos.set(0, 1.4, 2.2);
        fwd.set(0, 0, -1);
        right.set(1, 0, 0);
        up.set(0, 1, 0);
      },
      syncScreenPerchOffer: vi.fn<() => void>(),
      cycleRoomTimeOfDay: vi.fn<() => void>(),
      triggerMenuShowcaseGreet: vi.fn<() => void>(),
      confirmTabletNestPlacement: vi.fn<() => void>(),
    },
    actions: {
      clearDesktopHandPerchOffers: vi.fn<() => void>(),
      toggleDesktopHandPerch: vi.fn<() => boolean>(() => false),
      triggerDesktopClapRecall: vi.fn<() => void>(),
      spawnDesktopThermal: vi.fn<() => void>(),
      spawnDesktopHoops: vi.fn<() => void>(),
      triggerDesktopGroom: vi.fn<() => void>(),
      triggerDesktopHighRoost: vi.fn<() => void>(),
      triggerDesktopWallCling: vi.fn<() => void>(),
      triggerPlaySparAction: vi.fn<() => void>(),
      spawnMelonBowlingAction: vi.fn<() => void>(),
      triggerBrachioTablePeekAction,
      triggerBrachioNeckHugAction: vi.fn<() => void>(),
      triggerBrachioStompDanceAction: vi.fn<() => void>(),
      toggleXylophoneAction: vi.fn<() => void>(),
      strikeXylophoneBar,
      selectDesktopTool,
      applySelectedTool: vi.fn<() => void>(),
      spawnTabletThermal: vi.fn<() => void>(),
      popBubbleWithJuice,
      spawnBubbleFountain: vi.fn<() => void>(),
      showBondToast,
      updateHintForState: vi.fn<() => void>(),
      updateTabletHint: vi.fn<() => void>(),
    },
    nowMs: () => 1000,
  } as unknown as InputDirectorHost;

  return {
    director: new InputDirector(host),
    cam,
    tossTreat,
    rexSlot,
    activateNestHotspot,
    hitsNestCushionByRay,
    tryInteractNestByRay,
    tryInteractLivingRoomByRay,
    strikeXylophoneBar,
    tryCollectWelcomeGiftRay,
    popBubbleWithJuice,
    hitBandJamBeat,
    getAerialRaycastTargets,
    dismissGimmick,
    enterRest,
    touchActivity,
    recordUse,
    throwSnowball,
    beckonTo,
    applyPetting,
    celebrateHop,
    notifyTugRexTumbleWin,
    selectDesktopTool,
    setOverlayActiveTool,
    showBondToast,
    triggerBrachioTablePeekAction,
    capturedPetRaycasters,
    setPetRayHitActive: (active: boolean) => {
      petRayHitActive = active;
    },
  };
}

describe('InputDirector (src/app/inputDirector.ts)', () => {
  it('honors nest cushion taps over active non-hand tools, skips cushion raycast on hand, and guards off-season snowball', () => {
    const downRay = new THREE.Raycaster(
      new THREE.Vector3(0, 1.4, 2.2),
      new THREE.Vector3(0, -0.6, -0.8).normalize(),
    );

    // 1. Active non-hand tool ('firefly') hitting nest cushion routes to bedtime cushion!
    const cushionH = createInputHarness({ hitsNestCushion: true });
    cushionH.director.handleToolOrHandTap('desktop', 'firefly', downRay);
    expect(cushionH.hitsNestCushionByRay).toHaveBeenCalledTimes(1);
    expect(cushionH.activateNestHotspot).toHaveBeenCalledWith('cushion', 0);

    // 2. 'hand' tool skips the cushion override raycast completely and picks up floor ball cleanly
    const handH = createInputHarness({ hitsNestCushion: true, hitFloorBall: true });
    handH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(handH.hitsNestCushionByRay).not.toHaveBeenCalled();
    expect(handH.dismissGimmick).toHaveBeenCalledWith('fetch_ball', 'manual_toggle', expect.anything());
    expect(handH.selectDesktopTool).toHaveBeenCalledWith('ball');

    // 3. Off-season 'snowball' returns early without throwing snow OR falling through to 'hand' beckoning!
    const snowH = createInputHarness({ winter: false, hitFloorBall: true });
    snowH.director.handleToolOrHandTap('desktop', 'snowball', downRay);
    expect(snowH.throwSnowball).not.toHaveBeenCalled();
    expect(snowH.dismissGimmick).not.toHaveBeenCalled();
    expect(snowH.beckonTo).not.toHaveBeenCalled();
  });

  it('clamps distant floor hits and projects above-horizon rays onto floorY in resolveTabletFloorPoint', () => {
    const h = createInputHarness();
    const out = new THREE.Vector3();

    // Distant floor hit (> 4.0m away from camera at z=2.2) is clamped to maxDist
    const farHit = [{ point: new THREE.Vector3(0, 0, -10) }] as unknown as THREE.Intersection[];
    h.director.resolveTabletFloorPoint(farHit, out, 3.0);
    expect(Math.hypot(out.x - 0, out.z - 2.2)).toBeCloseTo(3.0, 2);

    // Horizon ray with zero floor hits projects ~1.55m forward onto floorY
    h.director.resolveTabletFloorPoint([], out, 4.5, new THREE.Vector3(0, 0.25, -1).normalize());
    expect(out.y).toBe(0);
    expect(out.z).toBeCloseTo(2.2 - 1.55, 2);
  });

  it('enforces species & winter gating on keyboard shortcuts and transitions tug-rope release states cleanly', () => {
    // Non-Brachio cannot trigger 'd' (flower_ring) and non-winter cannot trigger 'o' (snowball)
    const rexH = createInputHarness({ isBrachio: false, winter: false, tugReleaseResult: 'rex_tumble_win' });
    expect(rexH.director.handleKeyPress('d')).toBe(false);
    expect(rexH.director.handleKeyPress('o')).toBe(false);
    expect(rexH.selectDesktopTool).not.toHaveBeenCalled();

    // Rex wins tug-of-war -> notifies Rex brain + shows toast
    rexH.director.handleTugPlayerRelease();
    expect(rexH.notifyTugRexTumbleWin).toHaveBeenCalledTimes(1);
    expect(rexH.showBondToast).toHaveBeenCalledTimes(1);

    // Brachio CAN select 'd' (flower_ring), and dropped tug-rope enters rest cleanly
    const brachioH = createInputHarness({ isBrachio: true, tugReleaseResult: 'dropped' });
    expect(brachioH.director.handleKeyPress('d')).toBe(true);
    expect(brachioH.selectDesktopTool).toHaveBeenCalledWith('flower_ring');
    brachioH.director.handleTugPlayerRelease();
    expect(brachioH.enterRest).toHaveBeenCalledWith('tug_rope', { allowAutonomousTrigger: true });
  });

  it('passes its own live raycaster into findActiveCompanionByPetRay during continuous petting strokes', () => {
    const h = createInputHarness();
    const downRay = new THREE.Raycaster(
      new THREE.Vector3(0, 1.4, 2.2),
      new THREE.Vector3(0, -0.5, -0.86).normalize(),
    );

    // Direct hand tap hitting companion invokes findActiveCompanionByPetRay with the caller's exact raycaster
    h.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(h.capturedPetRaycasters).toHaveLength(1);
    expect(h.capturedPetRaycasters[0]).toBe(downRay);
  });

  it('dispatches hand taps in strict canonical priority order and short-circuits lower probes', () => {
    const downRay = new THREE.Raycaster(
      new THREE.Vector3(0, 1.4, 2.2),
      new THREE.Vector3(0, -0.5, -0.86).normalize(),
    );

    // 1. Xylophone beats Welcome Gift, Nest, Living Room & Beckoning without invoking lower probes
    const xyloH = createInputHarness({
      hitXylophoneBar: 3,
      hitWelcomeGift: true,
      hitNestHotspot: true,
      hitLivingRoomHotspot: true,
    });
    xyloH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(xyloH.strikeXylophoneBar).toHaveBeenCalledWith(3);
    expect(xyloH.touchActivity).toHaveBeenCalledWith('xylophone');
    expect(xyloH.tryCollectWelcomeGiftRay).not.toHaveBeenCalled();
    expect(xyloH.tryInteractNestByRay).not.toHaveBeenCalled();
    expect(xyloH.tryInteractLivingRoomByRay).not.toHaveBeenCalled();
    expect(xyloH.beckonTo).not.toHaveBeenCalled();

    // 2. Welcome Gift beats Bubble & Companion
    const giftH = createInputHarness({
      hitWelcomeGift: true,
      hitBubbleId: 2,
      hitCompanion: true,
    });
    giftH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(giftH.recordUse).toHaveBeenCalledWith('welcome_gift', expect.anything());
    expect(giftH.popBubbleWithJuice).not.toHaveBeenCalled();
    expect(giftH.celebrateHop).not.toHaveBeenCalled();

    // 3. Bubble beats Band Tambourine, Floor Ball & Companion
    const bubbleH = createInputHarness({
      hitBubbleId: 7,
      hitTambourine: true,
      hitFloorBall: true,
      hitCompanion: true,
    });
    bubbleH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(bubbleH.popBubbleWithJuice).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), 1);
    expect(bubbleH.hitBandJamBeat).not.toHaveBeenCalled();
    expect(bubbleH.dismissGimmick).not.toHaveBeenCalled();

    // 4. Band Tambourine beats individual Band Instrument & Floor Ball
    const tambH = createInputHarness({
      hitTambourine: true,
      hitBandInstrument: 'rex_baby',
      hitFloorBall: true,
    });
    tambH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(tambH.hitBandJamBeat).toHaveBeenCalledWith(null);
    expect(tambH.dismissGimmick).not.toHaveBeenCalled();

    // 5. Band Instrument beats Floor Ball
    const instH = createInputHarness({
      hitBandInstrument: 'trike_baby',
      hitFloorBall: true,
    });
    instH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(instH.hitBandJamBeat).toHaveBeenCalledWith('trike_baby');
    expect(instH.dismissGimmick).not.toHaveBeenCalled();

    // 6. Floor Ball beats Tug Rope & Companion
    const ballH = createInputHarness({
      hitFloorBall: true,
      hitFloorTugRope: true,
      hitCompanion: true,
    });
    ballH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(ballH.selectDesktopTool).toHaveBeenCalledWith('ball');
    expect(ballH.celebrateHop).not.toHaveBeenCalled();

    // 7. Floor Tug Rope beats Companion when rex_baby is active, but falls through when absent
    const tugH = createInputHarness({
      hitFloorTugRope: true,
      hasRexSlot: true,
      hitCompanion: true,
    });
    tugH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(tugH.selectDesktopTool).toHaveBeenCalledWith('tug_rope');
    expect(tugH.celebrateHop).not.toHaveBeenCalled();

    const noRexTugH = createInputHarness({
      hitFloorTugRope: true,
      hasRexSlot: false,
      hitCompanion: true,
    });
    noRexTugH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(noRexTugH.selectDesktopTool).not.toHaveBeenCalled();
    expect(noRexTugH.celebrateHop).toHaveBeenCalledTimes(1);

    // 8. Companion beats Cozy Nest & Living Room; Cozy Nest beats Living Room; Living Room beats Beckon
    const compH = createInputHarness({
      hitCompanion: true,
      hitNestHotspot: true,
      hitLivingRoomHotspot: true,
    });
    compH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(compH.celebrateHop).toHaveBeenCalledTimes(1);
    expect(compH.tryInteractNestByRay).not.toHaveBeenCalled();

    const nestH = createInputHarness({
      hitCompanion: false,
      hitNestHotspot: true,
      hitLivingRoomHotspot: true,
    });
    nestH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(nestH.tryInteractNestByRay).toHaveBeenCalledTimes(1);
    expect(nestH.tryInteractLivingRoomByRay).not.toHaveBeenCalled();
    expect(nestH.beckonTo).not.toHaveBeenCalled();

    const roomH = createInputHarness({
      hitCompanion: false,
      hitNestHotspot: false,
      hitLivingRoomHotspot: true,
    });
    roomH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(roomH.tryInteractLivingRoomByRay).toHaveBeenCalledTimes(1);
    expect(roomH.beckonTo).not.toHaveBeenCalled();
  });

  it('distinguishes flying aerial roosting, floor surface beckoning, and handheld horizon fallback', () => {
    const horizonRay = new THREE.Raycaster(
      new THREE.Vector3(0, 1.4, 2.2),
      new THREE.Vector3(0, 0.05, -1).normalize(),
    );
    const downRay = new THREE.Raycaster(
      new THREE.Vector3(0, 1.4, 2.2),
      new THREE.Vector3(0, -0.5, -0.86).normalize(),
    );

    // 1. Flying species with NO surface hit routes to aerial shelf target
    const flyAerialH = createInputHarness({
      hitCompanion: false,
      isFlying: true,
      hasSurfaceTarget: false,
      hasAerialTarget: true,
    });
    flyAerialH.director.handleToolOrHandTap('desktop', 'hand', horizonRay);
    expect(flyAerialH.getAerialRaycastTargets).toHaveBeenCalledTimes(1);
    expect(flyAerialH.beckonTo).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Number),
      expect.closeTo(-2.0, 1),
      expect.closeTo(1.61, 1),
    );

    // 2. Flying species WITH a floor surface hit prioritizes floor beckon without probing aerial targets
    const flyFloorH = createInputHarness({
      hitCompanion: false,
      isFlying: true,
      hasSurfaceTarget: true,
      hasAerialTarget: true,
    });
    flyFloorH.director.handleToolOrHandTap('desktop', 'hand', downRay);
    expect(flyFloorH.getAerialRaycastTargets).not.toHaveBeenCalled();
    expect(flyFloorH.beckonTo).toHaveBeenCalledTimes(1);

    // 3. Non-flying species on desktop ignores aerial-only hits when no floor surface is hit
    const groundMissH = createInputHarness({
      hitCompanion: false,
      isFlying: false,
      hasSurfaceTarget: false,
      hasAerialTarget: true,
    });
    groundMissH.director.handleToolOrHandTap('desktop', 'hand', horizonRay);
    expect(groundMissH.getAerialRaycastTargets).not.toHaveBeenCalled();
    expect(groundMissH.beckonTo).not.toHaveBeenCalled();

    // 4. Handheld 'tablet' mode projects horizon misses onto floorY
    const tabletHorizonH = createInputHarness({
      hitCompanion: false,
      isFlying: false,
      hasSurfaceTarget: false,
      hasAerialTarget: false,
    });
    tabletHorizonH.director.handleToolOrHandTap('tablet', 'hand', horizonRay);
    expect(tabletHorizonH.beckonTo).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Number),
      expect.closeTo(2.2 - 1.55, 1),
      0,
    );
  });

  it('frames desktop and tablet fish throws inside the active camera frustum using exact velocity', () => {
    const h = createInputHarness({ hitCompanion: false, isFlying: true, hasSurfaceTarget: true });
    // Match default 3D Living Room camera framing
    h.cam.fov = 52;
    h.cam.aspect = 16 / 9;
    h.cam.position.set(0, 0.92, 1.56);
    h.cam.lookAt(0, 0.24, 0);
    h.cam.updateProjectionMatrix();
    h.cam.updateMatrixWorld(true);

    const centerRay = new THREE.Raycaster(
      new THREE.Vector3(0, 0.92, 1.56),
      new THREE.Vector3(0, -0.68, -1.56).normalize(),
    );
    h.director.handleToolOrHandTap('desktop', 'fish', centerRay);

    expect(h.tossTreat).toHaveBeenCalledTimes(1);
    const [treatType, ox, oy, oz, vx, vy, vz, preserveExact] = h.tossTreat.mock.calls[0] as unknown as [
      string,
      number,
      number,
      number,
      number,
      number,
      number,
      boolean,
    ];
    expect(treatType).toBe('fish');
    expect(preserveExact).toBe(true);
    // Apex stays well below the 0.99m top frustum ceiling of the 3D Living Room camera!
    const apexY = oy + (vy * vy) / (2 * 4.0);
    expect(apexY).toBeLessThan(0.9);
    expect(apexY).toBeGreaterThan(0.5);
    expect(Number.isFinite(ox + oz + vx + vz)).toBe(true);
  });
});
